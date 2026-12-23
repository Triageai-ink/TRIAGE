/**
 * POST /api/v1/router/execute
 *
 * Body (RouterExecuteRequest):
 *   { "prompt": "...", "mode": "auto" | "manual", "model"?: "openai/gpt-5",
 *     "byokKey"?: "...", "byokProvider"?: "openrouter" | "openai" |
 *     "anthropic" | "google" | "xai", "policyId"?: "balanced-default" }
 *
 * Returns { reply, modelUsed, fallbackUsed, note?, routeDecision, live }. Runs on the user's own
 * key if one is sent, otherwise on OPENROUTER_API_KEY; with neither, it
 * returns a sandbox reply with live: false. Requests on OPENROUTER_API_KEY
 * count towards the site-wide DAILY_LIVE_REQUEST_CAP; own-key requests don't.
 * If OPENROUTER_API_KEY is out of credit, a free model answers and `note` says
 * so. That never happens on a user's own key: they get the error instead.
 *
 * Needs a signed-in wallet (401 wallet_required otherwise). Apps and bots use
 * /api/v1/chat/completions with an API key instead.
 *
 * The secret shield runs before anything else sees the prompt. The user's key
 * and prompt are never stored or logged.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import type { ByokProvider, RouterExecuteRequest } from "@/types/triage";
import { apiError, parseJsonBody } from "@/lib/api";
import { routingPolicies } from "@/lib/mock-data";
import { requireWallet } from "@/server/auth";
import { DailyCapError } from "@/server/daily-cap";
import { executeRoute, ModelChoiceError } from "@/server/live-router";
import { PROVIDER_LABELS, ProviderError, type FailureKind } from "@/server/providers";
import { findSecret, SECRET_MESSAGES } from "@/server/secret-shield";

/** Seconds. Room for a first choice and two backups to each time out. */
export const maxDuration = 120;

/** Same limit as /router/simulate and the playground's prompt box. */
const PROMPT_MAX = 2000;
const POLICY_IDS = routingPolicies.map((p) => p.id) as [string, ...string[]];
const PROVIDERS = Object.keys(PROVIDER_LABELS) as [ByokProvider, ...ByokProvider[]];

/** How the supported providers' API keys start. No wallet secret does. */
const API_KEY_PREFIX = /^(sk-|xai-|AIza)/;

// Messages never repeat a value back, so a pasted key can't end up in a response.
const executeSchema = z
  .object({
    prompt: z
      .string({ error: "Send the prompt as text." })
      .trim()
      .min(1, "The prompt can't be empty.")
      .max(PROMPT_MAX, `Keep the prompt to ${PROMPT_MAX.toLocaleString("en-US")} characters or fewer.`),
    mode: z.enum(["auto", "manual"], { error: 'mode must be "auto" or "manual".' }),
    model: z
      .string({ error: "Send the model id as text." })
      .trim()
      .regex(/^~?[\w.-]+(\/[\w.-]+)?(:[\w.-]+)?$/, "That isn't a valid model id.")
      .max(120, "That isn't a valid model id.")
      .optional(),
    byokKey: z
      .string({ error: "Send your API key as text." })
      .trim()
      .regex(/^[\x21-\x7e]{8,512}$/, "That doesn't look like an API key.")
      .optional(),
    byokProvider: z.enum(PROVIDERS, { error: `byokProvider must be one of: ${PROVIDERS.join(", ")}.` }).optional(),
    policyId: z.enum(POLICY_IDS, { error: `policyId must be one of: ${POLICY_IDS.join(", ")}.` }).optional(),
  })
  .refine((b) => b.mode !== "manual" || b.model, { path: ["model"], message: "Manual mode needs a model." })
  // Guessing could send the key to the wrong company, so only the obvious case is assumed.
  .refine((b) => !b.byokKey || b.byokProvider || b.byokKey.startsWith("sk-or-"), {
    path: ["byokProvider"],
    message: "Say which provider your key is for.",
  }) satisfies z.ZodType<RouterExecuteRequest, unknown>;

const FAILURES: Record<FailureKind, { status: number; message: string }> = {
  bad_key: { status: 502, message: "The AI provider rejected the server's key. Live prompts are unavailable for now." },
  no_credit: { status: 502, message: "Live prompts are unavailable for now." },
  rate_limited: { status: 429, message: "The AI provider is busy or its rate limit was reached. Try again in a minute." },
  timeout: { status: 504, message: "The model took too long to answer. Try again, or use a shorter prompt." },
  unavailable: { status: 502, message: "The model couldn't be reached. Try again in a minute." },
  no_answer: { status: 502, message: "The model returned an empty answer. Try again, or rephrase the prompt." },
};

function providerFailure(kind: FailureKind, byokProvider?: ByokProvider) {
  if (byokProvider && kind === "bad_key") {
    return apiError(401, "byok_rejected", `${PROVIDER_LABELS[byokProvider]} didn't accept your API key. Check the key and the provider.`);
  }
  if (byokProvider && kind === "no_credit") {
    return apiError(400, "byok_no_credit", `Your ${PROVIDER_LABELS[byokProvider]} account is out of credit.`);
  }
  return apiError(FAILURES[kind].status, `provider_${kind}`, FAILURES[kind].message);
}

function capFailure({ kind, retryAfterSeconds }: DailyCapError) {
  const res =
    kind === "reached"
      ? apiError(429, "daily_cap_reached", "Today's free live prompts are used up. Add your own API key to keep going, or come back after midnight UTC.")
      : apiError(503, "live_unavailable", "Live prompts are unavailable for now. Try again in a minute, or add your own API key.");
  res.headers.set("Retry-After", String(retryAfterSeconds));
  return res;
}

export async function POST(req: Request) {
  const auth = requireWallet(req);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(req, executeSchema);
  if ("response" in parsed) return parsed.response;
  const { byokKey, byokProvider, ...body } = parsed.data;

  // The other text fields leave the server too, so a secret pasted there is also refused.
  // Recognisable API keys are exempt: OpenRouter's contain 64 hex characters, like a private key.
  const oddKey = byokKey && !API_KEY_PREFIX.test(byokKey) ? byokKey : undefined;
  for (const [field, text] of Object.entries({ prompt: body.prompt, model: body.model, byokKey: oddKey })) {
    const secret = text && findSecret(text);
    if (secret) {
      return apiError(400, "secret_detected", SECRET_MESSAGES[secret], [{ field, message: "Looks like a wallet secret." }]);
    }
  }

  const byok = byokKey ? { key: byokKey, provider: byokProvider ?? ("openrouter" as const) } : undefined;
  try {
    const result = await executeRoute({ ...body, byok, signal: req.signal });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof ModelChoiceError) {
      return apiError(400, "invalid_model", err.message, [{ field: "model", message: err.message }]);
    }
    if (err instanceof DailyCapError) return capFailure(err);
    if (err instanceof ProviderError) return providerFailure(err.kind, byok?.provider);
    throw err;
  }
}
