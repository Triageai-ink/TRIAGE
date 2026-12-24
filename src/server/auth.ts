/**
 * Wallet sign-in, and the anonymous browser id behind free keys. SERVER ONLY.
 *
 * Nonces and sessions are signed with HMAC-SHA256 instead of being stored, so
 * any server instance can check them. Each nonce works once and for five
 * minutes; a session lasts a week.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";
import { isAddress, verifyMessage, type Hex } from "viem";
import { parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { apiError, type ApiError } from "@/lib/api";
import { WALLET_REQUIRED } from "@/lib/auth";
import { countInMemory, countShared } from "@/server/counters";

export const SESSION_COOKIE = "triage_session";
export const BROWSER_COOKIE = "triage_browser";
export const NONCE_TTL_MS = 5 * 60_000;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60_000;
/** The longest browsers allow. Each visit to the keys list starts it again. */
const BROWSER_TTL_SECONDS = 400 * 24 * 60 * 60;

/* ------------------------------------------------------------------ */
/* Signing                                                             */
/* ------------------------------------------------------------------ */

let warned = false;

function secret(): string {
  const set = process.env.AUTH_SESSION_SECRET?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (set) return set;
  if (process.env.NODE_ENV === "production" && !warned) {
    warned = true;
    console.warn("Wallet sessions are signed with a public default. Set AUTH_SESSION_SECRET.");
  }
  return "local-dev-secret";
}

/** `use` keeps a signature made for one purpose from being accepted for another. */
type SignedUse = "nonce" | "session" | "browser";
const sign = (use: SignedUse, value: string) =>
  createHmac("sha256", secret()).update(`triage:${use}:${value}`).digest("hex");

function signatureMatches(use: SignedUse, value: string, signature: string): boolean {
  const expected = Buffer.from(sign(use, value));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/* ------------------------------------------------------------------ */
/* Nonces                                                              */
/* ------------------------------------------------------------------ */

/** 32 random hex digits, the expiry in 12, then the signature. EIP-4361 allows only letters and digits. */
const NONCE_RE = /^([0-9a-f]{32}([0-9a-f]{12}))([0-9a-f]{64})$/;

export function issueNonce(): { nonce: string; expiresAt: string } {
  const expires = Date.now() + NONCE_TTL_MS;
  const value = randomBytes(16).toString("hex") + expires.toString(16).padStart(12, "0");
  return { nonce: value + sign("nonce", value), expiresAt: new Date(expires).toISOString() };
}

export function isNonceValid(nonce: string): boolean {
  const m = NONCE_RE.exec(nonce);
  return !!m && signatureMatches("nonce", m[1], m[3]) && parseInt(m[2], 16) > Date.now();
}

/** True the first time only. Shared between instances when Redis is set up. */
async function useNonce(nonce: string): Promise<boolean> {
  const key = `auth-nonce:${nonce.slice(0, 32)}`;
  try {
    return (await countShared(key, NONCE_TTL_MS)).count === 1;
  } catch {
    return countInMemory(key, NONCE_TTL_MS).count === 1;
  }
}

/* ------------------------------------------------------------------ */
/* Signature                                                           */
/* ------------------------------------------------------------------ */

export type VerifyResult = { address: string } | { problem: "expired" | "invalid" };

/** Checks a signed sign-in message made for `host`, and uses up its nonce. */
export async function verifySignIn(message: string, signature: Hex, host: string): Promise<VerifyResult> {
  const fields = parseSiweMessage(message);
  const { address, nonce } = fields;
  if (!address || !nonce || !validateSiweMessage({ message: fields, domain: host })) return { problem: "invalid" };
  if (!isNonceValid(nonce)) return { problem: "expired" };
  // An EIP-191 personal_sign check, done here with no network call. It throws on a malformed signature.
  const signed = await verifyMessage({ address, message, signature }).catch(() => false);
  if (!signed) return { problem: "invalid" };
  if (!(await useNonce(nonce))) return { problem: "expired" };
  return { address: address.toLowerCase() };
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

/** "address.expiry.signature" */
export function createSession(address: string): string {
  const value = `${address.toLowerCase()}.${Date.now() + SESSION_TTL_MS}`;
  return `${value}.${sign("session", value)}`;
}

function readSession(token: string): string | null {
  const [address, expires, signature, ...rest] = token.split(".");
  if (!signature || rest.length || !signatureMatches("session", `${address}.${expires}`, signature)) return null;
  return Number(expires) > Date.now() && isAddress(address, { strict: false }) ? address : null;
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** The verified wallet behind a request, in lowercase, or null. */
export function sessionWallet(req: Request): string | null {
  const token = readCookie(req, SESSION_COOKIE);
  return token === null ? null : readSession(token);
}

export function setSessionCookie(res: NextResponse, token: string | null) {
  res.cookies.set(SESSION_COOKIE, token ?? "", {
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    path: "/",
    maxAge: token ? SESSION_TTL_MS / 1000 : 0,
  });
}

/** For routes that need a signed-in wallet: the wallet, or a ready-to-send 401. */
export function requireWallet(req: Request): { wallet: string } | { response: NextResponse<ApiError> } {
  const wallet = sessionWallet(req);
  return wallet ? { wallet } : { response: walletRequired() };
}

export function walletRequired(message = "Connect and verify your wallet to use this feature."): NextResponse<ApiError> {
  const response = apiError(401, WALLET_REQUIRED, message);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/* ------------------------------------------------------------------ */
/* Browsers without a wallet                                           */
/* ------------------------------------------------------------------ */

/**
 * Free keys made without a wallet belong to the browser that made them. Its id
 * is stored where a wallet address would be, and can't be mistaken for one.
 * Letters, digits and "_" only: other characters are escaped in cookies.
 */
const BROWSER_ID_RE = /^anon_[0-9a-f]{32}$/;

export const newBrowserId = () => `anon_${randomBytes(16).toString("hex")}`;

/** This browser's id, or null if it has never made a key without a wallet. */
export function browserId(req: Request): string | null {
  const [id, signature, ...rest] = (readCookie(req, BROWSER_COOKIE) ?? "").split(".");
  return signature && !rest.length && BROWSER_ID_RE.test(id) && signatureMatches("browser", id, signature) ? id : null;
}

export function setBrowserCookie(res: NextResponse, id: string) {
  res.cookies.set(BROWSER_COOKIE, `${id}.${sign("browser", id)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    path: "/",
    maxAge: BROWSER_TTL_SECONDS,
  });
}

/** Whose keys a request may see and change: the signed-in wallet's, then this browser's own free ones. */
export const keyOwners = (req: Request): string[] => [sessionWallet(req), browserId(req)].filter((o) => o !== null);
