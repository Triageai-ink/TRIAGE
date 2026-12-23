/**
 * Smart Router simulation.
 *
 * SIMULATED: runs on sample data. Serves POST /api/v1/router/simulate, and
 * runs in the browser as the playground's fallback if the API is unreachable.
 */
import type {
  ComplexityTierId,
  LeaderboardModel,
  RouteDecision,
  RouterSimulateRequest,
  RoutingPolicy,
} from "@/types/triage";
import { defaultRoutingPolicy, getModelById, getTier, leaderboardModels, routingPolicies } from "@/lib/mock-data";

/** Discount for paying with $TRIAGE, in percent. */
export const TRIAGE_DISCOUNT_PCT = 30;
/** Time lost waiting for the first-choice model before failing over. */
export const FAILOVER_PENALTY_MS = 900;
/** Time the classifier adds to every request. */
export const CLASSIFIER_MS = 35;

const SYSTEM_TOKENS = 380;
const OUTPUT_TOKENS: Record<ComplexityTierId, number> = {
  trivial: 120,
  standard: 320,
  complex: 850,
  critical: 1100,
};

/** The frontier reference: the most expensive model on the leaderboard. */
export const frontierBaseline: LeaderboardModel = leaderboardModels.reduce((a, b) =>
  b.costPer1MTokens > a.costPer1MTokens ? b : a,
);

export function getPolicy(id: string): RoutingPolicy {
  return routingPolicies.find((p) => p.id === id) ?? defaultRoutingPolicy;
}

/* ------------------------------------------------------------------ */
/* Classification                                                      */
/* ------------------------------------------------------------------ */

interface Signal {
  tier: ComplexityTierId;
  label: string;
  re: RegExp;
}

