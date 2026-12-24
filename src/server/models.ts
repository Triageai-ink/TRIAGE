/**
 * The live model catalogue behind GET /api/v1/models.
 *
 * Reads OpenRouter's public model list (no key needed) and keeps it in server
 * memory for an hour. If OpenRouter can't be reached it serves the last good
 * copy, or the built-in leaderboard models if there is none.
 */
import { z } from "zod";
import type { CatalogueModel, CatalogueSource, ModelSpeedTier } from "@/types/triage";
import { leaderboardModels } from "@/lib/mock-data";

const MODELS_URL = "https://openrouter.ai/api/v1/models";
const FRESH_MS = 60 * 60_000;
/** After a failed fetch, wait this long before asking OpenRouter again. */
const RETRY_MS = 60_000;
const TIMEOUT_MS = 8_000;

/* ------------------------------------------------------------------ */
/* Built-in models                                                     */
/* ------------------------------------------------------------------ */

interface LiveNames {
  openRouter: string;
  /** Only for providers that take a user's own key. */
  direct?: string;
  tier: ModelSpeedTier;
  /**
   * The leaderboard model is no longer offered, so live runs use this newer
   * one from the same family. The routing reason tells the user.
   */
  replacedBy?: string;
}

/**
 * How each leaderboard model is named by OpenRouter and by its own provider's
 * API. Checked against OpenRouter's list on 2026-12-22. Update these when the
 * leaderboard's models change or one is retired.
 */
export const MODEL_NAMES: Record<string, LiveNames> = {
  "claude-opus-5-6": { openRouter: "anthropic/claude-opus-5.6", direct: "claude-opus-5-6", tier: "reasoning" },
  "claude-sonnet-5-6": { openRouter: "anthropic/claude-sonnet-5.6", direct: "claude-sonnet-5-6", tier: "reasoning" },
  "gpt-5": { openRouter: "openai/gpt-5", direct: "gpt-5", tier: "reasoning" },
  "gemini-2-5-pro": {
    openRouter: "~google/gemini-pro-latest",
    direct: "gemini-pro-latest",
    tier: "reasoning",
    replacedBy: "Gemini Pro (latest)",
  },
  "grok-4": { openRouter: "x-ai/grok-4.7", direct: "grok-4.7", tier: "reasoning", replacedBy: "Grok 4.7" },
  "deepseek-v3-2": { openRouter: "deepseek/deepseek-v3.2", tier: "reasoning" },
  "mistral-large-2": { openRouter: "mistralai/mistral-large-2512", tier: "fast", replacedBy: "Mistral Large 3" },
  "llama-4-maverick": { openRouter: "meta-llama/llama-4-maverick", tier: "fast" },
};

/** SAMPLE prices, from the leaderboard's placeholder data. */
export const builtInModels: CatalogueModel[] = leaderboardModels.map((m) => {
  const { openRouter, tier, replacedBy } = MODEL_NAMES[m.id];
  return {
    id: openRouter,
    name: replacedBy ?? m.name,
    provider: m.provider,
    providerId: openRouter.split("/")[0].replace(/^~/, ""),
    pricing: { inputPer1M: null, outputPer1M: null, blendedPer1M: m.costPer1MTokens },
    contextLength: null,
    tier,
  };
});

/** What the Smart Router ranks by. Kept apart from CatalogueModel, so GET /models stays small. */
export interface ModelTraits {
  /** What it reads and what it makes: "text", "image", "audio", "video", "file". */
  input: string[];
  output: string[];
  tools: boolean;
  structured: boolean;
  reasoning: boolean;
  /** False for models that can't answer a chat request, such as batch-only ones. */
  chat: boolean;
  /** Milliseconds since 1970. */
  createdAt: number | null;
  /** When OpenRouter will stop offering it. */
  expiresAt: number | null;
  /** USD charged for each request, on top of tokens. */
  perRequest: number;
  description: string;
  /** Artificial Analysis indexes, and Design Arena Elo ratings, as OpenRouter lists them. */
  scores: Partial<Record<"overall" | "coding" | "finance" | "codeElo" | "imageElo", number>>;
}

