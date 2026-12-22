/**
 * POST /api/v1/router/simulate
 *
 * Body (RouterSimulateRequest):
 *   { "prompt": "...", "policyId": "balanced-default",
 *     "payWithTriage": false, "simulateFailover": false }
 *
 * Returns the RouteDecision the router would make: tier, chosen model,
 * fallbacks, cost, savings and the reason. SIMULATED: it uses the same
 * sample data and logic as the playground and calls no real model.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import type { RouteDecision, RouterSimulateRequest } from "@/types/triage";
import { routingPolicies } from "@/lib/mock-data";
import { newRequestId, simulateRoute } from "@/lib/router-sim";
import { parseJsonBody } from "@/lib/api";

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
  const parsed = await parseJsonBody(req, simulateSchema);
  if ("response" in parsed) return parsed.response;

  const decision: RouteDecision = simulateRoute(parsed.data, {
    requestId: newRequestId(),
    decidedAt: new Date().toISOString(),
  });
  return NextResponse.json(decision, { headers: { "Cache-Control": "no-store" } });
}
