/**
 * The Smart Router's model ranker: scores every model in the catalogue for a
 * job and a set of priorities, and says why in plain words.
 *
 * Behind POST /api/v1/router/recommend, and the gateway uses the same scores
 * to run a key's saved stack. Quality comes from the benchmark results
 * OpenRouter publishes; models without any get a cautious estimate.
 */
import type { CatalogueModel, ComplexityTierId, ListedModel, TriageTier } from "@/types/triage";
import {
  FILTERS,
  formatContext,
  formatModelPrice,
  formatTokens,
  JOBS,
  type FilterId,
  type JobId,
  type PresetJob,
  type QualityBadge,
  type RankedModel,
  type SpeedBadge,
} from "@/lib/smart-router";
import { FAST_NAME, NOT_CHAT, type Catalogue, type ModelTraits } from "@/server/models";

export const LONG_CONTEXT_TOKENS = 128_000;
const DAY_MS = 86_400_000;
/** Models about to be switched off aren't worth building on. */
const EXPIRES_SOON_MS = 30 * DAY_MS;
/** Made for one narrow task, or only open to approved accounts. */
const NOT_GENERAL = /^scaledown\/|^inference-net\/|\/hy-mt|-cyber\b|decision|-legal\b/i;
const MEDIA = ["image", "audio", "video"];
const MEDIA_JOBS: PresetJob[] = ["image", "music", "video"];

const clamp = (n: number) => Math.min(1, Math.max(0, n));

interface Candidate {
  model: CatalogueModel;
  traits: ModelTraits;
}

const makesMedia = (t: ModelTraits) => t.output.some((o) => MEDIA.includes(o));

/** Models an app can call through the gateway, one entry each. */
function candidates({ models, traits, source }: Catalogue, now: number): Candidate[] {
  return models.flatMap((model) => {
    const t = traits.get(model.id)!;
    const { pricing } = model;
    const usable =
      t.chat &&
      !NOT_CHAT.test(model.id) &&
      !NOT_GENERAL.test(model.id) &&
      // Other routers have no price of their own. Ours is the one choosing here.
      model.providerId !== "openrouter" &&
      (pricing.blendedPer1M !== null || t.perRequest > 0) &&
      (t.expiresAt === null || t.expiresAt > now + EXPIRES_SOON_MS) &&
      // "~…-latest" and ":tee" are second names for models already in the list.
      (source === "built-in" || (!model.id.startsWith("~") && !model.id.endsWith(":tee")));
    return usable ? [{ model, traits: t }] : [];
  });
}

/* ------------------------------------------------------------------ */
/* What does the user want?                                            */
/* ------------------------------------------------------------------ */

const JOB_WORDS: Record<PresetJob, RegExp> = {
  coding: /\b(cod(e|es|ing)|program(s|ming)?|apps?|websites?|web|landing pages?|debug\w*|bugs?|software|frontend|backend|solidity|smart contracts?|scripts?|refactor\w*|games?|sql|typescript|python)\b/gi,
  trading: /\b(trad(e|es|er|ers|ing)|crypto\w*|tokens?|defi|solana|ethereum|bitcoin|btc|eth|sol|charts?|portfolios?|markets?|financ\w*|stocks?|swaps?|arbitrage|wallets?|on-?chain|memecoins?|yield|airdrops?)\b/gi,
  writing: /\b(writ(e|es|er|ing)|blogs?|essays?|articles?|copy(writing)?|stor(y|ies)|research\w*|newsletters?|summar\w*|translat\w*|emails?|tweets?|threads?|books?|novels?|content|seo|reports?|posts?)\b/gi,
  music: /\b(music\w*|songs?|audio|beats?|melod(y|ies)|podcasts?|voices?|voiceovers?|sounds?|soundtracks?|lyrics|transcri\w*|jingles?|speech)\b/gi,
  image: /\b(images?|photos?|pictures?|pics?|logos?|art(work)?|illustrations?|drawings?|posters?|memes?|nfts?|thumbnails?|avatars?|icons?|sprites?|banners?|graphics?)\b/gi,
  video: /\b(videos?|clips?|reels?|tiktoks?|animations?|films?|movies?|footage|trailers?)\b/gi,
  agents: /\b(agents?|agentic|bots?|chatbots?|automat\w*|workflows?|assistants?|autonomous\w*|mcp|scrap(e|er|ing))\b/gi,
};