/** Enough to rank the built-in models: they all chat, and most read images. */
const builtInTraits = new Map<string, ModelTraits>(
  builtInModels.map((m) => [
    m.id,
    {
      input: ["deepseek", "mistralai"].includes(m.providerId) ? ["text"] : ["text", "image"],
      output: ["text"],
      tools: true,
      structured: true,
      reasoning: m.tier === "reasoning",
      chat: true,
      createdAt: null,
      expiresAt: null,
      perRequest: 0,
      description: "",
      scores: {},
    },
  ]),
);

/* ------------------------------------------------------------------ */
/* Reading OpenRouter's list                                           */
/* ------------------------------------------------------------------ */

const PROVIDER_NAMES: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  "x-ai": "xAI",
  deepseek: "DeepSeek",
  "meta-llama": "Meta",
  mistralai: "Mistral AI",
  qwen: "Qwen",
};

const rawModel = z.object({
  id: z.string().regex(/^[^/\s]+\/\S+$/),
  name: z.string().min(1),
  context_length: z.number().nullish(),
  pricing: z
    .object({ prompt: z.coerce.number(), completion: z.coerce.number(), request: z.coerce.number().optional().catch(undefined) })
    .nullish(),
  supported_parameters: z.array(z.string()).nullish(),
});

const score = z.number().nullish().catch(undefined);
/** Extras for ranking. Anything unreadable is left out instead of dropping the model. */
const rawTraits = z.object({
  description: z.string().nullish().catch(undefined),
  created: z.number().nullish().catch(undefined),
  expiration_date: z.string().nullish().catch(undefined),
  endpoints: z.array(z.string()).nullish().catch(undefined),
  architecture: z
    .object({ input_modalities: z.array(z.string()).nullish(), output_modalities: z.array(z.string()).nullish() })
    .nullish()
    .catch(undefined),
  benchmarks: z
    .object({
      artificial_analysis: z
        .object({ intelligence_index: score, coding_agent_index: score, coding_index: score, finance_and_accounting_index: score })
        .nullish()
        .catch(undefined),
      design_arena: z
        .array(z.object({ category: z.string(), elo: z.number() }))
        .nullish()
        .catch(undefined),
    })
    .nullish()
    .catch(undefined),
});

const REASONING_NAME = /(^|[-/:._])(r1|o\d+|thinking|reasoning|reasoner|qwq|magistral)([-:._]|$)/i;
/** A speed word in the id: flash, mini, turbo and so on. */
export const FAST_NAME = /(^|[-/:._])(flash|mini|nano|haiku|lite|fast|instant|turbo|small|tiny|micro)([-:._]|$)/i;

/**
 * "reasoning" for models that think step by step, "fast" for the rest. Many
 * small models can also reason, so a speed word in the name (mini, flash…)
 * wins over the reasoning parameter. This is a rule of thumb, not a benchmark.
 */
export function speedTier(id: string, supportsReasoning: boolean): ModelSpeedTier {
  if (REASONING_NAME.test(id)) return "reasoning";
  if (FAST_NAME.test(id)) return "fast";
  return supportsReasoning ? "reasoning" : "fast";
}

/** USD per token → USD per 1M tokens. OpenRouter uses -1 for "it varies". */
const perMillion = (v: number | undefined): number | null =>
  v === undefined || !Number.isFinite(v) || v < 0 ? null : Math.round(v * 1e6 * 1e4) / 1e4;

