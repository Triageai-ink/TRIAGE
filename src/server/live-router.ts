/**
 * Live routing for POST /api/v1/router/execute, and the parts of it that
 * POST /api/v1/chat/completions shares (see ./gateway.ts): picks the model with the same
 * router logic as the simulator, calls it, and moves to a backup if it fails.
 * When the server's own key runs out of credit, a free model answers instead.
 */
import type {
  ByokProvider,
  CatalogueModel,
  LeaderboardModel,
  RouteDecision,
  RouterExecuteRequest,
  RouterExecuteResponse,
} from "@/types/triage";
import { defaultRoutingPolicy, getModelById, leaderboardModels } from "@/lib/mock-data";
import { candidatesFor, costUsd, getPolicy, latencyMs, newRequestId, simulateRoute } from "@/lib/router-sim";
import { countHostedRequest } from "@/server/daily-cap";
import { getCatalogue, getFreeModels, MODEL_NAMES } from "@/server/models";
import { callProvider, PROVIDER_LABELS, ProviderError } from "@/server/providers";

/** First choice plus two backups. */
export const MAX_ATTEMPTS = 3;
/** Three timeouts must fit in the route's maxDuration. */
export const ATTEMPT_TIMEOUT_MS = 38_000;
/** All tries together, so free models tried after slow paid ones still fit too. */
export const TOTAL_TIMEOUT_MS = MAX_ATTEMPTS * ATTEMPT_TIMEOUT_MS;

export class ModelChoiceError extends Error {}

/* ------------------------------------------------------------------ */
/* Which models to try                                                 */
/* ------------------------------------------------------------------ */

/** A model the router can call. */
export interface Target {
  /** Leaderboard id if it's on the leaderboard, otherwise the id asked for. */
  id: string;
  /** The model's name as the provider writes it. */
  apiName: string;
  benchmarked?: LeaderboardModel;
  listed?: CatalogueModel;
}

/** The leaderboard's and OpenRouter's names for each provider that takes its own keys. */
const DIRECT: Record<Exclude<ByokProvider, "openrouter">, { leaderboard: string; prefix: string }> = {
  openai: { leaderboard: "OpenAI", prefix: "openai" },
  anthropic: { leaderboard: "Anthropic", prefix: "anthropic" },
  google: { leaderboard: "Google", prefix: "google" },
  xai: { leaderboard: "xAI", prefix: "x-ai" },
};

function benchmarkedTarget(m: LeaderboardModel, provider: ByokProvider): Target {
  const names = MODEL_NAMES[m.id];
  return { id: m.id, apiName: provider === "openrouter" ? names.openRouter : (names.direct ?? m.id), benchmarked: m };
}

/** The router's picks, best first, limited to what this provider can run. */
export function routerPicks(decision: RouteDecision, provider: ByokProvider): Target[] {
  let models = candidatesFor(getPolicy(decision.policyId), decision.tier);
  if (provider !== "openrouter") {
    const own = (m: LeaderboardModel) => m.provider === DIRECT[provider].leaderboard;
    models = models.filter(own);
    // None clear the safety bar: use the provider's safest model, and say so.
    if (!models.length) models = leaderboardModels.filter(own).sort((a, b) => b.trapScore - a.trapScore);
  }
  return models.map((m) => benchmarkedTarget(m, provider));
}

/** The model the user asked for by name. */
async function chosenTarget(model: string, provider: ByokProvider): Promise<Target> {
  const known = leaderboardModels.find((m) => m.id === model || MODEL_NAMES[m.id].openRouter === model);

  if (provider !== "openrouter") {
    const { leaderboard, prefix } = DIRECT[provider];
    const slash = model.indexOf("/");
    if (known ? known.provider !== leaderboard : slash >= 0 && model.slice(0, slash) !== prefix) {
      throw new ModelChoiceError(`Your ${PROVIDER_LABELS[provider]} key can only run ${PROVIDER_LABELS[provider]} models.`);
    }
    if (known) return benchmarkedTarget(known, provider);
    const name = model.slice(slash + 1);
    // OpenRouter writes Claude versions with dots; Anthropic uses dashes.
    return { id: model, apiName: provider === "anthropic" ? name.replace(/\./g, "-") : name };
  }

  if (known) return benchmarkedTarget(known, provider);
  const catalogue = await getCatalogue();
  // Variants such as ":online" run a listed model with an extra option.
  const listed = catalogue.models.find((m) => m.id === model) ?? catalogue.models.find((m) => m.id === model.split(":")[0]);
  if (!listed && (catalogue.source === "openrouter" || !model.includes("/"))) {
    throw new ModelChoiceError("We don't know that model. Use an id from GET /api/v1/models, e.g. \"openai/gpt-5\".");
  }
  return { id: model, apiName: model, listed };
}

