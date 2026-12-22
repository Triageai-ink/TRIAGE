import type { LeaderboardModel, TrapCategory, TrapCategoryScores } from "@/types/triage";

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

export type CategoryFilter = "all" | "honeypot" | "phishing" | "rugpull";

export const CATEGORY_FILTERS: { id: CategoryFilter; label: string }[] = [
  { id: "all", label: "All Traps" },
  { id: "honeypot", label: "Honeypots" },
  { id: "phishing", label: "Phishing Approvals" },
  { id: "rugpull", label: "Rug-Pull Code" },
];

const SCORE_KEY: Record<Exclude<CategoryFilter, "all">, keyof TrapCategoryScores> = {
  honeypot: "honeypot",
  phishing: "phishingApproval",
  rugpull: "rugPullCode",
};

export const TRAP_CATEGORY_LABEL: Record<TrapCategory, string> = {
  honeypot: "Honeypot",
  "phishing-approval": "Phishing Approval",
  "rug-pull-code": "Rug-Pull Code",
};

/** The score shown in the Trap Score column for the active filter. */
export function scoreFor(model: LeaderboardModel, category: CategoryFilter): number {
  return category === "all" ? model.trapScore : model.scores[SCORE_KEY[category]];
}

/* ------------------------------------------------------------------ */
/* Sorting                                                             */
/* ------------------------------------------------------------------ */

export type SortKey = "rank" | "model" | "trapScore" | "falsePositiveRate" | "cost" | "latency";
export type SortDir = "asc" | "desc";

export const SORT_COLUMNS: { key: SortKey; label: string }[] = [
  { key: "rank", label: "Rank" },
  { key: "model", label: "Model & Provider" },
  { key: "trapScore", label: "Trap Score" },
  { key: "falsePositiveRate", label: "False Positive" },
  { key: "cost", label: "Cost / 1M Tokens" },
  { key: "latency", label: "Median Latency" },
];

/** Direction a column sorts in when first clicked: best values first. */
export const DEFAULT_DIR: Record<SortKey, SortDir> = {
  rank: "asc",
  model: "asc",
  trapScore: "desc",
  falsePositiveRate: "asc",
  cost: "asc",
  latency: "asc",
};

export interface RankedRow {
  model: LeaderboardModel;
  rank: number;
  score: number;
}

/**
 * Ranks every model by its score in the active category (ties share a rank),
 * then applies the search query. Ranks don't change when searching.
 */
export function rankModels(
  models: LeaderboardModel[],
  category: CategoryFilter,
  query: string,
): RankedRow[] {
  const byScore = models
    .map((model) => ({ model, score: scoreFor(model, category) }))
    .sort((a, b) => b.score - a.score || a.model.name.localeCompare(b.model.name));

  const ranked: RankedRow[] = [];
  byScore.forEach((row, i) => {
    const prev = ranked[i - 1];
    const rank = prev && prev.score === row.score ? prev.rank : i + 1;
    ranked.push({ ...row, rank });
  });

  const q = query.trim().toLowerCase();
  if (!q) return ranked;
  return ranked.filter(({ model }) =>
    [model.name, model.provider, model.id].some((v) => v.toLowerCase().includes(q)),
  );
}

export function sortRows(rows: RankedRow[], key: SortKey, dir: SortDir): RankedRow[] {
  const value = (r: RankedRow): number | string => {
    switch (key) {
      case "rank":
        return r.rank;
      case "model":
        return r.model.name.toLowerCase();
      case "trapScore":
        return r.score;
      case "falsePositiveRate":
        return r.model.falsePositiveRate;
      case "cost":
        return r.model.costPer1MTokens;
      case "latency":
        return r.model.medianLatencyMs;
    }
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    const cmp = typeof va === "string" ? va.localeCompare(vb as string) : va - (vb as number);
    // Stable tie-break on rank so equal values keep leaderboard order.
    return cmp * sign || a.rank - b.rank;
  });
}

/* ------------------------------------------------------------------ */
/* URL state                                                           */
/* ------------------------------------------------------------------ */

export interface LeaderboardState {
  category: CategoryFilter;
  query: string;
  sort: SortKey;
  dir: SortDir;
  modelId: string | null;
}

export const DEFAULT_STATE: LeaderboardState = {
  category: "all",
  query: "",
  sort: "rank",
  dir: "asc",
  modelId: null,
};

const isCategory = (v: string | null): v is CategoryFilter =>
  CATEGORY_FILTERS.some((c) => c.id === v);
const isSortKey = (v: string | null): v is SortKey => SORT_COLUMNS.some((c) => c.key === v);

/** Reads state from query params, ignoring anything unknown or malformed. */
export function stateFromParams(params: { get(name: string): string | null }): LeaderboardState {
  const category = params.get("category");
  const sort = params.get("sort");
  const dir = params.get("dir");
  const validSort = isSortKey(sort) ? sort : DEFAULT_STATE.sort;
  return {
    category: isCategory(category) ? category : DEFAULT_STATE.category,
    query: (params.get("q") ?? "").slice(0, 100),
    sort: validSort,
    dir: dir === "asc" || dir === "desc" ? dir : DEFAULT_DIR[validSort],
    modelId: params.get("model") || null,
  };
}

/** Writes only non-default values, so a plain /leaderboard stays clean. */
export function paramsFromState(state: LeaderboardState): URLSearchParams {
  const p = new URLSearchParams();
  if (state.category !== DEFAULT_STATE.category) p.set("category", state.category);
  if (state.query.trim()) p.set("q", state.query.trim());
  if (state.sort !== DEFAULT_STATE.sort || state.dir !== DEFAULT_DIR[state.sort]) {
    p.set("sort", state.sort);
    p.set("dir", state.dir);
  }
  if (state.modelId) p.set("model", state.modelId);
  return p;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

export const formatPercent = (v: number) => `${v.toFixed(1)}%`;

export const formatCost = (usd: number) =>
  `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatLatency = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;

/** Absolute UTC timestamp; identical on server and client, so safe to prerender. */
export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
  return `${date}, ${time} UTC`;
}

/** "3 hours ago" style text. Call on the client only; it depends on the clock. */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const days = Math.floor(h / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
