/**
 * The engine behind POST /api/v1/chat/completions: picks the model, runs the
 * conversation on OpenRouter and works out what it cost.
 *
 * Input must ALREADY have passed the secret shield.
 */
import type { ComplexityTierId } from "@/types/triage";
import { ROUTER_MODEL } from "@/lib/integrations";
import type { KeyStack } from "@/lib/smart-router";
import { frontierBaseline, newRequestId, simulateRoute } from "@/lib/router-sim";
import { countHostedRequest } from "@/server/daily-cap";
import { ATTEMPT_TIMEOUT_MS, MAX_ATTEMPTS, TOTAL_TIMEOUT_MS, routerPicks, tryTargets, type Target } from "@/server/live-router";
import { FREE_ROUTER, getCatalogue, getFreeModels, isFreeModel, MODEL_NAMES, type Catalogue } from "@/server/models";
import { autoPicks, canServe, orderStack, type RequestNeeds } from "@/server/ranker";
import { callOpenRouterChat, MAX_OUTPUT_TOKENS, ProviderError, type CompletionAnswer } from "@/server/providers";

export const isAutoModel = (model: string) => model === ROUTER_MODEL || model === "auto";

export interface GatewayRoute {
  /** True when Triage chose the model from the whole catalogue. */
  auto: boolean;
  /** True when it may only use the models saved with the key. */
  stack: boolean;
  tier: ComplexityTierId;
  /** True when only free models run, and any of them may stand in for another. */
  cascade: boolean;
  /** True when the caller turned fallback off: there is one target, and its error is the answer. */
  strict: boolean;
  /** Models to try, best first. Outside a cascade, a model asked for by name is never swapped for another. */
  targets: Target[];
}

/** Pictures, songs and clips take longer than text. Leaves time for one backup. */
const MEDIA_TIMEOUT_MS = 75_000;

/** Free models are often busy, so a cascade tries many and gives up on each one quickly. */
export const FREE_FALLBACKS = 6;
export const FREE_ATTEMPT_TIMEOUT_MS = 8_000;
/** For the whole cascade, to stay well inside serverless time limits. */
export const FREE_TOTAL_TIMEOUT_MS = 25_000;

const asTarget = (id: string): Target => ({ id, apiName: id });
const isFreeId = (id: string) => id.endsWith(":free") || id === FREE_ROUTER;

/** `first`, then other free models that can take the request, then the free router: one try and up to FREE_FALLBACKS more. */
async function freeCascade(catalogue: Catalogue, first: string[], needs: RequestNeeds): Promise<Target[]> {
  const others = (await getFreeModels()).filter((model) => {
    // A "~" id is another name for a model that's listed anyway.
    if (model.id.startsWith("~")) return false;
    const traits = catalogue.traits.get(model.id);
    return !traits || (traits.chat && traits.output.includes("text") && canServe({ model, traits }, needs));
  });
  const ids = [...new Set([...first, ...others.map((m) => m.id)])];
  const named = ids.includes(FREE_ROUTER) ? ids.slice(0, FREE_FALLBACKS + 1) : [...ids.slice(0, FREE_FALLBACKS), FREE_ROUTER];
  return named.map(asTarget);
}

/**
 * `needs.prompt` is the latest user message, which is what the classifier reads.
 * A model asked for by name always wins. Otherwise the key's own stack decides:
 * its chosen models, or the best ones for its job and filters. Keys saved
 * without either use the prompt-by-prompt router and `policyId`.
 *
 * With `freeOnly`, or when a ":free" model is asked for, the request cascades
 * over free models, starting with the one asked for. `freeOnly` refuses a paid
 * model asked for by name: there are no targets then.
 *
 * With `strict`, only the first choice is kept.
 */
export async function planRoute(
  model: string,
  needs: Omit<RequestNeeds, "tier">,
  policyId: string,
  saved: KeyStack,
  freeOnly = false,
  strict = false,
): Promise<GatewayRoute> {
  const route = await planTargets(model, needs, policyId, saved, freeOnly);
  if (!strict) return { ...route, strict };
  return { ...route, strict, auto: route.auto && isAutoModel(model), targets: route.targets.slice(0, 1) };
}