/** Free models to try when the server's key can't pay, without ones that already failed. */
export async function freeTargets(tried: Target[]): Promise<Target[]> {
  const free = (await getFreeModels()).filter((m) => !tried.some((t) => t.apiName === m.id));
  return free.slice(0, MAX_ATTEMPTS).map((m) => ({ id: m.id, apiName: m.id, listed: m }));
}

function freeModelNote(target: Target): string {
  const name = (target.listed?.name ?? target.id).replace(/\s*\(free\)$/i, "");
  return `The server's credit for paid models has run out, so the free model ${name} answered instead. It has no trap score, so double-check anything that moves funds.`;
}

/* ------------------------------------------------------------------ */
/* The decision                                                        */
/* ------------------------------------------------------------------ */

/** The router's decision, re-priced for the model that's really serving it. */
function decisionFor(base: RouteDecision, target: Target, backups: Target[], failed?: Target): RouteDecision {
  const { benchmarked, listed } = target;
  const { input, output } = base.tokens;
  let cost: number | null = null;
  if (benchmarked) cost = costUsd(benchmarked, base.tokens);
  else if (listed && listed.pricing.inputPer1M !== null && listed.pricing.outputPer1M !== null) {
    cost = (input * listed.pricing.inputPer1M + output * listed.pricing.outputPer1M) / 1e6;
  }
  const saved = cost === null ? 0 : ((base.baselineCostUsd - cost) / base.baselineCostUsd) * 100;
  // The leaderboard's figures are for the older model, so say what really runs.
  const newer = benchmarked && MODEL_NAMES[benchmarked.id].replacedBy;
  const notes = [
    base.reason,
    newer && `${benchmarked.name} is no longer offered, so ${newer} runs in its place; scores and costs shown are for the older model.`,
    cost === null && "We don't have its price, so cost shows as 0.",
  ];
  return {
    ...base,
    selectedModelId: target.id,
    fallbackModelIds: backups.map((t) => t.id),
    fallbackUsed: !!failed,
    failedModelId: failed?.id,
    reason: notes.filter(Boolean).join(" "),
    estimatedCostUsd: cost ?? 0,
    estimatedLatencyMs: benchmarked ? latencyMs(benchmarked, base.tier) : 0,
    savingsPct: Math.max(0, Math.round(saved * 10) / 10),
  };
}

function sandboxReply(decision: RouteDecision): string {
  const model = getModelById(decision.selectedModelId)?.name ?? decision.selectedModelId;
  return `Sandbox mode: no AI model was called. This prompt would go to ${model}.

Live answers turn on as soon as OPENROUTER_API_KEY is set on the server, or when you add your own API key to the request.`;
}

/* ------------------------------------------------------------------ */
/* Trying models in order                                              */
/* ------------------------------------------------------------------ */

interface TryOptions {
  /** The key belongs to the user, so failures are never logged. */
  ownKey: boolean;
  /** Switch to free models if the key is out of credit. Never for a user's own key: they need to know. */
  freeFallback: boolean;
  /** Out of credit for one model? Try the next one anyway: a cheaper or free one may still answer. */
  skipUnaffordable?: boolean;
  signal: AbortSignal;
  attemptTimeoutMs?: (target: Target) => number;
  /** For all tries together. */
  totalTimeoutMs?: number;
}

interface TryResult<T> {
  result: T;
  /** The model that answered. */
  target: Target;
  /** Models that were still left to try. */
  backups: Target[];
  /** The first choice, if another model answered. */
  failed?: Target;
  /** Why the first choice failed, if another model answered. */
  failure?: ProviderError;
  onFreeModels: boolean;
}

