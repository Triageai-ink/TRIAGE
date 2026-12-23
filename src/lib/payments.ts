/**
 * Pay-per-key: each payment in USDC on Base buys the usage allowance of one API
 * key. There is no account balance. This is what the browser and the server
 * agree on: the amounts on offer, the routing fee, and the total that must arrive.
 */
import { encodeFunctionData, erc20Abi, getAddress, isAddress, zeroAddress, type Address, type Hex } from "viem";
import { z } from "zod";
import type { RankedModel } from "@/lib/smart-router";

export const USDC_ADDRESS: Address = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const PAYMENT_CHAIN = "base";

export const CREDIT_PACKS = [5, 10, 25] as const;
export type CreditPack = (typeof CREDIT_PACKS)[number];
export const DEFAULT_CREDIT_PACK: CreditPack = 5;
export const ROUTING_FEE_PERCENT = 10;

export const TREASURY_MISSING_NOTICE =
  "USDC checkout activates as soon as the treasury wallet is configured — you can still create a free-tier key or use BYOK.";

/** Where payments go, or null until NEXT_PUBLIC_TREASURY_WALLET holds a valid address. */
export function treasuryWallet(): Address | null {
  // Written out in full: Next.js only fills in NEXT_PUBLIC_ values it can see.
  const value = process.env.NEXT_PUBLIC_TREASURY_WALLET?.trim() ?? "";
  if (!isAddress(value, { strict: false }) || value === zeroAddress) return null;
  return getAddress(value);
}

/* ------------------------------------------------------------------ */
/* Amounts                                                             */
/* ------------------------------------------------------------------ */

export interface PaymentQuote {
  creditUsd: number;
  feeUsd: number;
  totalUsd: number;
  /** The total in USDC's smallest unit (6 decimals). */
  atomic: bigint;
}

/** Worked out in whole cents, so the total always matches what is shown. */
export function paymentQuote(creditUsd: number): PaymentQuote {
  const credit = Math.round(creditUsd * 100);
  const fee = Math.round((credit * ROUTING_FEE_PERCENT) / 100);
  const total = credit + fee;
  return { creditUsd: credit / 100, feeUsd: fee / 100, totalUsd: total / 100, atomic: BigInt(total) * BigInt(10_000) };
}

export const formatDollars = (usd: number) => `$${usd.toFixed(2)}`;

export type StackCost = "free" | "paid";

/** "free" only when every model costs $0. A price that varies or isn't known counts as paid. Null for no models. */
export function stackCost(ids: string[], models: Record<string, Pick<RankedModel, "pricePerMillion" | "pricePerRequest">>): StackCost | null {
  if (!ids.length) return null;
  return ids.every((id) => models[id]?.pricePerMillion === 0 && !models[id].pricePerRequest) ? "free" : "paid";
}

/**
 * A new key's spend cap: $0 for a free key, otherwise the usage amount chosen.
 * A payment already sent always counts in full, whatever models are picked now.
 */
export const keySpendCap = (cost: StackCost | null, usageUsd: number, alreadyPaid: boolean): number =>
  cost === "free" && !alreadyPaid ? 0 : usageUsd;

export const usdcTransferData = (to: Address, atomic: bigint): Hex =>
  encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, atomic] });

/* ------------------------------------------------------------------ */
/* POST /api/v1/payments/record                                        */
/* ------------------------------------------------------------------ */

export const recordPaymentSchema = z.strictObject({
  apiKeyId: z.string({ error: "Send the id of the key this payment is for." }).trim().min(1).max(64),
  creditUsd: z.union(CREDIT_PACKS.map((p) => z.literal(p)), `creditUsd must be one of: ${CREDIT_PACKS.join(", ")}.`),
  txHash: z
    .string({ error: "Send the transaction hash as text." })
    .trim()
    .regex(/^0x[0-9a-fA-F]{64}$/, "That isn't a transaction hash.")
    .transform((v) => v.toLowerCase() as Hex),
});
export type RecordPaymentRequest = z.input<typeof recordPaymentSchema>;

export interface PaymentRecord {
  ownerWallet: string;
  apiKeyId: string;
  creditUsd: number;
  feeUsd: number;
  totalUsdc: number;
  txHash: string;
  chain: string;
  status: string;
}
export interface RecordPaymentResponse {
  payment: PaymentRecord;
}
/** Error code while the network hasn't confirmed the transaction yet: ask again shortly. */
export const PAYMENT_PENDING = "payment_pending";
