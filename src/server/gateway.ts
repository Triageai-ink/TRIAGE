/**
 * The engine behind POST /api/v1/chat/completions: picks the model, runs the
 * conversation on OpenRouter and works out what it cost.
 *
 * Input must ALREADY have passed the secret shield.
 */
import type { ComplexityTierId } from "@/types/triage";
import { ROUTER_MODEL } from "@/lib/integrations";
import { frontierBaseline, newRequestId, simulateRoute } from "@/lib/router-sim";
import { countHostedRequest } from "@/server/daily-cap";
import { MAX_ATTEMPTS, TOTAL_TIMEOUT_MS, routerPicks, tryTargets, type Target } from "@/server/live-router";
import { getCatalogue, MODEL_NAMES } from "@/server/models";
import { callOpenRouterChat, MAX_OUTPUT_TOKENS, ProviderError, type CompletionAnswer } from "@/server/providers";

export const isAutoModel = (model: string) => model === ROUTER_MODEL || model === "auto";

export interface GatewayRoute {
  auto: boolean;
  tier: ComplexityTierId;
  /** Models to try, best first. A model asked for by name is never swapped for another. */
  targets: Target[];
}

/** `prompt` is the latest user message, which is what the classifier reads. */
export function planRoute(model: string, prompt: string, policyId: string): GatewayRoute {
  const decision = simulateRoute(
    { prompt, policyId, payWithTriage: false, simulateFailover: false },
    { requestId: newRequestId(), decidedAt: new Date().toISOString() },
  );
  const auto = isAutoModel(model);
  return {
    auto,
    tier: decision.tier,
    targets: auto ? routerPicks(decision, "openrouter").slice(0, MAX_ATTEMPTS) : [{ id: model, apiName: model }],
  };
}

export interface GatewayResult {
  answer: CompletionAnswer;
  routedModel: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  /** Compared with the leaderboard's most expensive model, 0–100. */
  savingsPct: number;
}

export interface GatewayRun {
  route: GatewayRoute;
  /** OpenAI-format body without `model`. */
  body: Record<string, unknown>;
  maxTokens?: number;
  /** Length of all the text sent; only used if OpenRouter doesn't report token counts. */
  inputChars: number;
  /** The user's own OpenRouter key, or undefined to use the server's. */
  byokKey?: string;
  signal: AbortSignal;
}

/** Throws ProviderError or DailyCapError. */
export async function runGateway(run: GatewayRun): Promise<GatewayResult> {
  const { route, byokKey } = run;
  const key = byokKey ?? process.env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new ProviderError("unavailable");
  if (!byokKey) await countHostedRequest();

  // The server's key pays for a limited answer; users decide for their own key.
  const maxTokens = byokKey ? run.maxTokens : Math.min(run.maxTokens ?? MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS);
  const body = { ...run.body, ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }) };
  // If the caller hangs up, a hosted request still finishes, so that its cost is counted.
  const signal = byokKey ? run.signal : new AbortController().signal;

  const { result: answer, target } = await tryTargets(
    route.targets,
    {
      ownKey: !!byokKey,
      freeFallback: route.auto && !byokKey,
      signal,
      attemptTimeoutMs: route.auto ? undefined : TOTAL_TIMEOUT_MS,
    },
    (t, timeoutMs) => callOpenRouterChat(key, { ...body, model: t.apiName }, signal, timeoutMs),
  );

  const promptTokens = answer.usage?.prompt_tokens ?? Math.ceil(run.inputChars / 4);
  const completionTokens =
    answer.usage?.completion_tokens ?? Math.ceil(JSON.stringify(answer.choices[0].message).length / 4);
  const { costUsd, savingsPct } = await price(target, promptTokens, completionTokens, answer.usage?.cost);
  return { answer, routedModel: answer.model || target.apiName, promptTokens, completionTokens, costUsd, savingsPct };
}

async function price(target: Target, input: number, output: number, charged: number | null | undefined) {
  const { models } = await getCatalogue();
  const listed = (id: string): number | null => {
    const p = models.find((m) => m.id === id || m.id === id.split(":")[0])?.pricing;
    if (p && p.inputPer1M !== null && p.outputPer1M !== null) return (input * p.inputPer1M + output * p.outputPer1M) / 1e6;
    return null;
  };
  const baseline =
    listed(MODEL_NAMES[frontierBaseline.id].openRouter) ?? ((input + output) * frontierBaseline.costPer1MTokens) / 1e6;
  const free = target.apiName.endsWith(":free");
  // With no price to go by, assume the most expensive model, so a spend cap can't be passed unnoticed.
  const costUsd = charged ?? (free ? 0 : (listed(target.apiName) ?? baseline));
  const saved = baseline > 0 ? ((baseline - costUsd) / baseline) * 100 : 0;
  return { costUsd, savingsPct: Math.min(100, Math.max(0, Math.round(saved * 10) / 10)) };
}