async function planTargets(
  model: string,
  needs: Omit<RequestNeeds, "tier">,
  policyId: string,
  saved: KeyStack,
  freeOnly: boolean,
): Promise<Omit<GatewayRoute, "strict">> {
  const key: KeyStack = freeOnly ? { ...saved, filters: [...saved.filters, "free"] } : saved;
  const decision = simulateRoute(
    { prompt: needs.prompt, policyId, payWithTriage: false, simulateFailover: false },
    { requestId: newRequestId(), decidedAt: new Date().toISOString() },
  );
  const { tier } = decision;
  const catalogue = await getCatalogue();
  const all = { ...needs, tier };
  const isFree = (id: string) => id === FREE_ROUTER || isFreeModel(catalogue, id);
  const cascade = async (first: string[]): Promise<Omit<GatewayRoute, "strict">> => ({
    auto: true,
    stack: false,
    cascade: true,
    tier,
    targets: await freeCascade(catalogue, first, all),
  });

  if (!isAutoModel(model)) {
    // A ":free" model that isn't listed is still tried first: it costs nothing, and its error is the reason given for the fallback.
    const unlisted = !catalogue.models.some((m) => m.id === model);
    if (isFree(model) ? freeOnly || isFreeId(model) : unlisted && isFreeId(model)) return cascade([model]);
    return { auto: false, stack: false, cascade: false, tier, targets: freeOnly ? [] : [asTarget(model)] };
  }

  if (key.routingMode === "preselected" && key.selectedModels.length) {
    const ids = orderStack(catalogue, key.selectedModels, key, all);
    return freeOnly ? cascade(ids.filter(isFree)) : { auto: false, stack: true, cascade: false, tier, targets: ids.map(asTarget) };
  }
  const picks = key.job || key.filters.length ? autoPicks(catalogue, key, all) : [];
  if (freeOnly) return cascade(picks.filter((id) => id !== FREE_ROUTER && isFree(id)));
  const targets = picks.length ? picks.map(asTarget) : routerPicks(decision, "openrouter");
  return { auto: true, stack: false, cascade: false, tier, targets: targets.slice(0, MAX_ATTEMPTS) };
}