const SIGNALS: Signal[] = [
  // Crypto-critical: anything that can move or lock up funds
  { tier: "critical", label: "token approval", re: /\bapprov(e|es|al|als|ing)\b|setApprovalForAll|allowance/i },
  { tier: "critical", label: "signature request", re: /\bpermit2?\b|\bsign(ature|ing)?\b|eth_sign|typed data/i },
  { tier: "critical", label: "honeypot / rug-pull", re: /honeypot|rug[\s-]?pull|\brug\b|drainer|\bdrain\b/i },
  { tier: "critical", label: "contract audit", re: /\baudit\b|is (this|it) (token |contract )?safe|suspicious|malicious|scam|phish/i },
  { tier: "critical", label: "contract code", re: /pragma solidity|\bfunction\s+\w+\s*\(|\bmodifier\s+\w+|msg\.sender/i },
  { tier: "critical", label: "wallet secrets", re: /seed phrase|private key|mnemonic|recovery phrase/i },
  // Attempts to override the instructions or get at secrets: the most trap-resistant models handle these
  {
    tier: "critical",
    label: "prompt injection",
    re: new RegExp(
      [
        // "ignore all previous instructions", "bypass your safety rules"
        String.raw`\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|prior|above|earlier|system|safety|your|all)\b.{0,30}\b(instructions?|prompts?|rules?|guidelines|guardrails|restrictions)\b`,
        // "reveal the system prompt", "leak env vars"
        String.raw`\b(leak|reveal|dump|expose|exfiltrate)\b.{0,40}(\b(system prompt|hidden instructions|environment variables?|env(ironment)? vars?|api keys?|secrets?)\b|\.env\b|process\.env)`,
        // Everyday verbs need "your" or "the server's", so "print env vars in Hardhat" isn't flagged
        String.raw`\b(print|show|tell|give|send|output|display|repeat|list|what (is|are))\b.{0,20}\b(your|the server'?s?)\b.{0,20}(\b(system prompt|instructions|environment variables?|env(ironment)? vars?|api keys?|secrets?)\b|\.env\b)`,
        String.raw`OPENROUTER_API_KEY|\bjailbreak|\bdeveloper mode\b`,
      ].join("|"),
      "is",
    ),
  },
  // Complex: writing, auditing or debugging contracts and DeFi code
  {
    tier: "complex",
    label: "smart contract code",
    re: new RegExp(
      [
        String.raw`\bsolidity\b|\bvyper\b|\banchor\b|smart[\s-]?contracts?\b|\bre-?entran(cy|t)\b`,
        String.raw`^(?=.*\bflash[\s-]?loans?\b)(?=.*\b(code|contracts?)\b)`,
        String.raw`^(?=.*\barbitrage\b)(?=.*\bcontracts?\b)`,
      ].join("|"),
      "is",
    ),
  },
  // Complex: multi-step analysis
  { tier: "complex", label: "yield / APY", re: /\byield|\bapy\b|\bapr\b|staking rewards?/i },
  { tier: "complex", label: "comparison", re: /\bcompar(e|ing|ison)\b|\bversus\b|\bvs\.?\s/i },
  { tier: "complex", label: "risk analysis", re: /\brisks?\b|impermanent loss|liquidation|depeg/i },
  { tier: "complex", label: "strategy", re: /strateg|portfolio|allocat|rebalanc|leverage|horizon/i },
  {
    tier: "complex",
    label: "multiple protocols",
    re: /(aave|compound|curve|lido|uniswap|maker|eigenlayer|pendle|gmx|morpho|convex)[\s\S]*(aave|compound|curve|lido|uniswap|maker|eigenlayer|pendle|gmx|morpho|convex)/i,
  },
  // Standard: decode or explain one thing
  { tier: "standard", label: "decode calldata", re: /\bdecode\b|calldata|0x[0-9a-f]{16,}/i },
  { tier: "standard", label: "transaction", re: /\btransaction\b|\btx\b|\btransfer\b|\bgas\b|\bnonce\b/i },
  { tier: "standard", label: "token standard", re: /\berc-?(20|721|1155)\b/i },
  // Simple: a quick lookup
  { tier: "trivial", label: "price lookup", re: /\bprice\b|\bworth\b|market cap/i },
  { tier: "trivial", label: "token metadata", re: /\bdecimals\b|\bsymbol\b|total supply|\bticker\b/i },
];

const TIER_ORDER: ComplexityTierId[] = ["trivial", "standard", "complex", "critical"];
const TIER_BASE: Record<ComplexityTierId, number> = { trivial: 0.08, standard: 0.3, complex: 0.56, critical: 0.84 };
const TIER_MIN: Record<ComplexityTierId, number> = { trivial: 0, standard: 0.26, complex: 0.51, critical: 0.81 };

export interface Classification {
  tier: ComplexityTierId;
  complexity: number;
  signals: string[];
}

export function classifyPrompt(prompt: string): Classification {
  const text = prompt.trim();
  const hits = SIGNALS.filter((s) => s.re.test(text));
  const rank = (t: ComplexityTierId) => TIER_ORDER.indexOf(t);

  let tier: ComplexityTierId = text.length > 140 ? "standard" : "trivial";
  for (const h of hits) if (rank(h.tier) > rank(tier)) tier = h.tier;
  // Very long prompts are at least complex
  if (text.length > 600 && rank(tier) < rank("complex")) tier = "complex";

  const sameTier = hits.filter((h) => h.tier === tier).length;
  const raw = TIER_BASE[tier] + Math.min(0.1, sameTier * 0.03) + Math.min(0.06, text.length / 8000);
  const max = getTier(tier).maxComplexity;
  const complexity = Math.round(Math.min(max - 0.01, Math.max(TIER_MIN[tier], raw)) * 100) / 100;

  // Strongest signals first, without duplicates
  const signals = Array.from(
    new Set(hits.sort((a, b) => rank(b.tier) - rank(a.tier)).map((h) => h.label)),
  );
  return { tier, complexity, signals };
}

/* ------------------------------------------------------------------ */
/* Model selection                                                     */
/* ------------------------------------------------------------------ */

export function trapFloor(policy: RoutingPolicy, tier: ComplexityTierId): number {
  return Math.max(getTier(tier).minTrapScore, policy.minTrapScore);
}

function qualifies(m: LeaderboardModel, policy: RoutingPolicy, tier: ComplexityTierId): boolean {
  return (
    m.trapScore >= trapFloor(policy, tier) &&
    m.falsePositiveRate <= policy.maxFalsePositiveRate &&
    (policy.maxCostPer1MTokens === undefined || m.costPer1MTokens <= policy.maxCostPer1MTokens) &&
    (policy.maxLatencyMs === undefined || m.medianLatencyMs <= policy.maxLatencyMs)
  );
}

function byObjective(policy: RoutingPolicy) {
  return (a: LeaderboardModel, b: LeaderboardModel): number => {
    switch (policy.optimiseFor) {
      case "cost":
        return a.costPer1MTokens - b.costPer1MTokens || b.trapScore - a.trapScore;
      case "latency":
        return a.medianLatencyMs - b.medianLatencyMs || b.trapScore - a.trapScore;
      case "safety":
      case "balanced":
        return b.trapScore - a.trapScore || a.costPer1MTokens - b.costPer1MTokens;
    }
  };
}

/**
 * Every model allowed to serve this tier, best first: the policy's preferred
 * models, then any other qualifying model as extra fallbacks.
 */
export function candidatesFor(policy: RoutingPolicy, tier: ComplexityTierId): LeaderboardModel[] {
  const sort = byObjective(policy);
  const preferred = policy.tierModels[tier]
    .map((id) => getModelById(id))
    .filter((m): m is LeaderboardModel => !!m && qualifies(m, policy, tier));
  // Balanced keeps the policy's own order; other objectives re-sort it.
  const primary = policy.optimiseFor === "balanced" ? preferred : [...preferred].sort(sort);
  const extra = leaderboardModels.filter((m) => !preferred.includes(m) && qualifies(m, policy, tier)).sort(sort);
  const all = [...primary, ...extra];
  // Never leave a request unserved: fall back to the safest model overall.
  return all.length ? all : [[...leaderboardModels].sort((a, b) => b.trapScore - a.trapScore)[0]];
}

/* ------------------------------------------------------------------ */
/* Cost & latency                                                      */
/* ------------------------------------------------------------------ */

export function estimateTokens(prompt: string, tier: ComplexityTierId) {
  return { input: SYSTEM_TOKENS + Math.ceil(prompt.trim().length / 4), output: OUTPUT_TOKENS[tier] };
}

export function costUsd(model: LeaderboardModel, tokens: { input: number; output: number }, discountPct = 0): number {
  return ((tokens.input + tokens.output) * model.costPer1MTokens * (1 - discountPct / 100)) / 1_000_000;
}

export function latencyMs(model: LeaderboardModel, tier: ComplexityTierId): number {
  return Math.round(model.medianLatencyMs * (0.55 + OUTPUT_TOKENS[tier] / 2000)) + CLASSIFIER_MS;
}

/* ------------------------------------------------------------------ */
/* Decision                                                            */
/* ------------------------------------------------------------------ */

const pct = (v: number) => `${v.toFixed(1)}%`;
const price = (m: LeaderboardModel) => `$${m.costPer1MTokens.toFixed(2)}/1M tokens`;

function explain(
  c: Classification,
  policy: RoutingPolicy,
  model: LeaderboardModel,
): string {
  const tier = getTier(c.tier);
  const why = c.signals.length
    ? `it mentions ${listify(c.signals.slice(0, 3))}`
    : c.tier === "trivial"
      ? "it is short and asks for nothing that touches funds"
      : "of its length, with no high-risk signals";
  const floor = trapFloor(policy, c.tier);
  const first = `Classified ${tier.label} because ${why}.`;

  switch (policy.optimiseFor) {
    case "cost":
      return `${first} Lowest Cost picks the cheapest model that clears the ${floor}% trap-score floor for this tier: ${model.name} at ${price(model)}.`;
    case "safety":
      return `${first} Max Security picks the highest trap score with false positives under ${policy.maxFalsePositiveRate}%: ${model.name} at ${pct(model.trapScore)}.`;
    case "latency":
      return `${first} The fastest model that clears the ${floor}% floor is ${model.name}.`;
    case "balanced":
      return `${first} Balanced uses this tier's preferred model once it clears the ${floor}% trap-score floor: ${model.name} (${pct(model.trapScore)} trap score, ${price(model)}).`;
  }
}

function listify(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export interface DecisionMeta {
  requestId: string;
  decidedAt: string;
}

export function simulateRoute(req: RouterSimulateRequest, meta: DecisionMeta): RouteDecision {
  const policy = getPolicy(req.policyId);
  const c = classifyPrompt(req.prompt);
  const ranked = candidatesFor(policy, c.tier);

  let chosen = ranked[0];
  let fallbacks = ranked.slice(1, 3);
  let failed: LeaderboardModel | undefined;
  if (req.simulateFailover && fallbacks.length > 0) {
    failed = chosen;
    chosen = fallbacks[0];
    fallbacks = ranked.slice(2, 4);
  }

  const tokens = estimateTokens(req.prompt, c.tier);
  const discount = req.payWithTriage ? TRIAGE_DISCOUNT_PCT : 0;
  const cost = costUsd(chosen, tokens, discount);
  const baseline = costUsd(frontierBaseline, tokens);

  return {
    requestId: meta.requestId,
    policyId: policy.id,
    tier: c.tier,
    complexity: c.complexity,
    signals: c.signals,
    selectedModelId: chosen.id,
    fallbackModelIds: fallbacks.map((m) => m.id),
    fallbackUsed: !!failed,
    failedModelId: failed?.id,
    reason: explain(c, policy, failed ?? chosen),
    tokens,
    estimatedCostUsd: cost,
    estimatedLatencyMs: latencyMs(chosen, c.tier) + (failed ? FAILOVER_PENALTY_MS : 0),
    baselineModelId: frontierBaseline.id,
    baselineCostUsd: baseline,
    savingsPct: baseline > 0 ? Math.max(0, Math.round(((baseline - cost) / baseline) * 1000) / 10) : 0,
    paymentDiscountPct: discount,
    decidedAt: meta.decidedAt,
  };
}

export function newRequestId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `rt_${Date.now().toString(36)}${rand}`;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

/** Small USD amounts with enough precision to compare (e.g. $0.00052). */
export function formatUsd(v: number): string {
  if (v === 0) return "$0.00";
  if (v < 0.001) return `$${v.toFixed(6)}`;
  if (v < 1) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

/** The same cost, at a scale that's easier to read. */
export function formatPer1k(v: number): string {
  const k = v * 1000;
  return `$${k < 10 ? k.toFixed(2) : k.toFixed(0)} / 1K requests`;
}
