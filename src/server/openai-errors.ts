/** Errors and CORS headers in the form OpenAI's SDKs expect, for /api/v1/chat/completions. */
import { NextResponse } from "next/server";

/** Response headers browser apps may read. */
const EXPOSED = [
  "x-triage-requested-model",
  "x-triage-model",
  "x-triage-fallback",
  "x-triage-fallback-reason",
  "x-triage-routed-model",
  "x-triage-tier",
  "x-triage-savings-percent",
  "x-ratelimit-limit",
  "x-ratelimit-remaining",
  "x-ratelimit-limit-requests",
  "x-ratelimit-remaining-requests",
  "x-ratelimit-reset-requests",
  "retry-after",
].join(", ");

/** Any site may call the gateway: it uses API keys, never cookies. */
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": EXPOSED,
  "Cache-Control": "no-store",
};

const TYPES: Record<number, string> = {
  400: "invalid_request_error",
  401: "authentication_error",
  402: "insufficient_quota",
  404: "invalid_request_error",
  429: "rate_limit_error",
};

export function openAiError(status: number, code: string, message: string, param: string | null = null) {
  return NextResponse.json(
    { error: { message, type: TYPES[status] ?? "api_error", param, code } },
    { status, headers: CORS_HEADERS },
  );
}
