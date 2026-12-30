/**
 * What the browser and the server agree on for the Unified Key Builder: jobs,
 * priority filters, ranked models, and the model stack saved with each key.
 */
import { z } from "zod";
import type { CatalogueSource } from "@/types/triage";

/** Most models one key can combine. */
export const MAX_STACK = 10;
export const CUSTOM_PROMPT_MAX = 300;

/**
 * Free models, best first. Neighbours come from different companies, so one
 * provider's rate limit doesn't take out several in a row. Checked against
 * OpenRouter's list on 2026-12-23.
 */
export const PREFERRED_FREE = [
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "z-ai/glm-5.3:free",
  "google/gemma-4-26b-a4b-it:free",
];

export const JOBS = [
  { id: "coding", label: "Coding" },
  { id: "trading", label: "Trading & Crypto" },
  { id: "writing", label: "Writing & Research" },
  { id: "music", label: "Music & Audio" },
  { id: "image", label: "Image" },
  { id: "video", label: "Video" },
  { id: "agents", label: "AI Agents" },
] as const;
export type PresetJob = (typeof JOBS)[number]["id"];
export type JobId = PresetJob | "custom";
export const JOB_IDS: JobId[] = [...JOBS.map((j) => j.id), "custom"];

export const FILTERS = [
  { id: "cheaper", label: "Cheaper", hint: "Lowest price per 1M tokens" },
  { id: "faster", label: "Faster", hint: "Flash, mini and turbo models" },
  { id: "highest_quality", label: "Highest Quality", hint: "The smartest flagship models" },
  { id: "high_quality_visuals", label: "High-Quality Visuals", hint: "Works with images or video" },
  { id: "long_context", label: "Long Context", hint: "Reads 128K tokens or more at once" },
  { id: "free", label: "Free Tier", hint: "Costs $0 to run" },
] as const;
export type FilterId = (typeof FILTERS)[number]["id"];
export const FILTER_IDS: FilterId[] = FILTERS.map((f) => f.id);

export type RoutingMode = "auto" | "preselected";

/** How a key picks its models when an app asks for triage/auto. */
export interface KeyStack {
  /** Null on keys made without a job: those use the prompt-by-prompt router. */
  job: JobId | null;
  /** What the user said they're building. Only used when `job` is "custom". */
  customPrompt: string | null;
  filters: FilterId[];
  routingMode: RoutingMode;
  /** OpenRouter ids, up to MAX_STACK. Used in "preselected" mode. */
  selectedModels: string[];
}

/* ------------------------------------------------------------------ */
/* POST /api/v1/router/recommend                                       */
/* ------------------------------------------------------------------ */

export type SpeedBadge = "Fast" | "Balanced" | "Deep thinking";
export type QualityBadge = "Flagship" | "Strong" | "Solid" | "Basic";

export interface RankedModel {
  rank: number;
  id: string;
  name: string;
  provider: string;
  /** Average of input and output price in USD. Null when it varies or is charged per request. */
  pricePerMillion: number | null;
  /** Fixed charge for each request in USD, on top of tokens. Null for most models. */
  pricePerRequest: number | null;
  contextLength: number | null;
  speedBadge: SpeedBadge;
  qualityBadge: QualityBadge;
  /** 0–100, where 100 is the best match in this list. */
  matchScore: number;
  why: string;
  /** "Why this model?": its place, then what counted towards its score, the biggest factor first. */
  reasons: string[];
}

/** Enough to name and price a chosen model that isn't in the ranking on screen. */
export type KnownModel = Pick<RankedModel, "id" | "name" | "pricePerMillion" | "pricePerRequest">;

export interface RecommendRequest {
  job?: JobId;
  customPrompt?: string;
  filters?: FilterId[];
}

export interface RecommendResponse {
  job: JobId;
  filters: FilterId[];
  /** "built-in" while the live list can't be reached. */
  source: CatalogueSource;
  /** Models looked at, before any were ruled out. */
  scannedCount: number;
  matchCount: number;
  rankedModels: RankedModel[];
  /** The best-balanced 3–5 of them (fewer if fewer match), best first. */
  preselectedModelIds: string[];
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

const unique = <T>(v: T[]) => [...new Set(v)];

export const jobSchema = z.enum(JOB_IDS, `job must be one of: ${JOB_IDS.join(", ")}.`);
export const customPromptSchema = z.string().trim().max(CUSTOM_PROMPT_MAX, `Keep the description to ${CUSTOM_PROMPT_MAX} characters.`);
export const filtersSchema = z
  .array(z.enum(FILTER_IDS, `Each filter must be one of: ${FILTER_IDS.join(", ")}.`))
  .max(50)
  .transform(unique);
export const routingModeSchema = z.enum(["auto", "preselected"], 'routingMode must be "auto" or "preselected".');
const MODEL_ID = /^~?[\w.-]+\/[\w.-]+(:[\w.-]+)?$/;
const MODEL_ID_MAX = 120;
/** Whether text has the shape of a model id. It may still not exist. */
export const isModelId = (text: string): boolean => text.length <= MODEL_ID_MAX && MODEL_ID.test(text);
export const selectedModelsSchema = z
  .array(z.string().trim().max(MODEL_ID_MAX).regex(MODEL_ID, 'Use full model ids, e.g. "openai/gpt-4o-mini".'))
  .max(MAX_STACK, `You can combine up to ${MAX_STACK} models in one key.`)
  .transform(unique);

export const recommendSchema = z.object({
  job: jobSchema.default("custom"),
  customPrompt: customPromptSchema.default(""),
  filters: filtersSchema.default([]),
});

/** The part of a key that says how it routes. Every field is optional; the routes check what they need. */
export const stackShape = {
  job: jobSchema.nullish(),
  customPrompt: customPromptSchema.nullish(),
  filters: filtersSchema.optional(),
  routingMode: routingModeSchema.optional(),
  selectedModels: selectedModelsSchema.optional(),
};

export const EMPTY_STACK_MESSAGE = "Pick at least 1 model, or switch to Auto Route.";

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

const usd = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);

export function formatModelPrice(m: Pick<RankedModel, "pricePerMillion" | "pricePerRequest">): string {
  if (m.pricePerRequest) return `${usd(m.pricePerRequest)} / request`;
  if (m.pricePerMillion === null) return "Price varies";
  return m.pricePerMillion === 0 ? "Free" : `${usd(m.pricePerMillion)} / 1M tokens`;
}

export const formatTokens = (tokens: number): string =>
  tokens >= 1_000_000 ? `${Math.round(tokens / 100_000) / 10}M` : `${Math.round(tokens / 1000)}K`;

export const formatContext = (tokens: number | null): string | null => (tokens ? `${formatTokens(tokens)} context` : null);