/** The jobs a description talks about: the most mentioned first, then the first mentioned. */
export function jobsIn(text: string): PresetJob[] {
  return JOBS.map(({ id }) => {
    const hits = [...text.matchAll(JOB_WORDS[id])];
    return { id, count: hits.length, at: hits[0]?.index ?? 0 };
  })
    .filter((j) => j.count > 0)
    .sort((a, b) => b.count - a.count || a.at - b.at)
    .map((j) => j.id);
}

const STOPWORDS = new Set(
  "about after also and any app are best build building can create for from generate generating get good have into like make making model models need our some that the their them this tool use user users using want when will with work you your".split(" "),
);

function keywords(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z0-9][a-z0-9.-]{2,}/g) ?? [];
  return [...new Set(words)].filter((w) => !STOPWORDS.has(w)).slice(0, 20);
}

interface Wish {
  /** Most important first. Empty means any general-purpose model will do. */
  jobs: PresetJob[];
  words: string[];
  filters: Set<FilterId>;
}

function wishFor(job: JobId | null, customPrompt: string | null, filters: FilterId[]): Wish {
  const text = customPrompt ?? "";
  const described = jobsIn(text);
  const preset = job && job !== "custom" ? job : null;
  return {
    jobs: preset ? [preset, ...described.filter((j) => j !== preset)] : described,
    words: keywords(text),
    filters: new Set(filters),
  };
}

/* ------------------------------------------------------------------ */
/* How well does a model fit?                                          */
/* ------------------------------------------------------------------ */

const NAME_HINT: Partial<Record<PresetJob, RegExp>> = {
  coding: /cod(e|er|ing|estral)\b|\bdevstral|software engineer/i,
  writing: /\b(writing|creative|prose|research|long-form)\b/i,
  music: /\b(music|songs?)\b/i,
};

/** 0–1. 0 means it can't do the job at all. */
function jobFit({ model, traits: t }: Candidate, job: PresetJob): number {
  const hint = NAME_HINT[job]?.test(`${model.id} ${t.description}`) ? 1 : 0;
  switch (job) {
    case "image":
      return t.output.includes("image") ? 1 : t.input.includes("image") && !makesMedia(t) ? 0.35 : 0;
    case "video":
      return t.output.includes("video") ? 1 : t.input.includes("video") && !makesMedia(t) ? 0.55 : 0;
    case "music":
      return t.output.includes("audio") ? 0.8 + 0.2 * hint : t.input.includes("audio") && !makesMedia(t) ? 0.45 : 0;
  }
  if (makesMedia(t)) return 0;
  switch (job) {
    case "coding":
      if (!t.tools && !t.reasoning && !hint && !t.scores.coding) return 0;
      return 0.55 + 0.15 * +t.tools + 0.1 * +t.reasoning + 0.2 * hint;
    case "trading":
      return t.tools || t.reasoning ? 0.6 + 0.2 * +t.tools + 0.2 * +t.reasoning : 0;
    case "agents":
      return t.tools ? 0.7 + 0.15 * +t.structured + 0.15 * +t.reasoning : 0;
    case "writing":
      return 0.85 + 0.15 * hint;
  }
}

