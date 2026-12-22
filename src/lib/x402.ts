/**
 * x402 Agent Pay: SIMULATED handshake data.
 *
 * Builds the three-step x402 flow (402 → signed retry → settled 200) on Base
 * for the Integrations Hub. Nothing is signed or settled on-chain: signatures,
 * nonces and transaction hashes are random sandbox values. The Integrations
 * page takes its quote id and expiry from /api/v1/x402/test-quote.
 */
import type { X402Quote } from "@/types/triage";
import { API_BASE_URL, ROUTER_MODEL, SANDBOX_AGENT_WALLET } from "@/lib/integrations";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { TRIAGE_DISCOUNT_PCT } from "@/lib/router-sim";

export const X402_VERSION = 2;
/** Base mainnet as a CAIP-2 chain id. */
export const BASE_NETWORK = "eip155:8453";
export const BASE_CHAIN_ID = 8453;

/** Sandbox price of one routed request, in USD. */
export const PRICE_PER_REQUEST_USD = 0.01;
/** SIMULATED reference price used to convert USD into $TRIAGE. */
export const TRIAGE_REFERENCE_PRICE_USD = 0.04;
/** Sandbox treasury that receives payments. */
export const SANDBOX_PAY_TO = "0x8d1c4e7a2b9f06c35e8a1d47b2c09e6f3a5d8b14";
export const FACILITATOR_URL = "https://facilitator.triage.example";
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
  /** True while the token isn't deployed and the address is a stand-in. */
  placeholder: boolean;
}

export const ASSETS: Record<PayAsset, AssetInfo> = {
  usdc: {
    id: "usdc",
    label: "USDC on Base",
    symbol: "USDC",
    address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    decimals: 6,
    eip712: { name: "USD Coin", version: "2" },
    discountPct: 0,
    placeholder: false,
  },
  triage: {
    id: "triage",
    label: "$TRIAGE",
    symbol: "TRIAGE",
    address: "0x0000000000000000000000000000000000007a1e",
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

export function usdToPay(asset: PayAsset): number {
  return Number(microUsd(ASSETS[asset])) / 1_000_000;
}

/** Amount in the asset's smallest unit, as x402 expects it. */
export function atomicAmount(asset: PayAsset): string {
  const a = ASSETS[asset];
  const scale = BigInt(10) ** BigInt(a.decimals);
  if (a.id === "usdc") return ((microUsd(a) * scale) / MICRO).toString();
  const priceMicro = BigInt(Math.round(TRIAGE_REFERENCE_PRICE_USD * 1_000_000));
  return ((microUsd(a) * scale) / priceMicro).toString();
}

/** "0.175" from "175000000000000000" with 18 decimals. */
export function formatUnits(atomic: string, decimals: number): string {
  const v = BigInt(atomic);
  const scale = BigInt(10) ** BigInt(decimals);
  const whole = v / scale;
  const frac = (v % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/* ------------------------------------------------------------------ */
/* Session: the random parts of one handshake                          */
/* ------------------------------------------------------------------ */

export interface X402Session {
  quoteId: string;
  /** Unix seconds when the quote was issued. */
  issuedAt: number;
  payer: string;
  nonce: string;
  txHash: string;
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
    payer: SANDBOX_AGENT_WALLET,
    nonce: randomHex(32),
    txHash: randomHex(32),
  };
}

/** Deterministic stand-in for an ECDSA signature: 65 bytes derived from the input. */
function fakeSignature(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  let x = (h1 ^ h2) >>> 0 || 1;
  let out = "0x";
  for (let i = 0; i < 64; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out += ((x >>> 0) & 0xff).toString(16).padStart(2, "0");
  }
  return out + "1b"; // v = 27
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
    payTo: SANDBOX_PAY_TO,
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

/** Step 1: decoded PAYMENT-REQUIRED header. The server offers every enabled asset. */
export function paymentRequired(s: X402Session) {
  const quotes = PAY_ASSETS.map((k) => buildQuote(k, s));
  return {
    x402Version: X402_VERSION,
    error: "PAYMENT-SIGNATURE header is required",
    resource: resource(quotes[0]),
    accepts: quotes.map(requirement),
  };
}

export function authorization(q: X402Quote, s: X402Session) {
  return {
    from: s.payer,
    to: q.payTo,
    value: q.maxAmountRequired,
    validAfter: String(s.issuedAt - 600),
    validBefore: String(s.issuedAt + q.maxTimeoutSeconds),
    nonce: s.nonce,
  };
}

/** Step 2: the EIP-712 message the agent signs (EIP-3009 TransferWithAuthorization). */
export function typedData(q: X402Quote, s: X402Session) {
  const a = Object.values(ASSETS).find((x) => x.address === q.asset)!;
  return {
    domain: { name: a.eip712.name, version: a.eip712.version, chainId: BASE_CHAIN_ID, verifyingContract: q.asset },
    primaryType: "TransferWithAuthorization",
    message: authorization(q, s),
  };
}

/** Step 2: decoded PAYMENT-SIGNATURE header. */
export function paymentPayload(q: X402Quote, s: X402Session) {
  const auth = authorization(q, s);
  return {
    x402Version: X402_VERSION,
    resource: resource(q),
    accepted: requirement(q),
    payload: { signature: fakeSignature(JSON.stringify(auth) + q.asset), authorization: auth },
  };
}

/** Step 3: what the facilitator returns from /verify and /settle. */
export function facilitatorResults(s: X402Session) {
  return {
    verify: { isValid: true, payer: s.payer },
    settle: { success: true, transaction: s.txHash, network: BASE_NETWORK, payer: s.payer },
  };
}

/** Step 3: decoded PAYMENT-RESPONSE header. */
export function paymentResponse(s: X402Session) {
  return facilitatorResults(s).settle;
}

/** Step 3: the 200 OK body, an OpenAI-compatible chat completion. */
export function completionBody(s: X402Session) {
  return {
    id: `chatcmpl-${s.quoteId.slice(2)}`,
    object: "chat.completion",
    created: s.issuedAt + 2,
    model: ROUTER_MODEL,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: "High risk: don't approve. The contract forces an unlimited allowance and blocks sells (honeypot).",
        },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 486, completion_tokens: 31, total_tokens: 517 },
  };
}

export const REQUEST_BODY = {
  model: ROUTER_MODEL,
  messages: [{ role: "user", content: "Is it safe to approve this token for the presale?" }],
};

/** Base64 of the JSON, as x402 sends it in headers. */
export function encodeHeader(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

export function decodeHeader(b64: string): unknown {
  const bin = atob(b64);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}
