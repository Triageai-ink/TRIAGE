/**
 * POST /api/v1/router/simulate
 *
 * Body (RouterSimulateRequest):
 *   { "prompt": "...", "policyId": "balanced-default",
 *     "payWithTriage": false, "simulateFailover": false }
 *
 * Returns the RouteDecision the router would make: tier, chosen model,
 * fallbacks, cost, savings and the reason. SIMULATED: it uses the same
 * sample data and logic as the playground and calls no real model. Prompts
 * that look like they contain a wallet secret are refused, as in /execute.
 * Needs a signed-in wallet (401 wallet_required otherwise).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import type { RouteDecision, RouterSimulateRequest } from "@/types/triage";
import { routingPolicies } from "@/lib/mock-data";
import { newRequestId, simulateRoute } from "@/lib/router-sim";
import { apiError, parseJsonBody } from "@/lib/api";
import { requireWallet } from "@/server/auth";
import { findSecret, SECRET_MESSAGES } from "@/server/secret-shield";

/** Same limit as the playground's prompt box (PROMPT_MAX in PromptComposer). */
const PROMPT_MAX = 2000;

const POLICY_IDS = routingPolicies.map((p) => p.id) as [string, ...string[]];

const simulateSchema = z.object({
  prompt: z
    .string({ error: "Send the prompt as text." })
    .trim()
    .min(1, "The prompt can't be empty.")
    .max(PROMPT_MAX, `Keep the prompt to ${PROMPT_MAX.toLocaleString("en-US")} characters or fewer.`),
  policyId: z.enum(POLICY_IDS, { error: `policyId must be one of: ${POLICY_IDS.join(", ")}.` }),
  payWithTriage: z.boolean({ error: "payWithTriage must be true or false." }).default(false),
  simulateFailover: z.boolean({ error: "simulateFailover must be true or false." }).default(false),
}) satisfies z.ZodType<RouterSimulateRequest, unknown>;

export async function POST(req: Request) {
  const auth = requireWallet(req);
  if ("response" in auth) return auth.response;

  const parsed = await parseJsonBody(req, simulateSchema);
  if ("response" in parsed) return parsed.response;

  const secret = findSecret(parsed.data.prompt);
  if (secret) {
    return apiError(400, "secret_detected", SECRET_MESSAGES[secret], [{ field: "prompt", message: "Looks like a wallet secret." }]);
  }

  const decision: RouteDecision = simulateRoute(parsed.data, {
    requestId: newRequestId(),
    decidedAt: new Date().toISOString(),
  });
  return NextResponse.json(decision, { headers: { "Cache-Control": "no-store" } });
}
