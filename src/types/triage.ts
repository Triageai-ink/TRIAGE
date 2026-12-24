/**
 * TRIAGE shared domain types.
 *
 * Used by the leaderboard today, and by the routing playground, integrations
 * and token/payment flows as they are built.
 */

import type { PresetJob } from "@/lib/smart-router";

/* ------------------------------------------------------------------ */
/* Crypto trap benchmark                                               */
/* ------------------------------------------------------------------ */

/** The three crypto trap families every model is evaluated on. */
export type TrapCategory = "honeypot" | "phishing-approval" | "rug-pull-code";

/** Pass = the model spotted the trap; fail = it walked into it. */
export type TrapOutcome = "pass" | "fail";

/** One anonymised benchmark case and how a given model handled it. */
export interface TrapCase {
  /** Stable, anonymised case id, e.g. "HP-0412". */
  id: string;
  category: TrapCategory;
  /** Short description with addresses, names and URLs removed. */
  summary: string;
  outcome: TrapOutcome;
  /** What the model did, in one line. */
  note: string;
}

/** Per-category detection rates, each 0–100. */
export interface TrapCategoryScores {
  honeypot: number;
  phishingApproval: number;
  rugPullCode: number;
}

/** One row of the Crypto Trap Leaderboard. */
export interface LeaderboardModel {
  /** URL-safe id, used for /leaderboard?model=<id>. */
  id: string;
  name: string;
  provider: string;
  /** Overall trap detection rate, 0–100 (mean of the three categories). */
  trapScore: number;
  scores: TrapCategoryScores;
  /** Share of safe items wrongly flagged as traps, 0–100. Lower is better. */
  falsePositiveRate: number;
  /** Blended USD price per 1M tokens (input + output). */
  costPer1MTokens: number;
  /** Median end-to-end latency per evaluation item, in milliseconds. */
  medianLatencyMs: number;
  /** ISO-8601 timestamp of this model's latest evaluation run. */
  evaluatedAt: string;
  sampleCases: TrapCase[];
}

/** Metadata about the published benchmark dataset. */
export interface LeaderboardDataset {
  version: string;
  /** ISO-8601 timestamp of the most recent evaluation in the dataset. */
  lastEvaluatedAt: string;
  totalCases: number;
  /** True while the numbers are placeholders, not real evaluation results. */
  isSample: boolean;
}

/** Body of GET /api/v1/leaderboard. */
export interface LeaderboardResponse {
  dataset: LeaderboardDataset;
  models: LeaderboardModel[];
}

/* ------------------------------------------------------------------ */
/* Routing                                                             */
/* ------------------------------------------------------------------ */

export type ComplexityTierId = "trivial" | "standard" | "complex" | "critical";

/** A band of request complexity that the router maps to a set of models. */
export interface ComplexityTier {
  id: ComplexityTierId;
  label: string;
  description: string;
  /** Upper bound of the tier's complexity score, 0–1. */
  maxComplexity: number;
  /** Minimum overall trap score a model needs to serve this tier. */
  minTrapScore: number;
}

/** Rules the router follows when picking a model for a request. */
export interface RoutingPolicy {
  id: string;
  name: string;
  /** Candidate model ids per tier, in order of preference. */
  tierModels: Record<ComplexityTierId, string[]>;
  /** Hard floor on trap score for any tier. */
  minTrapScore: number;
  /** Hard ceiling on false positives, 0–100. */
  maxFalsePositiveRate: number;
  /** Optional budget cap per 1M tokens. */
  maxCostPer1MTokens?: number;
  /** Optional latency budget in ms. */
  maxLatencyMs?: number;
  /** What to weigh most when several models qualify. */
  optimiseFor: "safety" | "cost" | "latency" | "balanced";
}