export interface GatewayResult {
  answer: CompletionAnswer;
  routedModel: string;
  /** Why the first choice failed, if a backup answered. */
  fallbackReason: string | null;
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

/** A 200 that failed part-way or holds nothing. One cut off by the caller's own token limit counts as an answer. */
function isUnusable({ choices: [{ message, finish_reason }] }: CompletionAnswer): boolean {
  if (finish_reason === "error") return true;
  if (finish_reason === "length" || message.content?.trim() || message.tool_calls?.length) return false;
  return !message.refusal && !message.images && !message.audio;
}

/** Why a model was passed over, for the X-Triage-Fallback-Reason header. */
function reasonFor({ kind, status }: ProviderError): string {
  switch (kind) {
    case "rate_limited":
      return "upstream_429_rate_limited";
    case "timeout":
      return "upstream_timeout";
    case "no_credit":
      return "upstream_402_no_credit";
    case "bad_key":
      return "upstream_401_bad_key";
    case "no_answer":
      return "upstream_no_answer";
    case "unavailable":
      if (!status) return "upstream_unreachable";
      if (status >= 500) return "upstream_5xx";
      return status === 404 ? "upstream_404_model_not_found" : `upstream_${status}`;
  }
}

/** Throws ProviderError or DailyCapError. */
export async function runGateway(run: GatewayRun): Promise<GatewayResult> {
  const { route, byokKey } = run;
  const key = byokKey ?? process.env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new ProviderError("unavailable");
  if (!byokKey) await countHostedRequest();

  // The server's key pays for a limited answer; users decide for their own key.
  const maxTokens = byokKey ? run.maxTokens : Math.min(run.maxTokens ?? MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS);
  const { traits } = await getCatalogue();
  const traitsOf = (t: Target) => traits.get(t.apiName) ?? traits.get(t.apiName.split(":")[0]);
  const makes = (t: Target) => traitsOf(t)?.output.filter((o) => o !== "text") ?? [];

  /** The request as this model needs it: an image or audio model must be asked for its kind of answer. */
  const bodyFor = (t: Target) => {
    const { modalities, audio, image_config, ...body } = run.body;
    // A song has one price, and a cap on tokens would only cut it short.
    const cap = traitsOf(t)?.perRequest ? run.maxTokens : maxTokens;
    const out = { ...body, model: t.apiName, ...(cap === undefined ? {} : { max_tokens: cap }) };
    const media = makes(t);
    // A text model takes over: settings for pictures and sound would make it refuse.
    if (traitsOf(t) && !media.length) return out;
    // "video" isn't an option here; those models return clips without being asked.
    const kinds = media.filter((m) => m === "image" || m === "audio");
    return {
      ...out,
      ...(modalities ? { modalities } : kinds.length ? { modalities: ["text", ...kinds] } : {}),
      ...(audio ? { audio } : media.includes("audio") && t.apiName.startsWith("openai/") ? { audio: { voice: "alloy", format: "pcm16" } } : {}),
      ...(image_config ? { image_config } : {}),
    };
  };
  // If the caller hangs up, a hosted request still finishes, so that its cost is counted.
  const signal = byokKey ? run.signal : new AbortController().signal;

  const { result: answer, target, failure } = await tryTargets(
    route.targets,
    {
      ownKey: !!byokKey,
      freeFallback: route.auto && !route.cascade && !route.strict && !byokKey,
      signal,
      skipUnaffordable: route.stack || route.cascade,
      totalTimeoutMs: route.cascade && !route.strict ? FREE_TOTAL_TIMEOUT_MS : TOTAL_TIMEOUT_MS,
      attemptTimeoutMs: (t) => (route.strict ? TOTAL_TIMEOUT_MS : route.cascade ? FREE_ATTEMPT_TIMEOUT_MS : route.targets.length === 1 && !route.auto ? TOTAL_TIMEOUT_MS : makes(t).length ? MEDIA_TIMEOUT_MS : ATTEMPT_TIMEOUT_MS),
    },
    async (t, timeoutMs) => {
      const answer = await callOpenRouterChat(key, bodyFor(t), signal, timeoutMs);
      if (route.cascade && isUnusable(answer)) throw new ProviderError("no_answer", 200);
      return answer;
    },
  );

  const promptTokens = answer.usage?.prompt_tokens ?? Math.ceil(run.inputChars / 4);
  const completionTokens =
    answer.usage?.completion_tokens ?? Math.ceil(JSON.stringify(answer.choices[0].message).length / 4);
  const { costUsd, savingsPct } = await price(target, promptTokens, completionTokens, answer.usage?.cost);
  return { answer, routedModel: answer.model || target.apiName, fallbackReason: failure ? reasonFor(failure) : null, promptTokens, completionTokens, costUsd, savingsPct };
}

async function price(target: Target, input: number, output: number, charged: number | null | undefined) {
  const { models, traits } = await getCatalogue();
  const listed = (id: string): number | null => {
    const m = models.find((m) => m.id === id) ?? models.find((m) => m.id === id.split(":")[0]);
    if (!m || m.pricing.inputPer1M === null || m.pricing.outputPer1M === null) return null;
    return (input * m.pricing.inputPer1M + output * m.pricing.outputPer1M) / 1e6 + (traits.get(m.id)?.perRequest ?? 0);
  };
  const baseline =
    listed(MODEL_NAMES[frontierBaseline.id].openRouter) ?? ((input + output) * frontierBaseline.costPer1MTokens) / 1e6;
  const free = isFreeId(target.apiName);
  // With no price to go by, assume the most expensive model, so a spend cap can't be passed unnoticed.
  const costUsd = charged ?? (free ? 0 : (listed(target.apiName) ?? baseline));
  const saved = baseline > 0 ? ((baseline - costUsd) / baseline) * 100 : 0;
  return { costUsd, savingsPct: Math.min(100, Math.max(0, Math.round(saved * 10) / 10)) };
}
