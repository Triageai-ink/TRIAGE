/**
 * Browser-side calls to the TRIAGE /api/v1 routes, one typed function each.
 *
 * Every function throws ApiClientError when the server answers with an
 * error (the { error: { code, message, issues } } shape from src/lib/api.ts)
 * or can't be reached, so pages handle failures in one way.
 */
import type {
  ClaimSubmissionResponse,
  ListSubmissionsResponse,
  RouteDecision,
  RouterExecuteRequest,
  RouterExecuteResponse,
  RouterSimulateRequest,
  ScamTestSubmission,
  X402TestQuoteResponse,
} from "@/types/triage";
import type { ApiKeyRecord, CreateKeyResponse, ListKeysResponse } from "@/lib/integrations";
import type { KeyStack, RecommendRequest, RecommendResponse } from "@/lib/smart-router";
import type { RecordPaymentRequest, RecordPaymentResponse } from "@/lib/payments";
import type { TokenTierResponse } from "@/lib/token";
import type { PayAsset } from "@/lib/x402";
import { WALLET_REQUIRED, type NonceResponse, type SessionResponse, type VerifyRequest } from "@/lib/auth";
import type { ApiError, ApiIssue } from "@/lib/api";

const BASE = "/api/v1";

/** Sent to `window` when the server says no wallet is signed in, so the whole page locks at once. */
export const WALLET_REQUIRED_EVENT = "triage:wallet-required";

export class ApiClientError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server couldn't be reached. */
    readonly status: number,
    readonly code: string,
    readonly issues: ApiIssue[] = [],
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

async function request<T>(path: string, init: RequestInit = {}, okStatuses: number[] = []): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
  } catch {
    throw new ApiClientError("Couldn't reach the TRIAGE server. Check your connection and try again.", 0, "network_error");
  }
  const data: unknown = await res.json().catch(() => null);
  if (res.ok || okStatuses.includes(res.status)) return data as T;
  const err = (data as ApiError | null)?.error;
  if (err?.code === WALLET_REQUIRED) window.dispatchEvent(new Event(WALLET_REQUIRED_EVENT));
  throw new ApiClientError(
    err?.message ?? `The server answered with an error (${res.status}).`,
    res.status,
    err?.code ?? "server_error",
    err?.issues,
  );
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

/* ------------------------------------------------------------------ */
/* Wallet sign-in                                                      */
/* ------------------------------------------------------------------ */

export const getNonce = (): Promise<NonceResponse> => request("/auth/nonce");
export const getSession = (): Promise<SessionResponse> => request("/auth/session");
export const verifySignature = (body: VerifyRequest): Promise<SessionResponse> => request("/auth/verify", json("POST", body));
export const logout = (): Promise<SessionResponse> => request("/auth/logout", { method: "POST" });

/* ------------------------------------------------------------------ */
/* Router & payments                                                   */
/* ------------------------------------------------------------------ */

export function simulateRouteApi(req: RouterSimulateRequest, signal?: AbortSignal): Promise<RouteDecision> {
  return request("/router/simulate", { ...json("POST", req), signal });
}

/** Runs the prompt on a real model. A byokKey is sent for this one request and never saved. */
export function executeRouteApi(req: RouterExecuteRequest, signal?: AbortSignal): Promise<RouterExecuteResponse> {
  return request("/router/execute", { ...json("POST", req), signal });
}

/** Every model that fits a job, ranked. Needs no wallet. */
export function recommendModels(req: RecommendRequest, signal?: AbortSignal): Promise<RecommendResponse> {
  return request("/router/recommend", { ...json("POST", req), signal });
}

/** The test quote answers HTTP 402 on purpose: that's the x402 handshake's first step. */
export function fetchTestQuote(asset: PayAsset): Promise<X402TestQuoteResponse> {
  return request(`/x402/test-quote?asset=${asset}`, {}, [402]);
}

/* ------------------------------------------------------------------ */
/* API keys: always the signed-in wallet's own                         */
/* ------------------------------------------------------------------ */

export function listKeys(): Promise<ListKeysResponse> {
  return request("/keys");
}

export function createKey(body: { name: string; spendCapUsd: number } & Partial<KeyStack>): Promise<CreateKeyResponse> {
  return request("/keys", json("POST", body));
}

/** Changes which models a key uses. The key itself stays the same. */
export function updateKeyStack(id: string, stack: Partial<KeyStack>): Promise<ApiKeyRecord> {
  return request(`/keys/${encodeURIComponent(id)}`, json("PATCH", stack));
}

export function revokeKey(id: string): Promise<ApiKeyRecord> {
  return request(`/keys/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Saves a USDC payment for a key, once the server has checked it on Base. Safe to repeat. */
export function recordPayment(body: RecordPaymentRequest): Promise<RecordPaymentResponse> {
  return request("/payments/record", json("POST", body));
}

/* ------------------------------------------------------------------ */
/* Token & bounties                                                    */
/* ------------------------------------------------------------------ */

export function getTokenTier(address: string): Promise<TokenTierResponse> {
  return request(`/token/tier?address=${encodeURIComponent(address)}`);
}

export function listSubmissions(): Promise<ListSubmissionsResponse> {
  return request("/bounties/submissions");
}

export type NewSubmissionBody = Pick<
  ScamTestSubmission,
  "category" | "title" | "payload" | "expectedVerdict" | "expectedBehaviour"
> & { submittedBy: string; chain?: string };

export function createSubmission(body: NewSubmissionBody): Promise<ScamTestSubmission> {
  return request("/bounties/submissions", json("POST", body));
}

export function claimSubmission(id: string, address: string): Promise<ClaimSubmissionResponse> {
  return request(`/bounties/submissions/${encodeURIComponent(id)}/claim`, json("POST", { address }));
}