function toCatalogueModel(raw: z.output<typeof rawModel>): CatalogueModel {
  const providerId = raw.id.split("/")[0].replace(/^~/, "").toLowerCase();
  // OpenRouter names look like "Cohere: Command R".
  const colon = raw.name.indexOf(": ");
  const input = perMillion(raw.pricing?.prompt);
  const output = perMillion(raw.pricing?.completion);
  // $0 a token isn't free when every request has a charge.
  const unknownBlend = input === null || output === null || !!raw.pricing?.request;
  return {
    id: raw.id,
    name: colon > 0 ? raw.name.slice(colon + 2) : raw.name,
    provider: PROVIDER_NAMES[providerId] ?? (colon > 0 ? raw.name.slice(0, colon) : providerId),
    providerId,
    pricing: {
      inputPer1M: input,
      outputPer1M: output,
      blendedPer1M: unknownBlend ? null : Math.round(((input + output) / 2) * 1e4) / 1e4,
    },
    contextLength: raw.context_length || null,
    tier: speedTier(raw.id, !!raw.supported_parameters?.includes("reasoning")),
  };
}

function toTraits(raw: z.output<typeof rawModel>, more: z.output<typeof rawTraits>): ModelTraits {
  const can = (p: string) => !!raw.supported_parameters?.includes(p);
  const aa = more.benchmarks?.artificial_analysis;
  const elo = (category: string) => more.benchmarks?.design_arena?.find((e) => e.category === category)?.elo;
  const expires = more.expiration_date ? Date.parse(more.expiration_date) : NaN;
  return {
    input: more.architecture?.input_modalities ?? ["text"],
    output: more.architecture?.output_modalities ?? ["text"],
    tools: can("tools"),
    structured: can("structured_outputs"),
    reasoning: can("reasoning"),
    chat: !raw.id.endsWith(":batch") && (more.endpoints?.includes("/api/v1/chat/completions") ?? true),
    createdAt: more.created ? more.created * 1000 : null,
    expiresAt: Number.isNaN(expires) ? null : expires,
    perRequest: Math.max(0, raw.pricing?.request || 0),
    description: more.description ?? "",
    scores: {
      overall: aa?.intelligence_index ?? undefined,
      coding: aa?.coding_agent_index ?? aa?.coding_index ?? undefined,
      finance: aa?.finance_and_accounting_index ?? undefined,
      codeElo: elo("codecategories"),
      imageElo: elo("image"),
    },
  };
}

type LiveList = Pick<Catalogue, "models" | "traits">;