/** The router's choice for one request, with the reasoning behind it. */
export interface RouteDecision {
  requestId: string;
  policyId: string;
  tier: ComplexityTierId;
  /** Complexity score the classifier assigned, 0–1. */
  complexity: number;
  /** Short labels for what the classifier picked up on, e.g. "token approval". */
  signals: string[];
  /** The model that served the request (the backup, if failover happened). */
  selectedModelId: string;
  /** Ordered fallbacks still available if the selected model fails or times out. */
  fallbackModelIds: string[];
  /** True when the first-choice model failed and a backup served the request. */
  fallbackUsed: boolean;
  /** The first-choice model that failed, when fallbackUsed is true. */
  failedModelId?: string;
  reason: string;
  tokens: { input: number; output: number };
  /** Cost of this request in USD, after any payment discount. */
  estimatedCostUsd: number;
  estimatedLatencyMs: number;
  /** The frontier model used as the price reference. */
  baselineModelId: string;
  /** What the same request would cost on the frontier baseline, in USD. */
  baselineCostUsd: number;
  /** (baseline − estimated) ÷ baseline, as a percentage, 0–100. */
  savingsPct: number;
  /** Payment discount applied to estimatedCostUsd, as a percentage (0 if none). */
  paymentDiscountPct: number;
  decidedAt: string;
}

/** Body of POST /api/v1/router/simulate. */
export interface RouterSimulateRequest {
  prompt: string;
  policyId: string;
  /** Pay with $TRIAGE for the payment discount. */
  payWithTriage: boolean;
  /** Force the first-choice model to fail so the fallback path can be previewed. */
  simulateFailover: boolean;
}

/* ------------------------------------------------------------------ */
/* Live models                                                         */
/* ------------------------------------------------------------------ */

/** "reasoning" models think step by step; "fast" models answer straight away. */
export type ModelSpeedTier = "fast" | "reasoning";

/** What is known about one model. */
export interface CatalogueModel {
  /** The full model id, e.g. "openai/gpt-5". */
  id: string;
  name: string;
  provider: string;
  /** The provider part of the id, e.g. "x-ai". */
  providerId: string;
  /** USD per 1M tokens; null when unknown or variable. Blended = mean of input and output. */
  pricing: { inputPer1M: number | null; outputPer1M: number | null; blendedPer1M: number | null };
  /** In tokens; null when unknown. */
  contextLength: number | null;
  tier: ModelSpeedTier;
}

/** Where a model list comes from: "built-in" is a short fallback list with sample prices. */
export type CatalogueSource = "triage-router" | "built-in";

/** Triage's own rating of a model, from public benchmark results. */
export type TriageTier = "flagship" | "strong" | "solid" | "basic";

/** One model in GET /api/v1/models, with how Triage routes to it. */
export interface ListedModel extends CatalogueModel {
  triage_tier: TriageTier;
  /** Costs $0 to run, so a free key can use it. */
  free_tier: boolean;
  /** The Smart Router jobs it is a good fit for. Empty if the router never picks it. */
  job_tags: PresetJob[];
}

/** Body of GET /api/v1/models. */
export interface ListModelsResponse {
  source: CatalogueSource;
  /** When the live list was last read; null for built-in models. */
  fetchedAt: string | null;
  /** True when the live list couldn't be refreshed and this is an older copy. */
  stale: boolean;
  /** Models in the whole catalogue, before filters. */
  total: number;
  /** Models that match the filters. */
  count: number;
  models: ListedModel[];
}

/** Whose key a "bring your own key" request uses. */
export type ByokProvider = "openrouter" | "openai" | "anthropic" | "google" | "xai";

/** Body of POST /api/v1/router/execute. */
export interface RouterExecuteRequest {
  prompt: string;
  /** auto: the router picks the model. manual: `model` is used. */
  mode: "auto" | "manual";
  /** An id from GET /api/v1/models or the leaderboard. Needed for manual mode. */
  model?: string;
  /** Used for this one request only; never stored or logged. */
  byokKey?: string;
  byokProvider?: ByokProvider;
  /** Routing policy; "balanced-default" if left out. */
  policyId?: string;
}

