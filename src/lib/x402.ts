/**
 * x402 test quotes for GET /api/v1/x402/test-quote. Server only.
 *
 * SIMULATED: nothing is signed or settled on-chain.
 */
import type { X402Quote } from "@/types/triage";
import { API_BASE_URL, ROUTER_MODEL } from "@/lib/integrations";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { USDC_ADDRESS, treasuryWallet } from "@/lib/payments";
import { TRIAGE_DISCOUNT_PCT } from "@/lib/router-sim";

export const X402_VERSION = 2;
/** Base mainnet as a CAIP-2 chain id. */
export const BASE_NETWORK = "eip155:8453";

/** Sandbox price of one routed request, in USD. */
export const PRICE_PER_REQUEST_USD = 0.01;
/** SIMULATED reference price used to convert USD into $TRIAGE. */
export const TRIAGE_REFERENCE_PRICE_USD = 0.04;
/** Where payments go: the real treasury, or this name in its place until one is set up. */
export const payTo = (): string => treasuryWallet() ?? "TRIAGE_TREASURY_WALLET";
export const RESOURCE_URL = `${API_BASE_URL}/chat/completions`;
const MAX_TIMEOUT_SECONDS = 60;
/** How long a quote stays valid, in seconds. */
export const QUOTE_TTL_SECONDS = 300;

export type PayAsset = "usdc" | "triage";

export interface AssetInfo {
  id: PayAsset;
  label: string;
  symbol: string;
  address: string;
  decimals: number;
  /** EIP-712 domain the token uses for EIP-3009 signatures. */
  eip712: { name: string; version: string };
  discountPct: number;
  /** True while the token isn't deployed, so there is a name in place of its address. */
  placeholder: boolean;
}

export const ASSETS: Record<PayAsset, AssetInfo> = {
  usdc: {
    id: "usdc",
    label: "USDC on Base",
    symbol: "USDC",
    address: USDC_ADDRESS,
    decimals: 6,
    eip712: { name: "USD Coin", version: "2" },
    discountPct: 0,
    placeholder: false,
  },
  triage: {
    id: "triage",
    label: "$TRIAGE",
    symbol: "TRIAGE",
    address: "TRIAGE_TOKEN_ADDRESS",
    decimals: 18,
    eip712: { name: "TRIAGE", version: "1" },
    discountPct: TRIAGE_DISCOUNT_PCT,
    placeholder: true,
  },
};

/** What quotes can be paid with: USDC only until Phase 2. */
export const PAY_ASSETS: PayAsset[] = PHASE2_TOKEN_ENABLED ? ["usdc", "triage"] : ["usdc"];

/* ------------------------------------------------------------------ */
/* Amounts                                                             */
/* ------------------------------------------------------------------ */

const MICRO = BigInt(1_000_000);

/** USD to pay after the asset's discount, in micro-dollars (exact). */
function microUsd(asset: AssetInfo): bigint {
  const base = BigInt(Math.round(PRICE_PER_REQUEST_USD * 1_000_000));
  return (base * BigInt(100 - asset.discountPct)) / BigInt(100);
}

/** Amount in the asset's smallest unit, as x402 expects it. */
export function atomicAmount(asset: PayAsset): string {
  const a = ASSETS[asset];
  const scale = BigInt(10) ** BigInt(a.decimals);
  if (a.id === "usdc") return ((microUsd(a) * scale) / MICRO).toString();
  const priceMicro = BigInt(Math.round(TRIAGE_REFERENCE_PRICE_USD * 1_000_000));
  return ((microUsd(a) * scale) / priceMicro).toString();
}

/* ------------------------------------------------------------------ */
/* Session                                                             */
/* ------------------------------------------------------------------ */

export interface X402Session {
  quoteId: string;
  /** Unix seconds when the quote was issued. */
  issuedAt: number;
}

function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return "0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function newSession(): X402Session {
  return {
    quoteId: `q_${randomHex(6).slice(2)}`,
    issuedAt: Math.floor(Date.now() / 1000),
  };
}

/* ------------------------------------------------------------------ */
/* Quote & wire payloads                                               */
/* ------------------------------------------------------------------ */

export function buildQuote(asset: PayAsset, s: X402Session): X402Quote {
  const a = ASSETS[asset];
  return {
    quoteId: s.quoteId,
    scheme: "exact",
    network: BASE_NETWORK,
    asset: a.address,
    assetSymbol: a.symbol,
    maxAmountRequired: atomicAmount(asset),
    payTo: payTo(),
    resource: RESOURCE_URL,
    description: "One routed chat completion via the TRIAGE Smart Router",
    modelId: ROUTER_MODEL,
    maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
    expiresAt: new Date((s.issuedAt + QUOTE_TTL_SECONDS) * 1000).toISOString(),
  };
}

/** One entry of `accepts`, in x402 v2 PaymentRequirements form. */
function requirement(q: X402Quote) {
  const a = Object.values(ASSETS).find((x) => x.address === q.asset)!;
  return {
    scheme: q.scheme,
    network: q.network,
    amount: q.maxAmountRequired,
    asset: q.asset,
    payTo: q.payTo,
    maxTimeoutSeconds: q.maxTimeoutSeconds,
    extra: { name: a.eip712.name, version: a.eip712.version },
  };
}

function resource(q: X402Quote) {
  return { url: q.resource, description: q.description, mimeType: "application/json" };
}

/** The decoded PAYMENT-REQUIRED header. The server offers every enabled asset. */
export function paymentRequired(s: X402Session) {
  const quotes = PAY_ASSETS.map((k) => buildQuote(k, s));
  return {
    x402Version: X402_VERSION,
    error: "PAYMENT-SIGNATURE header is required",
    resource: resource(quotes[0]),
    accepts: quotes.map(requirement),
  };
}

/** Base64 of the JSON, as x402 sends it in headers. */
export function encodeHeader(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}
