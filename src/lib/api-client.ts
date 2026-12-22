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
import type { TokenTierResponse } from "@/lib/token";
import type { PayAsset } from "@/lib/x402";
import type { ApiError, ApiIssue } from "@/lib/api";

const BASE = "/api/v1";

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
  throw new ApiClientError(
    err?.message ?? `The server answered with an error (${res.status}).`,
    res.status,
    err?.code ?? "server_error",
    err?.issues,
  );
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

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

/** The test quote answers HTTP 402 on purpose: that's the x402 handshake's first step. */
export function fetchTestQuote(asset: PayAsset): Promise<X402TestQuoteResponse> {
  return request(`/x402/test-quote?asset=${asset}`, {}, [402]);
}

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

const OWNER_STORAGE_KEY = "triage:owner-id";
let fallbackOwnerId: string | undefined;

/**
 * SANDBOX stand-in for sign-in: a random owner id kept in this browser, so
 * its keys survive a reload. Replaced by real accounts before launch.
 */
export function sandboxOwnerId(): string {
  try {
    const saved = window.localStorage.getItem(OWNER_STORAGE_KEY);
    if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved;
    const fresh = `owner_${crypto.randomUUID().replace(/-/g, "")}`;
    window.localStorage.setItem(OWNER_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    // Private mode: a per-page-load id still works, it just won't persist.
    return (fallbackOwnerId ??= `owner_${crypto.randomUUID().replace(/-/g, "")}`);
  }
}

const owner = () => ({ "X-Triage-Owner": sandboxOwnerId() });

export function listKeys(): Promise<ListKeysResponse> {
  return request("/keys", { headers: owner() });
}

export function createKey(label: string, monthlySpendCapUsd: number): Promise<CreateKeyResponse> {
  return request("/keys", { ...json("POST", { label, monthlySpendCapUsd }), headers: owner() });
}

export function revokeKey(id: string): Promise<ApiKeyRecord> {
  return request(`/keys/${encodeURIComponent(id)}`, { method: "DELETE", headers: owner() });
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