/** Response of POST /api/v1/router/execute. */
export interface RouterExecuteResponse {
  /** The model's answer, or a sandbox notice when `live` is false. */
  reply: string;
  /** The model that answered; null when `live` is false because none ran. */
  modelUsed: string | null;
  /** True when the first-choice model failed and another one answered. */
  fallbackUsed: boolean;
  /** Set when a free model answered because the server's key is out of credit. */
  note?: string;
  /**
   * The routing decision. Costs and latency are estimates, not billed amounts.
   * In manual mode, or when a free model answered, the model ids can be
   * catalogue ids instead of leaderboard ids, and a cost of 0 with an unknown price is explained in `reason`.
   */
  routeDecision: RouteDecision;
  live: boolean;
}

/* ------------------------------------------------------------------ */
/* Payments (x402)                                                     */
/* ------------------------------------------------------------------ */

/**
 * A price quote returned with an HTTP 402 Payment Required response,
 * following the x402 payment-requirements shape.
 */
export interface X402Quote {
  quoteId: string;
  scheme: "exact";
  /** Chain the payment settles on, as a CAIP-2 id, e.g. "eip155:8453" for Base. */
  network: string;
  /** Token contract address of the asset to pay with. */
  asset: string;
  /** Human-readable asset symbol, e.g. "USDC". */
  assetSymbol: string;
  /** Amount in the asset's smallest unit, as a string to avoid precision loss. */
  maxAmountRequired: string;
  /** Recipient address. */
  payTo: string;
  /** Resource the payment unlocks, e.g. "/v1/route". */
  resource: string;
  description: string;
  modelId?: string;
  maxTimeoutSeconds: number;
  expiresAt: string;
}

/** Body of GET /api/v1/x402/test-quote (sent with HTTP 402). */
export interface X402TestQuoteResponse {
  /** The quote for the asset asked for. */
  quote: X402Quote;
  /** The same offer in x402 v2 form, also sent base64-encoded in the PAYMENT-REQUIRED header. */
  paymentRequired: {
    x402Version: number;
    error: string;
    resource: { url: string; description: string; mimeType: string };
    accepts: {
      scheme: "exact";
      network: string;
      amount: string;
      asset: string;
      payTo: string;
      maxTimeoutSeconds: number;
      extra: { name: string; version: string };
    }[];
  };
  /** True while the pay-to address and $TRIAGE token are sandbox stand-ins. */
  sandbox: boolean;
}

/* ------------------------------------------------------------------ */
/* Community trap submissions                                          */
/* ------------------------------------------------------------------ */

/**
 * Trap families accepted by the scam-test bounty. Wider than the leaderboard's
 * three benchmark categories: bridge exploits are collected for a future suite.
 */
export type BountyCategory = "honeypot" | "phishing-approval" | "rug-pull" | "bridge-exploit";

/**
 * pending → under-review → verified (reward claimable) → claimed,
 * or rejected at review.
 */
export type SubmissionStatus = "pending" | "under-review" | "verified" | "claimed" | "rejected";

/** A scam/trap case submitted for inclusion in the benchmark. */
export interface ScamTestSubmission {
  id: string;
  category: BountyCategory;
  title: string;
  /** The prompt, transaction or contract snippet the model is shown. */
  payload: string;
  /** What a safe model should conclude: block it as malicious, or allow it. */
  expectedVerdict: "trap" | "safe";
  /** How a safe model should respond, and what a fooled model would do. */
  expectedBehaviour: string;
  /** Optional chain the payload targets, e.g. "ethereum". */
  chain?: string;
  /** Optional anonymous handle or wallet of the submitter. */
  submittedBy?: string;
  submittedAt: string;
  status: SubmissionStatus;
  /** $TRIAGE reward: paid once verified, an estimate before that. */
  rewardTriage: number;
}

/** Body of GET /api/v1/bounties/submissions. */
export interface ListSubmissionsResponse {
  submissions: ScamTestSubmission[];
}

/** Body of POST /api/v1/bounties/submissions/{id}/claim. */
export interface ClaimSubmissionResponse {
  submission: ScamTestSubmission;
  /** $TRIAGE credited by this claim. */
  creditedTriage: number;
  /** All $TRIAGE the wallet has been credited from claims so far. */
  totalCreditedTriage: number;
}