function fitFor(c: Candidate, { jobs, words }: Wish): number {
  let fit = makesMedia(c.traits) ? 0 : 0.85;
  if (jobs.length) {
    // The main job counts double; being able to do only a side job still counts a little.
    const fits = jobs.slice(0, 3).map((j) => jobFit(c, j));
    const weights = fits.map((_, i) => (i ? 1 : 3));
    fit = fits.reduce((sum, f, i) => sum + f * weights[i], 0) / weights.reduce((a, b) => a + b, 0);
    // A model that can't do the main job never outranks one that can.
    if (!fits[0]) fit *= 0.5;
  }
  if (!fit || !words.length) return fit;
  const name = `${c.model.id} ${c.model.name} ${c.model.provider}`.toLowerCase();
  const about = c.traits.description.toLowerCase();
  const bonus = words.reduce((sum, w) => sum + (name.includes(w) ? 0.25 : about.includes(w) ? 0.06 : 0), 0);
  return clamp(fit + Math.min(0.3, bonus));
}

const isFree = ({ model, traits }: Candidate) => model.pricing.blendedPer1M === 0 && !traits.perRequest;

/** Filters that are plain facts. The others only change what counts most. */
function passes(c: Candidate, filters: Set<FilterId>): boolean {
  const { model, traits: t } = c;
  if (filters.has("free") && !isFree(c)) return false;
  if (filters.has("long_context") && (model.contextLength ?? 0) < LONG_CONTEXT_TOKENS) return false;
  if (filters.has("high_quality_visuals") && !seesOrMakesVisuals(t)) return false;
  return true;
}
const seesOrMakesVisuals = (t: ModelTraits) => [...t.input, ...t.output].some((m) => m === "image" || m === "video");

/* ------------------------------------------------------------------ */
/* Parts of the score, all 0–1                                         */
/* ------------------------------------------------------------------ */

/** The best result of each benchmark, so scores stay on one scale as models improve. */
type Best = Record<"overall" | "coding" | "finance", number>;

function bestScores({ traits }: Catalogue): Best {
  const best = { overall: 1, coding: 1, finance: 1 };
  for (const t of traits.values()) {
    for (const k of ["overall", "coding", "finance"] as const) best[k] = Math.max(best[k], t.scores[k] ?? 0);
  }
  return best;
}

const fromElo = (elo: number) => clamp((elo - 900) / 640);
const mean = (values: number[]): number | null => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** 1 for free, about 0.5 at $1, near 0 at $30 per 1M tokens. */
function priceScore({ model, traits }: Candidate): number {
  // A charge per request is compared as if a request used 20,000 tokens.
  const usd = model.pricing.blendedPer1M ?? traits.perRequest * 50;
  return clamp(1 - Math.log10(1 + usd * 20) / Math.log10(601));
}

const recency = (t: ModelTraits, now: number) => (t.createdAt === null ? 0.5 : clamp(1 - (now - t.createdAt) / (540 * DAY_MS)));

type Benchmark = keyof ModelTraits["scores"];

interface Quality {
  value: number;
  /** False when no benchmark covers it and `value` is an estimate. */
  measured: boolean;
  /** The benchmarks behind `value`. Empty when it is only a guess from price and age. */
  from: Benchmark[];
}

/** The benchmarks that say how good a model is at a job. */
function benchmarksFor(t: ModelTraits, job: PresetJob | undefined): Benchmark[] {
  if (makesMedia(t)) return ["imageElo"];
  if (job === "coding") return ["coding", "codeElo", "overall"];
  if (job === "trading") return ["finance", "overall"];
  if (job === "agents") return ["overall", "coding"];
  return ["overall"];
}

function quality(c: Candidate, job: PresetJob | undefined, best: Best, now: number): Quality {
  const { scores } = c.traits;
  const from = benchmarksFor(c.traits, job).filter((b) => scores[b] !== undefined);
  const value = mean(from.map((b) => (b === "codeElo" || b === "imageElo" ? fromElo(scores[b]!) : scores[b]! / best[b])));
  if (value !== null) return { value, measured: true, from };
  // Newer and pricier models tend to be stronger. Kept low, so that a proven model wins.
  const guess = 0.15 + 0.3 * (1 - priceScore(c)) + 0.2 * recency(c.traits, now);
  const codeElo = scores.codeElo === undefined ? 0 : fromElo(scores.codeElo) * 0.85;
  return codeElo > guess ? { value: codeElo, measured: false, from: ["codeElo"] } : { value: guess, measured: false, from: [] };
}