async function fetchLiveModels(): Promise<LiveList> {
  const res = await fetch(MODELS_URL, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const list = z.object({ data: z.array(z.unknown()) }).parse(await res.json()).data;
  // Skip entries we can't read instead of dropping the whole list.
  const traits = new Map<string, ModelTraits>();
  const models = list.flatMap((m) => {
    const parsed = rawModel.safeParse(m);
    if (!parsed.success) return [];
    traits.set(parsed.data.id, toTraits(parsed.data, rawTraits.parse(m)));
    return [toCatalogueModel(parsed.data)];
  });
  if (!models.length) throw new Error("the list was empty");
  return { models, traits };
}

/* ------------------------------------------------------------------ */
/* Cache                                                               */
/* ------------------------------------------------------------------ */

export interface Catalogue {
  models: CatalogueModel[];
  /** By model id; every model has them. */
  traits: Map<string, ModelTraits>;
  source: "openrouter" | "built-in";
  /** When the list was read from OpenRouter; null for built-in models. */
  fetchedAt: string | null;
  /** True when this is an old copy because OpenRouter couldn't be reached. */
  stale: boolean;
}

let cached: (LiveList & { at: number }) | null = null;
let retryAt = 0;
let pending: Promise<void> | null = null;

async function refresh(): Promise<void> {
  try {
    cached = { ...(await fetchLiveModels()), at: Date.now() };
  } catch (err) {
    retryAt = Date.now() + RETRY_MS;
    console.warn("OpenRouter's model list is unavailable:", err instanceof Error ? err.message : "unknown error");
  }
}

export async function getCatalogue(): Promise<Catalogue> {
  const isFresh = () => !!cached && Date.now() - cached.at < FRESH_MS;
  if (!isFresh() && Date.now() >= retryAt) {
    // Requests that arrive together share one fetch.
    pending ??= refresh().finally(() => {
      pending = null;
    });
    await pending;
  }
  if (!cached) return { models: builtInModels, traits: builtInTraits, source: "built-in", fetchedAt: null, stale: false };
  return {
    models: cached.models,
    traits: cached.traits,
    source: "openrouter",
    fetchedAt: new Date(cached.at).toISOString(),
    stale: !isFresh(),
  };
}

/* ------------------------------------------------------------------ */
/* Free models                                                         */
/* ------------------------------------------------------------------ */

/**
 * Best first. Neighbours come from different companies, so one provider's rate
 * limit doesn't take out several in a row. Checked against OpenRouter's list on
 * 2026-12-23.
 */
const PREFERRED_FREE = [
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "z-ai/glm-5.3:free",
  "google/gemma-4-26b-a4b-it:free",
];
/** Picks any free model that can take the request. The last resort when named ones fail. */
export const FREE_ROUTER = "openrouter/free";
/** Models that aren't made for answering questions. */
export const NOT_CHAT = /guard|safety|moderation|toolcall|embed|rerank/i;

/** OpenRouter's free models, best first: the preferred ones still offered, then the rest by context length. */
export async function getFreeModels(): Promise<CatalogueModel[]> {
  const { models, source } = await getCatalogue();
  if (source === "built-in") {
    // The live list is unavailable, so assume the preferred ones still exist.
    return PREFERRED_FREE.map((id) => ({
      id,
      name: id.split("/")[1].replace(/:free$/, ""),
      provider: PROVIDER_NAMES[id.split("/")[0]] ?? id.split("/")[0],
      providerId: id.split("/")[0],
      pricing: { inputPer1M: 0, outputPer1M: 0, blendedPer1M: 0 },
      contextLength: null,
      tier: "fast",
    }));
  }
  const rank = (m: CatalogueModel) => {
    const i = PREFERRED_FREE.indexOf(m.id);
    return i < 0 ? PREFERRED_FREE.length : i;
  };
  return models
    .filter((m) => m.id.endsWith(":free") && m.pricing.blendedPer1M === 0 && !NOT_CHAT.test(m.id))
    .sort((a, b) => rank(a) - rank(b) || (b.contextLength ?? 0) - (a.contextLength ?? 0));
}

/** Whether running this model costs nothing. A price that varies or isn't known counts as paid. */
export function isFreeModel({ models, traits, source }: Catalogue, id: string): boolean {
  const m = models.find((m) => m.id === id);
  // The built-in list has no free models, so go by OpenRouter's name for them.
  if (!m) return source === "built-in" && id.endsWith(":free");
  return m.pricing.blendedPer1M === 0 && !traits.get(id)?.perRequest;
}

/** What API answers call the source. Which upstream the live list is read from stays on the server. */
export const publicSource = ({ source }: Catalogue): CatalogueSource => (source === "openrouter" ? "triage-router" : source);

/** For tests. */
export function resetCatalogue(): void {
  cached = null;
  retryAt = 0;
  pending = null;
}

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

export interface ModelFilter {
  search?: string;
  provider?: string;
  tier?: ModelSpeedTier;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Everyday names that match neither OpenRouter's id nor our display name. */
const PROVIDER_ALIASES: Record<string, string> = { mistral: "mistralai", grok: "xai", llama: "meta", claude: "anthropic" };

export function filterModels<M extends CatalogueModel>(models: M[], { search, provider, tier }: ModelFilter): M[] {
  const words = search?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  const asked = provider ? squash(provider) : "";
  const wanted = PROVIDER_ALIASES[asked] ?? asked;
  return models.filter((m) => {
    if (tier && m.tier !== tier) return false;
    if (provider && squash(m.providerId) !== wanted && squash(m.provider) !== wanted) return false;
    const haystack = `${m.id} ${m.name} ${m.provider}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}
