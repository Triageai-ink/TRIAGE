/**
 * POST /api/v1/payments/record   { apiKeyId, creditUsd: 5 | 10 | 25, txHash }
 *
 * Saves a USDC payment made on Base for one of your API keys. The fee and total
 * are worked out here, and the transfer (from your signed-in wallet, to the
 * treasury, for exactly that total) is checked on-chain before anything is saved.
 *
 *   201 { payment }        saved
 *   200 { payment }        this payment was already saved: repeating is harmless
 *   409 payment_pending    not confirmed yet, ask again after Retry-After seconds
 *
 * Needs a signed-in wallet (401 wallet_required otherwise).
 */
import { NextResponse } from "next/server";
import type { Address } from "viem";
import { apiError, parseJsonBody, storageError } from "@/lib/api";
import {
  PAYMENT_CHAIN,
  PAYMENT_PENDING,
  TREASURY_MISSING_NOTICE,
  paymentQuote,
  recordPaymentSchema,
  treasuryWallet,
  type PaymentRecord,
  type RecordPaymentResponse,
} from "@/lib/payments";
import { requireWallet } from "@/server/auth";
import { db } from "@/server/db";
import { checkUsdcTransfer, type PaymentCheck } from "@/server/usdc";

const saved = (payment: PaymentRecord, status: number) =>
  NextResponse.json({ payment } satisfies RecordPaymentResponse, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const owner = requireWallet(req);
  if ("response" in owner) return owner.response;
  const treasury = treasuryWallet();
  if (!treasury) return apiError(503, "payments_unavailable", TREASURY_MISSING_NOTICE);
  const parsed = await parseJsonBody(req, recordPaymentSchema);
  if ("response" in parsed) return parsed.response;
  const { apiKeyId, creditUsd, txHash } = parsed.data;

  /** The answer when this transaction is already saved, or null. */
  const existing = async () => {
    const found = await db.payments.findByTx(txHash);
    if (!found) return null;
    return found.ownerWallet === owner.wallet && found.apiKeyId === apiKeyId
      ? saved(found, 200)
      : apiError(409, "payment_already_used", "This payment was already used for another key.");
  };

  try {
    if (!(await db.apiKeys.get(owner.wallet, apiKeyId))) return apiError(404, "not_found", "No key with that id.");
    const repeat = await existing();
    if (repeat) return repeat;
  } catch (err) {
    return storageError(err);
  }

  const quote = paymentQuote(creditUsd);
  let check: PaymentCheck;
  try {
    check = await checkUsdcTransfer({ txHash, from: owner.wallet as Address, to: treasury, atomic: quote.atomic });
  } catch (err) {
    console.error(err instanceof Error ? err.message : "Payment check failed");
    return apiError(503, "chain_unavailable", "Base can't be reached right now, so the payment wasn't checked. Try again in a minute.");
  }
  if (check === "pending") {
    const res = apiError(409, PAYMENT_PENDING, "Base hasn't confirmed this payment yet. Try again in a few seconds.");
    res.headers.set("Retry-After", "3");
    return res;
  }
  if (check === "failed") return apiError(400, "payment_failed", "This transaction failed on Base, so no USDC was sent.");
  if (check === "mismatch") {
    return apiError(400, "payment_mismatch", `This transaction isn't a payment of ${quote.totalUsd.toFixed(2)} USDC from your wallet to Triage.`);
  }

  try {
    const payment = await db.payments.create({
      ownerWallet: owner.wallet,
      apiKeyId,
      creditUsd: quote.creditUsd,
      feeUsd: quote.feeUsd,
      totalUsdc: quote.totalUsd,
      txHash,
      chain: PAYMENT_CHAIN,
      status: "confirmed",
    });
    return saved(payment, 201);
  } catch (err) {
    // Two requests at once: the table's unique tx_hash lets only the first one in.
    const repeat = await existing().catch(() => null);
    return repeat ?? storageError(err);
  }
}