const speedOf = ({ model, traits }: Candidate): SpeedBadge =>
  FAST_NAME.test(model.id) ? "Fast" : traits.reasoning ? "Deep thinking" : "Balanced";
const SPEED_SCORE: Record<SpeedBadge, number> = { Fast: 1, Balanced: 0.5, "Deep thinking": 0.2 };

function qualityBadge({ value, measured }: Quality): QualityBadge {
  if (value >= 0.75 && measured) return "Flagship";
  if (value >= 0.5) return "Strong";
  return value >= 0.3 ? "Solid" : "Basic";
}

interface Weights {
  quality: number;
  price: number;
  speed: number;
  recency: number;
  context: number;
  visuals: number;
}

function weightsFor(filters: Set<FilterId>, tier?: ComplexityTierId): Weights {
  const w: Weights = { quality: 3, price: 1.5, speed: 0.4, recency: 0.6, context: 0.2, visuals: 0 };
  if (filters.has("cheaper")) w.price += 7;
  if (filters.has("faster")) w.speed += 5;
  if (filters.has("highest_quality")) {
    w.quality += 8;
    if (!filters.has("cheaper")) w.price = 0.2;
  }
  if (filters.has("high_quality_visuals")) {
    w.quality += 1;
    w.visuals += 3;
  }
  if (filters.has("long_context")) w.context += 2;
  // Simple prompts don't need the strongest model; hard and risky ones do.
  if (tier === "trivial") w.price += 2;
  if (tier === "complex" || tier === "critical") w.quality += 3;
  return w;
}

interface Scored extends Candidate {
  fit: number;
  quality: Quality;
  speed: SpeedBadge;
  score: number;
}

function scoreAll(list: Candidate[], wish: Wish, best: Best, now: number, tier?: ComplexityTierId): Scored[] {
  const w = weightsFor(wish.filters, tier);
  const total = Object.values(w).reduce((a: number, b: number) => a + b, 0);
  return list.map((c) => {
    const t = c.traits;
    const fit = fitFor(c, wish);
    const q = quality(c, wish.jobs[0], best, now);
    const speed = speedOf(c);
    const visuals = t.output.some((o) => o === "image" || o === "video") ? 1 : t.input.includes("video") ? 0.8 : t.input.includes("image") ? 0.6 : 0;
    const sum =
      w.quality * q.value +
      w.price * priceScore(c) +
      w.speed * SPEED_SCORE[speed] +
      w.recency * recency(t, now) +
      w.context * clamp(Math.log2(Math.max(1, (c.model.contextLength ?? 0) / 16_000)) / 6) +
      w.visuals * visuals;
    return { ...c, fit, quality: q, speed, score: (0.25 + 0.75 * fit) * (sum / total) };
  });
}

/** Highest score first. Ids break ties, so the order never changes by itself. */
const byScore = (a: Scored, b: Scored) => b.score - a.score || (a.model.id < b.model.id ? -1 : 1);

/* ------------------------------------------------------------------ */
/* Why                                                                 */
/* ------------------------------------------------------------------ */

const QUALITY_FOR: Record<PresetJob | "any", string> = {
  coding: "for code",
  trading: "for finance and analysis",
  writing: "for writing and research",
  agents: "for agent work",
  music: "overall",
  image: "overall",
  video: "overall",
  any: "overall",
};

