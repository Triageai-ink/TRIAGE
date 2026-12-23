/**
 * Wallet sign-in. SERVER ONLY.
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
export const NONCE_TTL_MS = 5 * 60_000;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60_000;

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
const sign = (use: "nonce" | "session", value: string) =>
  createHmac("sha256", secret()).update(`triage:${use}:${value}`).digest("hex");

function signatureMatches(use: "nonce" | "session", value: string, signature: string): boolean {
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

/** The verified wallet behind a request, in lowercase, or null. */
export function sessionWallet(req: Request): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (part.slice(0, eq).trim() === SESSION_COOKIE) return readSession(part.slice(eq + 1).trim());
  }
  return null;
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
  if (wallet) return { wallet };
  const response = apiError(401, WALLET_REQUIRED, "Connect and verify your wallet to use this feature.");
  response.headers.set("Cache-Control", "no-store");
  return { response };
}
