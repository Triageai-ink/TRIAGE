/**
 * Pay-per-key: each payment in USDC on Base buys one API key. There is no
 * account balance. This is what the browser and the server agree on: how a
 * stack's price is worked out, the routing fee, and the total that must arrive.
 */
import { encodeFunctionData, erc20Abi, getAddress, isAddress, zeroAddress, type Address, type Hex } from "viem";
import { z } from "zod";
import type { RankedModel } from "@/lib/smart-router";

export const USDC_ADDRESS: Address = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const PAYMENT_CHAIN = "base";

export const ROUTING_FEE_PERCENT = 10;
/** A model that charges per request counts as this many requests (one per 20,000 tokens, as in the ranker). */
export const REQUESTS_PER_MILLION = 50;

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
  /** The models' prices added up. It becomes the key's spend cap. */
  creditUsd: number;
  feeUsd: number;
  totalUsd: number;
  /** The total in USDC's smallest unit (6 decimals). */
  atomic: bigint;
}

/** USDC has 6 decimals, so amounts are added up in millionths of a dollar and never drift. */
const MICRO = 1_000_000;
const toMicro = (usd: number) => Math.round(usd * MICRO);

export function paymentQuote(creditUsd: number): PaymentQuote {
  const credit = toMicro(creditUsd);
  const fee = Math.round((credit * ROUTING_FEE_PERCENT) / 100);
  const total = credit + fee;
  return { creditUsd: credit / MICRO, feeUsd: fee / MICRO, totalUsd: total / MICRO, atomic: BigInt(total) };
}

/** The exact amount: at least two decimals, and up to USDC's six when they matter. */
export const formatDollars = (usd: number) => `$${usd.toFixed(6).replace(/0{1,4}$/, "")}`;

/** Small USD amounts with enough precision to compare (e.g. $0.00052). */
export function formatUsd(v: number): string {
  if (v === 0) return "$0.00";
  if (v < 0.001) return `$${v.toFixed(6)}`;
  if (v < 1) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

export type ModelPrice = Pick<RankedModel, "pricePerMillion" | "pricePerRequest">;

/** What one model adds to a key's price in USD, or null when its price varies or isn't known. */
export function modelPrice(m: ModelPrice | undefined): number | null {
  if (!m || (m.pricePerMillion === null && !m.pricePerRequest)) return null;
  return (m.pricePerMillion ?? 0) + (m.pricePerRequest ?? 0) * REQUESTS_PER_MILLION;
}

/** The prices of all the models added up: 0 for a free stack, null for no models or an unknown price. */
export function stackSubtotal(ids: string[], models: Record<string, ModelPrice>): number | null {
  if (!ids.length) return null;
  let micro = 0;
  for (const id of ids) {
    const price = modelPrice(models[id]);
    if (price === null) return null;
    micro += toMicro(price);
  }
  return micro / MICRO;
}

export const usdcTransferData = (to: Address, atomic: bigint): Hex =>
  encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, atomic] });

/* ------------------------------------------------------------------ */
/* Paying in POST /api/v1/keys                                         */
/* ------------------------------------------------------------------ */

export const txHashSchema = z
  .string({ error: "Send the transaction hash as text." })
  .trim()
  .regex(/^0x[0-9a-fA-F]{64}$/, "That isn't a transaction hash.")
  .transform((v) => v.toLowerCase() as Hex);

/** Sent with HTTP 402 when a key has paid models and no payment came with the request. */
export interface PaymentRequiredResponse {
  quote: Omit<PaymentQuote, "atomic">;
}

/** One row of triage_payments. */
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

/** Error code while the network hasn't confirmed the transaction yet: ask again shortly. */
export const PAYMENT_PENDING = "payment_pending";
/** Error codes after which a transaction can never pay for a key. */
export const PAYMENT_DEAD = ["payment_failed", "payment_already_used"];