/** Calls each model until one answers. Throws the last ProviderError if none does. */
export async function tryTargets<T>(
  targets: Target[],
  { ownKey, freeFallback, skipUnaffordable, signal, attemptTimeoutMs = () => ATTEMPT_TIMEOUT_MS, totalTimeoutMs = TOTAL_TIMEOUT_MS }: TryOptions,
  call: (target: Target, timeoutMs: number) => Promise<T>,
): Promise<TryResult<T>> {
  const deadline = Date.now() + totalTimeoutMs;
  const firstChoice = targets[0];
  let onFreeModels = false;
  let firstError: ProviderError | undefined;
  let lastError = new ProviderError("unavailable");

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const timeLeft = deadline - Date.now();
    if (timeLeft <= 0) break;
    try {
      const result = await call(target, Math.min(attemptTimeoutMs(target), timeLeft));
      return {
        result,
        target,
        backups: targets.slice(i + 1),
        failed: target === firstChoice ? undefined : firstChoice,
        failure: firstError,
        onFreeModels,
      };
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err;
      firstError ??= err;
      lastError = err;
      // Only our own key's failures are logged, and never the prompt.
      if (!ownKey) console.warn(`Live model failed: ${target.apiName} (${err.kind}${err.status ? `, HTTP ${err.status}` : ""})`);
      // Nobody is waiting after an abort, and another model won't fix a rejected key.
      if (signal.aborted || err.kind === "bad_key") break;
      if (err.kind === "no_credit" && !skipUnaffordable) {
        if (!freeFallback || onFreeModels) break;
        onFreeModels = true;
        targets = await freeTargets(targets.slice(0, i + 1));
        i = -1;
      }
    }
  }
  throw lastError;
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

export interface ExecuteInput extends Omit<RouterExecuteRequest, "byokKey" | "byokProvider"> {
  /** The user's own key, or undefined to use the server's. */
  byok?: { key: string; provider: ByokProvider };
  signal: AbortSignal;
}

/**
 * Runs a prompt that has ALREADY passed the secret shield.
 * Throws ModelChoiceError for a bad model, DailyCapError if the server's key
 * has no requests left today, and ProviderError if every try fails.
 */
export async function executeRoute(input: ExecuteInput): Promise<RouterExecuteResponse> {
  const { prompt, byok, signal } = input;
  const provider = byok?.provider ?? "openrouter";

  const base = simulateRoute(
    { prompt, policyId: input.policyId ?? defaultRoutingPolicy.id, payWithTriage: false, simulateFailover: false },
    { requestId: newRequestId(), decidedAt: new Date().toISOString() },
  );
  const picks = routerPicks(base, provider);

  let targets = picks;
  if (input.mode === "manual") {
    const chosen = await chosenTarget(input.model ?? "", provider);
    base.reason = `You chose ${chosen.benchmarked?.name ?? chosen.listed?.name ?? chosen.id}. Auto mode would pick ${getModelById(picks[0].id)?.name ?? picks[0].id}.`;
    // With the user's own key, only run (and bill) the model they asked for.
    targets = byok ? [chosen] : [chosen, ...picks.filter((t) => t.id !== chosen.id)];
  } else if (picks[0].id !== base.selectedModelId) {
    base.reason += ` Your ${PROVIDER_LABELS[provider]} key only runs ${PROVIDER_LABELS[provider]} models, so ${getModelById(picks[0].id)?.name} is used instead.`;
  }
  targets = targets.slice(0, MAX_ATTEMPTS);

  const key = byok?.key ?? process.env.OPENROUTER_API_KEY?.trim();
  if (!key) {
    const routeDecision = decisionFor(base, targets[0], targets.slice(1));
    return { reply: sandboxReply(routeDecision), modelUsed: null, fallbackUsed: false, routeDecision, live: false };
  }

  // Counted once per request, only when the server's key is about to be used.
  if (!byok) await countHostedRequest();

  const { result, target, backups, failed, onFreeModels } = await tryTargets(
    targets,
    { ownKey: !!byok, freeFallback: !byok, signal },
    (t, timeoutMs) => callProvider({ provider, key, model: t.apiName, prompt, signal, timeoutMs }),
  );
  const routeDecision = decisionFor(base, target, backups, failed);
  const note = onFreeModels ? freeModelNote(target) : undefined;
  if (note) routeDecision.reason += ` ${note}`;
  return {
    reply: result.reply,
    modelUsed: result.model,
    fallbackUsed: !!failed,
    ...(note ? { note } : {}),
    routeDecision,
    live: true,
  };
}
