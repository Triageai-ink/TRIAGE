/**
 * /api/v1/keys: your Triage API keys.
 *
 *   GET  → { keys, activeCount, maxActiveKeys, persistent }     list your keys
 *   POST { name?, txHash?, …stack } → 201 { key, secret }       create one
 *
 * The server works out the price: the models' live prices added up, plus the
 * routing fee. $0 makes a free key at once, which only runs free models and
 * needs no wallet. Paid models need a signed-in wallet and `txHash`, a USDC
 * transfer on Base from that wallet to the treasury for at least that total. It
 * is checked on-chain and saved in triage_payments before the key is made, with
 * the subtotal as its spend cap.
 *
 *   401 wallet_required              paid models and no signed-in wallet
 *   402 payment_required { quote }   paid models and no txHash: pay quote.totalUsd
 *   409 payment_pending              not confirmed yet, ask again after Retry-After
 *   409 payment_already_used         one payment makes one key
 *   429 rate_limited                 too many keys without a wallet from this IP address
 *   503 payments_not_configured      no treasury wallet: only free keys can be made
 *
 * The stack is how the key picks models for "triage/auto": job, customPrompt,
 * filters, routingMode ("auto" | "preselected") and selectedModels (up to 10,
 * and at least 1 in "preselected" mode). PATCH /api/v1/keys/{id} changes it.
 *
 * A key belongs to the signed-in wallet. Without one, a free key belongs to the
 * browser, through a signed HttpOnly cookie. Only that wallet's and that
 * browser's keys are ever listed. Without a name, the key is named after its
 * job. The full key is returned once, at creation. Only
 * its SHA-256 hash is stored, and the hash is never returned.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import type { Address, Hex } from "viem";
import { z } from "zod";
import {
  KEY_PREFIX,
  MAX_ACTIVE_KEYS,
  createKeySchema,
  defaultKeyName,
  type ApiKeyRecord,
  type CreateKeyResponse,
  type ListKeysResponse,
} from "@/lib/integrations";
import { parseJsonBody, apiError, storageError } from "@/lib/api";
import { PAYMENT_CHAIN, PAYMENT_PENDING, TREASURY_MISSING_NOTICE, formatDollars, treasuryWallet, txHashSchema, type PaymentQuote } from "@/lib/payments";
import { browserId, keyOwners, newBrowserId, sessionWallet, setBrowserCookie, walletRequired } from "@/server/auth";
import { clientIp } from "@/server/client-ip";
import { countInMemory, countShared } from "@/server/counters";
import { db, isPersistent } from "@/server/db";
import { stackShape } from "@/lib/smart-router";
import { priceStack } from "@/server/key-price";
import { resolveStack } from "@/server/key-stack";
import { checkUsdcTransfer, type PaymentCheck } from "@/server/usdc";

const NO_STORE = { "Cache-Control": "no-store" };

/** Keys that one IP address can make without a wallet each day. Clearing cookies doesn't reset it. */
export const ANONYMOUS_KEY_LIMIT = 10;
const DAY_MS = 24 * 60 * 60_000;

/** Strict, so a cap or price sent by the caller is refused instead of silently ignored. */
const createSchema = z.strictObject({
  name: createKeySchema.shape.name.optional(),
  txHash: txHashSchema.optional(),
  ...stackShape,
});