function explain(s: Scored, wish: Wish): string {
  const { model, traits: t, quality: q } = s;
  const job = wish.jobs[0];
  const bits: string[] = [];
  const media = makesMedia(t);

  if (t.output.includes("video")) bits.push("generates and edits video");
  else if (t.output.includes("image")) bits.push("generates and edits images");
  else if (t.output.includes("audio")) bits.push(NAME_HINT.music!.test(t.description) ? "composes music" : "answers with speech");
  else if (job === "video" && t.input.includes("video")) bits.push("watches video to plan, review or caption it");
  else if (job === "image" && t.input.includes("image")) bits.push("understands images, but doesn't make them");
  else if (job === "music" && t.input.includes("audio")) bits.push("listens to audio to transcribe or review it");

  const badge = qualityBadge(q);
  if (q.measured && badge === "Flagship") bits.push(media ? "top image ratings" : `top benchmark scores ${QUALITY_FOR[job ?? "any"]}`);
  else if (q.measured && badge === "Strong") bits.push(media ? "strong image ratings" : `strong benchmark scores ${QUALITY_FOR[job ?? "any"]}`);

  const price = model.pricing.blendedPer1M;
  if (price === 0 && !t.perRequest) bits.push("free to run");
  else if (price !== null && (price <= 0.5 || wish.filters.has("cheaper"))) bits.push(`${price <= 1 ? "only " : ""}${formatModelPrice({ pricePerMillion: price, pricePerRequest: null })}`);
  else if (t.perRequest) bits.push(formatModelPrice({ pricePerMillion: null, pricePerRequest: t.perRequest }));
  if (s.speed === "Fast") bits.push("quick replies");
  if (wish.filters.has("high_quality_visuals") && !media && bits.length < 3) bits.push(t.input.includes("video") ? "reads images and video" : "reads images");
  if ((wish.filters.has("long_context") || (model.contextLength ?? 0) >= 1_000_000) && model.contextLength) bits.push(formatContext(model.contextLength)!);
  if (t.tools && (job === "agents" || bits.length < 2)) bits.push("can use tools");
  if (!bits.length) bits.push("general-purpose model");

  const text = bits.slice(0, 3).join(", ");
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

/* ------------------------------------------------------------------ */
/* "Why this model?"                                                   */
/* ------------------------------------------------------------------ */

/** Enough decimals to be exact: $3.00, but $0.075. */
const exactUsd = (n: number) => `$${n.toFixed(Math.max(2, String(Number(n.toFixed(4))).split(".")[1]?.length ?? 0))}`;
const LIST = new Intl.ListFormat("en-US");
const quoted = (labels: string[]) => LIST.format(labels.map((l) => `“${l}”`));
const jobLabel = (job: PresetJob) => JOBS.find((j) => j.id === job)!.label;

/** What jobFit() saw in a model for a job, in words. */
function fitDetails({ model, traits: t }: Candidate, job: PresetJob): string {
  switch (job) {
    case "image":
      return t.output.includes("image") ? "makes images" : "reads images, but doesn’t make them";
    case "video":
      return t.output.includes("video") ? "makes video" : "watches video, but doesn’t make it";
  }
  const bits: string[] = [];
  if (job === "music") bits.push(t.output.includes("audio") ? "makes audio" : "listens to audio, but doesn’t make it");
  else if (job !== "writing") {
    if (t.tools) bits.push("can use tools");
    if (t.structured && job === "agents") bits.push("gives structured answers");
    if (t.reasoning) bits.push("reasons step by step");
  }
  const hinted = NAME_HINT[job]?.test(`${model.id} ${t.description}`) && (job !== "music" || t.output.includes("audio"));
  if (hinted) bits.push(`${job === "coding" ? "code" : job === "music" ? "music" : "writing or research"} is in its description`);
  return bits.join(", ");
}

/** How well it does what the user is building: the part that scales the whole score. */
function fitReasons(s: Scored, wish: Wish, job: JobId | null): string[] {
  const out = wish.jobs.slice(0, 3).map((j, i) => {
    const fit = jobFit(s, j);
    const what = `${i === 0 && job === j ? "your job" : "your description"}: ${jobLabel(j)}`;
    if (!fit) return `Doesn’t match ${what}`;
    const details = fitDetails(s, j);
    return `${fit >= GOOD_FIT ? "Matches" : "Partly matches"} ${what}${details && ` (${details})`}`;
  });
  // Words only count while there is room left for a better fit.
  if (wish.words.length && s.fit > fitFor(s, { ...wish, words: [] })) {
    const listing = `${s.model.id} ${s.model.name} ${s.model.provider} ${s.traits.description}`.toLowerCase();
    out.push(`Its listing mentions ${quoted(wish.words.filter((w) => listing.includes(w)).slice(0, 3))}`);
  }
  return out;
}

const BENCHMARK_NAMES: Record<Benchmark, string> = {
  overall: "Artificial Analysis overall",
  coding: "Artificial Analysis coding",
  finance: "Artificial Analysis finance",
  codeElo: "Design Arena code rating",
  imageElo: "Design Arena image rating",
};

function qualityReason({ quality: q, traits }: Scored): string {
  if (!q.from.length) return "Quality: no benchmark results yet, so it gets a cautious estimate from its price and age";
  const results = q.from.map((b) => `${BENCHMARK_NAMES[b]} ${Math.round(traits.scores[b]! * 10) / 10}`).join(", ");
  return `Benchmarks: ${results}${q.measured ? "" : " (counts for less, as it has no other results)"}`;
}

function priceReason(s: Scored, samplePrices: boolean): string {
  const { inputPer1M, outputPer1M, blendedPer1M } = s.model.pricing;
  if (samplePrices) return "Price: the live price is unavailable right now, so a sample price was used";
  if (isFree(s)) return "Free model";
  if (blendedPer1M === null) return `Price: ${exactUsd(s.traits.perRequest)} / request`;
  if (inputPer1M === null || outputPer1M === null) return `Price: ${exactUsd(blendedPer1M)} / 1M tokens`;
  return `Price: ${exactUsd(inputPer1M)} / 1M input tokens, ${exactUsd(outputPer1M)} / 1M output tokens`;
}

const SPEED_REASON: Record<SpeedBadge, string> = {
  Fast: "Speed type: Fast, going by its name (not a speed test)",
  Balanced: "Speed type: Balanced (not named as a fast model, and doesn’t reason step by step)",
  "Deep thinking": "Speed type: Deep thinking (reasons step by step, which usually takes longer)",
};

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Explains every place in a ranking with the same weights and values that made it. `scored` is best first. */
function reasonsFor(scored: Scored[], wish: Wish, job: JobId | null, samplePrices: boolean): string[][] {
  const w = weightsFor(wish.filters);
  const count = scored.length;
  const chosen = FILTERS.filter((f) => wish.filters.has(f.id)).map((f) => f.label);
  const goal = `${wish.jobs.length ? ` for ${jobLabel(wish.jobs[0])}` : ""}${
    chosen.length ? ` with your ${quoted(chosen)} ${chosen.length > 1 ? "priorities" : "priority"}` : ""
  }`;
  /** A model's place on one part of the score, e.g. " (#2 of 40 on price)". */
  const placeOn = (part: string, value: (s: Scored) => number) => {
    const places = new Map<number, { place: number; shared: boolean }>();
    const sorted = scored.map(value).sort((a, b) => b - a);
    sorted.forEach((v, i) => places.set(v, { place: places.get(v)?.place ?? i + 1, shared: places.has(v) }));
    return (s: Scored) => {
      const { place, shared } = places.get(value(s))!;
      return ` (${shared ? "tied " : ""}#${place} of ${count} on ${part})`;
    };
  };
  const pricePlace = wish.filters.has("cheaper") && !samplePrices ? placeOn("price", priceScore) : () => "";
  const qualityPlace = wish.filters.has("highest_quality") ? placeOn("quality", (s) => s.quality.value) : () => "";

  return scored.map((s, i) => {
    const { model, traits: t } = s;
    const factors: [weight: number, text: string | null][] = [
      [w.quality, qualityReason(s) + qualityPlace(s)],
      [w.price, priceReason(s, samplePrices) + pricePlace(s)],
      [w.visuals, `Visuals: ${t.output.some((o) => o === "image" || o === "video") ? "makes images or video" : t.input.includes("video") ? "reads video" : "reads images"}`],
      [w.speed, SPEED_REASON[s.speed]],
      [w.recency, t.createdAt === null ? null : `Listed since ${MONTH.format(t.createdAt)} (newer models score higher)`],
      [w.context, model.contextLength ? `Context: ${formatTokens(model.contextLength)} tokens` : null],
    ];
    return [
      `Ranked #${i + 1} of ${count}${goal}`,
      ...fitReasons(s, wish, job),
      ...factors.filter(([weight]) => weight > 0).sort(([a], [b]) => b - a).flatMap(([, text]) => text ?? []),
    ];
  });
}

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

export interface RankInput {
  job: JobId | null;
  customPrompt: string | null;
  filters: FilterId[];
}

export interface Ranking {
  rankedModels: RankedModel[];
  preselectedModelIds: string[];
}

/** Every model that fits, best first. */
function scoredFor(catalogue: Catalogue, { job, customPrompt, filters }: RankInput, now: number): { wish: Wish; scored: Scored[] } {
  const wish = wishFor(job, customPrompt, filters);
  const eligible = candidates(catalogue, now).filter((c) => passes(c, wish.filters));
  const scored = scoreAll(eligible, wish, bestScores(catalogue), now)
    .filter((s) => s.fit > 0)
    .sort(byScore);
  return { wish, scored };
}

export function rankModels(catalogue: Catalogue, input: RankInput, now = Date.now()): Ranking {
  const { wish, scored } = scoredFor(catalogue, input, now);
  const top = scored[0]?.score || 1;
  const reasons = reasonsFor(scored, wish, input.job, catalogue.source === "built-in");

  return {
    rankedModels: scored.map((s, i) => ({
      rank: i + 1,
      id: s.model.id,
      name: s.model.name.replace(/\s*\(free\)$/i, ""),
      provider: s.model.provider,
      pricePerMillion: s.model.pricing.blendedPer1M,
      pricePerRequest: s.traits.perRequest || null,
      contextLength: s.model.contextLength,
      speedBadge: s.speed,
      qualityBadge: qualityBadge(s.quality),
      matchScore: Math.round((s.score / top) * 100),
      why: explain(s, wish),
      reasons: reasons[i],
    })),
    preselectedModelIds: preselect(scored),
  };
}

/** A fit below this only helps with a job from the side, like reading images for an image job. */
const GOOD_FIT = 0.6;

/** The catalogue as GET /api/v1/models shows it, each model with its Triage routing fields. */
export function listModels(catalogue: Catalogue, now = Date.now()): ListedModel[] {
  const best = bestScores(catalogue);
  const routable = new Set(candidates(catalogue, now).map((c) => c.model.id));
  return catalogue.models
    // The upstream's own routers aren't models.
    .filter((m) => m.providerId !== "openrouter")
    .map((model) => {
      const c = { model, traits: catalogue.traits.get(model.id)! };
      return {
        ...model,
        triage_tier: qualityBadge(quality(c, undefined, best, now)).toLowerCase() as TriageTier,
        free_tier: isFree(c),
        job_tags: routable.has(model.id) ? JOBS.map((j) => j.id).filter((job) => jobFit(c, job) >= GOOD_FIT) : [],
      };
    });
}

const PRESELECT_MAX = 5;
const PRESELECT_MIN = 3;

/**
 * The #1 model, then the next best from different companies, so that one
 * provider's outage doesn't stop the whole stack. Always models that do the job
 * as well as #1 does: an image stack isn't filled up with ones that can't draw.
 */
function preselect(scored: Scored[]): string[] {
  if (!scored.length) return [];
  const pool = scored.filter((s) => s.fit >= scored[0].fit * 0.7 && s.score >= scored[0].score * 0.6);
  const picked = new Set<Scored>();
  const base = (s: Scored) => s.model.id.split(":")[0];
  const add = (list: Scored[], perCompany: number, max: number) => {
    for (const s of list) {
      if (picked.size >= max) return;
      const others = [...picked];
      if (others.some((p) => base(p) === base(s))) continue;
      if (others.filter((p) => p.model.providerId === s.model.providerId).length < perCompany) picked.add(s);
    }
  };
  add(pool, 1, PRESELECT_MAX);
  add(pool, 2, PRESELECT_MIN);
  add(pool, PRESELECT_MIN, PRESELECT_MIN);
  add(scored, PRESELECT_MIN, PRESELECT_MIN);
  return scored.filter((s) => picked.has(s)).map((s) => s.model.id);
}

/* ------------------------------------------------------------------ */
/* For the gateway                                                     */
/* ------------------------------------------------------------------ */

/** What one request needs from a model. */
export interface RequestNeeds {
  prompt: string;
  tier: ComplexityTierId;
  tools: boolean;
  images: boolean;
  /** Rough size of the messages. */
  tokens: number;
}

export const canServe = (c: Candidate, n: RequestNeeds) =>
  (!n.tools || c.traits.tools) &&
  (!n.images || c.traits.input.includes("image")) &&
  (c.model.contextLength === null || c.model.contextLength > n.tokens);

/** "Make … a logo", but not "write a video script" or "make a logo brief". */
const asksFor = (verbs: string, things: string) =>
  new RegExp(`\\b(${verbs})\\b[^.?!\\n]{0,60}?\\b(${things})\\b(?!\\s+(script|idea|title|plan|outline|prompt|brief|description|caption|player|component|app|editor))`, "i");
const MEDIA_ASKS: [PresetJob, RegExp][] = [
  ["video", asksFor("generate|create|make|render|produce|animate|edit", "videos?|clips?|animations?|trailers?")],
  ["music", asksFor("generate|create|make|compose|produce", "songs?|music|beats?|melod(?:y|ies)|soundtracks?|jingles?")],
  ["image", asksFor("draw|paint|sketch|illustrate|generate|create|make|design|render|edit", "images?|pictures?|photos?|logos?|illustrations?|posters?|icons?|avatars?|thumbnails?|banners?|artwork")],
];
const TEXT_ASKS: [PresetJob, RegExp][] = [
  ["coding", /```|\b(function|debug|refactor|typescript|javascript|python|solidity|sql|regex|stack trace|compile[sd]?|unit tests?|code)\b/i],
  ["writing", /^\s*(please\s+)?(can you\s+|could you\s+)?(write|rewrite|draft|proofread|summari[sz]e|translate)\b/i],
];

/** The kind of work one prompt clearly asks for, or null to go by the key's job. */
export function promptJob(prompt: string): PresetJob | null {
  return [...MEDIA_ASKS, ...TEXT_ASKS].find(([, re]) => re.test(prompt))?.[0] ?? null;
}

/**
 * Every model of a user's own stack, the best for this prompt first. Models the
 * catalogue doesn't list go last: they may have been retired.
 */
export function orderStack(catalogue: Catalogue, ids: string[], input: RankInput, needs: RequestNeeds, now = Date.now()): string[] {
  const wish = wishFor(input.job, input.customPrompt, input.filters);
  const asked = promptJob(needs.prompt);
  // On an image, music or video key, a word like "code" in the prompt is part of the picture.
  const keepsJob = asked === "coding" && MEDIA_JOBS.includes(wish.jobs[0]);
  if (asked && !keepsJob) wish.jobs = [asked];

  const byId = new Map(catalogue.models.map((m) => [m.id, m]));
  const listed = ids.flatMap((id) => {
    const model = byId.get(id);
    return model ? [{ model, traits: catalogue.traits.get(id)! }] : [];
  });
  const ordered = scoreAll(listed, wish, bestScores(catalogue), now, needs.tier)
    .sort((a, b) => +canServe(b, needs) - +canServe(a, needs) || byScore(a, b))
    .map((s) => s.model.id);
  return [...ordered, ...ids.filter((id) => !byId.has(id))];
}

/** Auto Route: the best models for a key's job and filters, leaving out ones that can't take this request. */
export function autoPicks(catalogue: Catalogue, input: RankInput, needs: RequestNeeds): string[] {
  const able = catalogue.models.filter((model) => canServe({ model, traits: catalogue.traits.get(model.id)! }, needs));
  return preselect(scoredFor({ ...catalogue, models: able }, input, Date.now()).scored);
}