/** Every key of these owners, newest first. */
async function listAll(owners: string[]): Promise<ApiKeyRecord[]> {
  const lists = await Promise.all(owners.map((o) => db.apiKeys.list(o)));
  return lists.flat().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function GET(req: Request) {
  try {
    const keys = await listAll(keyOwners(req));
    const body: ListKeysResponse = {
      keys,
      activeCount: keys.filter((k) => !k.revoked).length,
      maxActiveKeys: MAX_ACTIVE_KEYS,
      persistent: isPersistent(),
    };
    const res = NextResponse.json(body, { headers: NO_STORE });
    const browser = browserId(req);
    if (browser) setBrowserCookie(res, browser);
    return res;
  } catch (err) {
    return storageError(err);
  }
}

/** Counts one key made without a wallet, or returns a ready-to-send 429. */
async function anonymousLimit(req: Request): Promise<NextResponse | null> {
  const key = `anonymous-keys:${clientIp(req)}`;
  const used = await countShared(key, DAY_MS).catch(() => countInMemory(key, DAY_MS));
  if (used.count <= ANONYMOUS_KEY_LIMIT) return null;
  const res = apiError(429, "rate_limited", "Too many free keys were made from your network today. Try again tomorrow, or connect a wallet to make one now.");
  res.headers.set("Retry-After", String(Math.max(1, Math.ceil(used.resetMs / 1000))));
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/** The key a payment is for, once the payment is checked and saved. */
type Settled = { keyId: string; creditUsd: number } | { response: NextResponse };

/** Checks the transfer on Base and saves it, so that it can't be used again. Throws if storage fails. */
async function settle(wallet: string, treasury: Address, txHash: Hex, quote: PaymentQuote): Promise<Settled> {
  const refuse = (status: number, code: string, message: string) => ({ response: apiError(status, code, message) });
  const alreadyUsed = () => refuse(409, "payment_already_used", "This payment was already used for a key. Each payment makes one key.");
  const mismatch = () => refuse(400, "payment_mismatch", `This transaction isn't a payment of at least ${formatDollars(quote.totalUsd)} USDC from your wallet to Triage.`);

  const used = await db.payments.findByTx(txHash);
  if (used) {
    if (used.ownerWallet !== wallet || (await db.apiKeys.get(wallet, used.apiKeyId))) return alreadyUsed();
    // Saved earlier, but making its key failed. Finish that now, for what was paid.
    return quote.creditUsd <= used.creditUsd ? { keyId: used.apiKeyId, creditUsd: used.creditUsd } : mismatch();
  }

  let check: PaymentCheck;
  try {
    check = await checkUsdcTransfer({ txHash, from: wallet as Address, to: treasury, atomic: quote.atomic });
  } catch (err) {
    console.error(err instanceof Error ? err.message : "Payment check failed");
    return refuse(503, "chain_unavailable", "Base can't be reached right now, so the payment wasn't checked. Try again in a minute.");
  }
  if (check === "pending") {
    const pending = refuse(409, PAYMENT_PENDING, "Base hasn't confirmed this payment yet. Try again in a few seconds.");
    pending.response.headers.set("Retry-After", "3");
    return pending;
  }
  if (check === "failed") return refuse(400, "payment_failed", "This transaction failed on Base, so no USDC was sent.");
  if (check === "mismatch") return mismatch();

  const keyId = randomUUID();
  try {
    await db.payments.create({
      ownerWallet: wallet,
      apiKeyId: keyId,
      creditUsd: quote.creditUsd,
      feeUsd: quote.feeUsd,
      totalUsdc: quote.totalUsd,
      txHash,
      chain: PAYMENT_CHAIN,
      status: "confirmed",
    });
  } catch (err) {
    // Two requests at once: the table's unique tx_hash lets only the first one in.
    const saved = await db.payments.findByTx(txHash);
    if (!saved) throw err;
    if (saved.apiKeyId !== keyId) return alreadyUsed();
  }
  return { keyId, creditUsd: quote.creditUsd };
}

export async function POST(req: Request) {
  const wallet = sessionWallet(req);
  // Another site's form must not be able to replace this browser's cookie.
  if (!wallet && req.headers.get("sec-fetch-site") === "cross-site") return apiError(403, "cross_site", "Create keys on the Triage site.");
  const parsed = await parseJsonBody(req, createSchema);
  if ("response" in parsed) return parsed.response;
  const { name: chosenName, txHash, ...changes } = parsed.data;
  const resolved = await resolveStack(changes);
  if ("response" in resolved) return resolved.response;
  const priced = await priceStack(resolved.stack);
  if ("response" in priced) return priced.response;
  const { atomic: _, ...quote } = priced.quote;
  const free = quote.totalUsd === 0;
  if (!free && !wallet) return walletRequired("This key has paid models. Connect and verify your wallet to pay for it, or pick only free models.");
  const treasury = treasuryWallet();
  if (!free && !treasury) return apiError(503, "payments_not_configured", TREASURY_MISSING_NOTICE);

  try {
    const active = (await listAll(keyOwners(req))).filter((k) => !k.revoked);
    if (active.length >= MAX_ACTIVE_KEYS) {
      return apiError(409, "key_limit_reached", `You can have up to ${MAX_ACTIVE_KEYS} active keys. Revoke one to create another.`);
    }
    const name = chosenName ?? defaultKeyName(resolved.stack.job, free, active.map((k) => k.name));
    if (active.some((k) => k.name.toLowerCase() === name.toLowerCase())) {
      const message = "You already have an active key with this name.";
      return apiError(409, "duplicate_name", message, [{ field: "name", message }]);
    }

    let paid: Settled = { keyId: randomUUID(), creditUsd: 0 };
    if (!free && wallet) {
      if (!txHash) {
        const message = `This key has paid models. Send ${formatDollars(quote.totalUsd)} USDC on Base to Triage, then repeat the request with its txHash.`;
        return NextResponse.json({ error: { code: "payment_required", message }, quote }, { status: 402, headers: NO_STORE });
      }
      paid = await settle(wallet, treasury!, txHash, priced.quote);
      if ("response" in paid) return paid.response;
    }

    const limited = wallet ? null : await anonymousLimit(req);
    if (limited) return limited;
    const owner = wallet ?? browserId(req) ?? newBrowserId();

    const secret = KEY_PREFIX + randomBytes(16).toString("hex");
    const key = await db.apiKeys.create(owner, {
      id: paid.keyId,
      name,
      prefix: `${secret.slice(0, KEY_PREFIX.length + 4)}...`,
      hash: createHash("sha256").update(secret).digest("hex"),
      spendCapUsd: paid.creditUsd,
      ...resolved.stack,
    });
    const body: CreateKeyResponse = { key, secret };
    const res = NextResponse.json(body, { status: 201, headers: NO_STORE });
    if (!wallet) setBrowserCookie(res, owner);
    return res;
  } catch (err) {
    return storageError(err);
  }
}
