/** The model ranker, the stack saved with each key, and how the gateway runs it. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as complete } from "@/app/api/v1/chat/completions/route";
import { DELETE as revokeKey, GET as getKey, PATCH as patchKey } from "@/app/api/v1/keys/[id]/route";
import { GET as listKeys, POST as createKey } from "@/app/api/v1/keys/route";
import { POST as recommend } from "@/app/api/v1/router/recommend/route";
import type { RecommendResponse } from "@/lib/smart-router";
import { resetCounters } from "@/server/counters";
import { resetCatalogue } from "@/server/models";
import { promptJob } from "@/server/ranker";
import { get, json, mintKey, post, signedIn, wallet } from "./helpers";

/* ------------------------------------------------------------------ */
/* A small catalogue with one model of each kind                       */
/* ------------------------------------------------------------------ */

interface Spec {
  price?: number;
  perRequest?: number;
  ctx?: number;
  input?: string[];
  output?: string[];
  params?: string[];
  iq?: number;
  about?: string;
  expires?: string;
  endpoints?: string[];
}
const ALL = ["tools", "reasoning", "structured_outputs"];
const CHAT = "/api/v1/chat/completions";
const model = (id: string, { price = 1, perRequest, ctx = 200_000, input = ["text"], output = ["text"], params = ALL, iq, about = "A model.", expires, endpoints = [CHAT] }: Spec = {}) => ({
  id,
  name: `${id.split("/")[0]}: ${id.split("/")[1]}`,
  description: about,
  created: Math.floor(Date.now() / 1000) - 30 * 86_400,
  context_length: ctx,
  architecture: { input_modalities: input, output_modalities: output },
  pricing: { prompt: String(price / 1e6), completion: String(price / 1e6), ...(perRequest ? { request: String(perRequest) } : {}) },
  supported_parameters: params,
  endpoints,
  expiration_date: expires ?? null,
  benchmarks: iq ? { artificial_analysis: { intelligence_index: iq, coding_agent_index: iq, finance_and_accounting_index: iq } } : null,
});
const CATALOGUE = [
  model("lab-a/genius", { price: 20, iq: 60, ctx: 1_000_000, input: ["text", "image"] }),
  model("lab-b/flagship", { price: 10, iq: 55 }),
  model("lab-c/swift-flash", { price: 0.3, iq: 35, ctx: 1_000_000 }),
  model("lab-d/tiny-mini", { price: 0.02, iq: 12, ctx: 32_000 }),
  model("lab-e/steady", { price: 2, iq: 40, ctx: 64_000 }),
  model("lab-f/gift:free", { price: 0, iq: 25 }),
  model("lab-g/plain", { price: 0.5, params: [] }),
  model("lab-h/painter", { price: 4, input: ["text", "image"], output: ["text", "image"] }),
  model("lab-i/filmmaker", { price: 5, input: ["text", "video"], output: ["text", "video"], about: "Video generation and editing model." }),
  model("lab-j/watcher", { price: 1, iq: 30, input: ["text", "image", "video"] }),
  model("lab-k/composer", { price: 0, perRequest: 0.1, output: ["text", "audio"], params: [], about: "A music generation model." }),
  model("lab-l/listener", { price: 1, input: ["text", "audio"] }),
  model("lab-a/genius:batch", { price: 10, iq: 60, endpoints: ["/api/v1/batches"] }),
  model("lab-m/leaving", { price: 1, iq: 60, expires: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) }),
  model("lab-n/guard", { price: 0.01 }),
  { ...model("openrouter/auto"), pricing: { prompt: "-1", completion: "-1" } },
  model("~lab-a/genius-latest", { price: 20, iq: 60 }),
];

const reply = (id: string) =>
  json({ model: id, choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.001 } });

type Body = { model: string } & Record<string, unknown>;
/** Fakes OpenRouter. Returns every body sent to a model. */
function openRouter(answer: (body: Body) => Response = (b) => reply(b.model)) {
  const sent: Body[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "https://openrouter.ai/api/v1/models") return json({ data: CATALOGUE });
    if (url !== "https://openrouter.ai/api/v1/chat/completions") throw new Error(`Unexpected request: ${url}`);
    const body = JSON.parse(String(init!.body));
    sent.push(body);
    return answer(body);
  });
  return sent;
}

beforeEach(() => {
  resetCounters();
  resetCatalogue();
  for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "AUTH_SESSION_SECRET", "DAILY_LIVE_REQUEST_CAP", "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("OPENROUTER_API_KEY", "server-key");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  openRouter();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ */

const rank = async (body: object): Promise<RecommendResponse> => {
  const res = await recommend(post(body));
  expect(res.status).toBe(200);
  return res.json();
};
const ids = (r: RecommendResponse) => r.rankedModels.map((m) => m.id);

describe("POST /router/recommend", () => {
  it("needs no wallet, scans the whole list and returns every field", async () => {
    const sent = openRouter();
    const r = await rank({ job: "coding" });
    expect(r).toMatchObject({ job: "coding", filters: [], source: "triage-router", scannedCount: CATALOGUE.length, matchCount: r.rankedModels.length });
    expect(r.rankedModels.map((m) => m.rank)).toEqual(r.rankedModels.map((_, i) => i + 1));
    expect(r.rankedModels.find((m) => m.id === "lab-a/genius")).toEqual({
      rank: expect.any(Number),
      id: "lab-a/genius",
      name: "genius",
      provider: "lab-a",
      pricePerMillion: 20,
      pricePerRequest: null,
      contextLength: 1_000_000,
      speedBadge: "Deep thinking",
      qualityBadge: "Flagship",
      matchScore: expect.any(Number),
      why: expect.stringMatching(/^Top benchmark scores for code.*\.$/),
      reasons: expect.arrayContaining(["Matches your job: Coding (can use tools, reasons step by step)"]),
    });
    const scores = r.rankedModels.map((m) => m.matchScore);
    expect(scores[0]).toBe(100);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(sent).toHaveLength(0);
  });

  it("leaves out models the gateway can't or shouldn't run", async () => {
    const all = (await Promise.all(["coding", "writing", "image", "video", "music", "agents", "trading"].map((job) => rank({ job })))).flatMap(ids);
    for (const id of ["lab-a/genius:batch", "lab-m/leaving", "lab-n/guard", "openrouter/auto", "~lab-a/genius-latest"]) expect(all).not.toContain(id);
  });

  it("matches each job to what models can do", async () => {
    expect((await rank({ job: "image" })).rankedModels[0].id).toBe("lab-h/painter");
    expect((await rank({ job: "video" })).rankedModels[0].id).toBe("lab-i/filmmaker");
    expect(ids(await rank({ job: "music" }))).toEqual(["lab-k/composer", "lab-l/listener"]);
    const agents = ids(await rank({ job: "agents" }));
    expect(agents).toContain("lab-e/steady");
    expect(agents).not.toContain("lab-g/plain"); // can't use tools
    expect(ids(await rank({ job: "coding" }))).not.toContain("lab-h/painter");
  });

  it("applies the filters", async () => {
    const free = await rank({ job: "coding", filters: ["free"] });
    expect(ids(free)).toEqual(["lab-f/gift:free"]);
    expect(free.rankedModels[0]).toMatchObject({ pricePerMillion: 0, name: "gift:free" });
    // $0 a token, but $0.10 a song
    expect((await rank({ job: "music", filters: ["free"] })).matchCount).toBe(0);
    expect((await rank({ job: "music" })).rankedModels[0]).toMatchObject({ pricePerMillion: null, pricePerRequest: 0.1 });

    const long = await rank({ job: "coding", filters: ["long_context"] });
    expect(long.matchCount).toBeGreaterThan(2);
    expect(long.rankedModels.every((m) => m.contextLength! >= 128_000)).toBe(true);
    expect(ids(await rank({ job: "writing", filters: ["high_quality_visuals"] })).sort()).toEqual(["lab-a/genius", "lab-j/watcher"]);
  });

  it("puts what the user cares about first", async () => {
    const top = async (...filters: string[]) => (await rank({ job: "coding", filters })).rankedModels[0];
    expect((await top("highest_quality")).id).toBe("lab-a/genius");
    expect((await top("faster")).speedBadge).toBe("Fast");
    expect((await top("cheaper")).pricePerMillion).toBeLessThan(0.5);
  });

  it.each([
    ["making video edits", "lab-i/filmmaker"],
    ["logos and posters for my shop", "lab-h/painter"],
    ["a soundtrack for my podcast", "lab-k/composer"],
  ])("understands %j", async (customPrompt, first) => {
    expect((await rank({ job: "custom", customPrompt })).rankedModels[0].id).toBe(first);
  });

  it("reads a trading bot as trading and agent work, and notices names", async () => {
    const bot = await rank({ customPrompt: "Solana trading bot" });
    expect(bot.job).toBe("custom");
    expect(bot.rankedModels[0].why).toContain("finance");
    expect(ids(bot)).not.toContain("lab-i/filmmaker");
    const place = async (customPrompt: string) => ids(await rank({ customPrompt })).indexOf("lab-e/steady");
    expect(await place("steady chat for my shop")).toBeLessThan(await place("chat for my shop"));
  });

  it("preselects 3–5 of the best from different companies, starting with #1", async () => {
    for (const job of ["coding", "trading", "writing", "agents"]) {
      const r = await rank({ job });
      expect(r.preselectedModelIds.length).toBeGreaterThanOrEqual(3);
      expect(r.preselectedModelIds.length).toBeLessThanOrEqual(5);
      expect(r.preselectedModelIds[0]).toBe(r.rankedModels[0].id);
      expect(new Set(r.preselectedModelIds.map((id) => id.split("/")[0])).size).toBe(r.preselectedModelIds.length);
      expect(ids(r)).toEqual(expect.arrayContaining(r.preselectedModelIds));
    }
    expect((await rank({ job: "coding", filters: ["free"] })).preselectedModelIds).toEqual(["lab-f/gift:free"]);
  });

  it("rejects unknown jobs and filters and very long descriptions", async () => {
    for (const body of [{ job: "cooking" }, { filters: ["shiny"] }, { customPrompt: "x".repeat(301) }]) {
      expect((await recommend(post(body))).status).toBe(400);
    }
  });

  it("still ranks something when OpenRouter's list can't be reached", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("offline")));
    const r = await rank({ job: "coding" });
    expect(r).toMatchObject({ source: "built-in", scannedCount: 8 });
    expect(r.matchCount).toBeGreaterThan(3);
  });
});

describe("why this model?", () => {
  const LISTED = new Date(Date.now() - 30 * 86_400_000).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const reasons = async (id: string, body: object) => (await rank(body)).rankedModels.find((m) => m.id === id)!.reasons;

  it("gives the place, the job fit, then every factor with its real value, the biggest first", async () => {
    const r = await rank({ job: "coding" });
    const { rank: place, reasons: why } = r.rankedModels.find((m) => m.id === "lab-c/swift-flash")!;
    expect(why).toEqual([
      `Ranked #${place} of ${r.matchCount} for Coding`,
      "Matches your job: Coding (can use tools, reasons step by step)",
      "Benchmarks: Artificial Analysis coding 35, Artificial Analysis overall 35",
      "Price: $0.30 / 1M input tokens, $0.30 / 1M output tokens",
      `Listed since ${LISTED} (newer models score higher)`,
      "Speed type: Fast, going by its name (not a speed test)",
      "Context: 1M tokens",
    ]);
  });

  it("numbers every model as the list does", async () => {
    const r = await rank({ job: "agents", filters: ["cheaper", "faster"] });
    for (const m of r.rankedModels) {
      expect(m.reasons[0]).toBe(`Ranked #${m.rank} of ${r.matchCount} for AI Agents with your “Cheaper” and “Faster” priorities`);
    }
  });

  it("follows the priorities: their factor moves up and gets its own place", async () => {
    const cheap = await rank({ job: "coding", filters: ["cheaper"] });
    const of = (id: string) => cheap.rankedModels.find((m) => m.id === id)!.reasons;
    expect(of("lab-f/gift:free")[2]).toBe(`Free model (#1 of ${cheap.matchCount} on price)`);
    expect(of("lab-d/tiny-mini")[2]).toBe(`Price: $0.02 / 1M input tokens, $0.02 / 1M output tokens (#2 of ${cheap.matchCount} on price)`);
    // Two models at $1
    expect(of("lab-j/watcher")[2]).toContain(`(tied #4 of ${cheap.matchCount} on price)`);

    expect((await reasons("lab-c/swift-flash", { job: "coding", filters: ["faster"] }))[2]).toMatch(/^Speed type: Fast/);
    expect((await reasons("lab-a/genius", { job: "coding", filters: ["highest_quality"] }))[2]).toMatch(/overall 60 \(#1 of \d+ on quality\)$/);
    expect((await reasons("lab-a/genius", { job: "coding", filters: ["long_context"] }))[3]).toBe("Context: 1M tokens");
  });

  it("mentions visuals only when they count", async () => {
    expect(await reasons("lab-j/watcher", { job: "coding", filters: ["high_quality_visuals"] })).toContain("Visuals: reads video");
    expect((await reasons("lab-j/watcher", { job: "coding" })).join()).not.toContain("Visuals");
  });

  it("follows the job, and says when a model only half fits", async () => {
    expect(await reasons("lab-h/painter", { job: "image" })).toContain("Matches your job: Image (makes images)");
    expect(await reasons("lab-j/watcher", { job: "image" })).toContain("Partly matches your job: Image (reads images, but doesn’t make them)");
    expect(await reasons("lab-k/composer", { job: "music" })).toEqual(expect.arrayContaining(["Matches your job: Music & Audio (makes audio, music is in its description)", "Price: $0.10 / request"]));
    // No finance or coding words: writing only looks at the overall result
    expect(await reasons("lab-e/steady", { job: "writing" })).toContain("Benchmarks: Artificial Analysis overall 40");
  });

  it("explains a description by the jobs and words found in it", async () => {
    const why = await reasons("lab-e/steady", { customPrompt: "steady solana trading bot" });
    expect(why.slice(1, 4)).toEqual([
      "Matches your description: Trading & Crypto (can use tools, reasons step by step)",
      "Matches your description: AI Agents (can use tools, gives structured answers, reasons step by step)",
      // Already a perfect fit, so its name adds nothing
      "Benchmarks: Artificial Analysis finance 40, Artificial Analysis overall 40",
    ]);
    const shop = await reasons("lab-e/steady", { customPrompt: "steady chat for my shop" });
    expect(shop[0]).toMatch(/^Ranked #\d+ of \d+$/);
    expect(shop[1]).toBe("Its listing mentions “steady”");
    expect((await reasons("lab-b/flagship", { customPrompt: "steady chat for my shop" })).join()).not.toContain("listing mentions");
  });

  it("never makes up a number: no benchmark, context or live price means none is shown", async () => {
    expect(await reasons("lab-g/plain", { job: "writing" })).toContain("Quality: no benchmark results yet, so it gets a cautious estimate from its price and age");
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("offline")));
    resetCatalogue();
    const r = await rank({ job: "coding", filters: ["cheaper"] });
    expect(r.source).toBe("built-in");
    for (const { reasons: why } of r.rankedModels) {
      expect(why).toContain("Price: the live price is unavailable right now, so a sample price was used");
      expect(why.join()).not.toMatch(/\$|Context|Listed since|Benchmarks|undefined|null|NaN/);
    }
  });
});

/* ------------------------------------------------------------------ */

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const as = (name: string) => signedIn(wallet(name));
const create = (body: object, owner = "stack_me") => createKey(post({ name: "Bot", ...body }, as(owner)));
const patch = (id: string, body: object, owner = "stack_me") => patchKey(post(body, as(owner)), ctx(id));
async function newKey(stack: object, owner = "stack_me") {
  const made = await mintKey(wallet(owner), stack);
  cleanup.push([made.key.id, owner]);
  return made;
}
// A wallet can only have a few active keys at once
let cleanup: [string, string][] = [];
afterEach(async () => {
  for (const [id, owner] of cleanup) await revokeKey(get("", as(owner)), ctx(id));
  cleanup = [];
});

const TEN = ["lab-a/genius", "lab-b/flagship", "lab-c/swift-flash", "lab-d/tiny-mini", "lab-e/steady", "lab-f/gift:free", "lab-g/plain", "lab-h/painter", "lab-i/filmmaker", "lab-j/watcher"];

/** Enough of PostgREST to store one table, with jsonb kept as JSON. */
function useFakeSupabase() {
  vi.stubEnv("SUPABASE_URL", "https://db.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_x");
  const rows: Record<string, unknown>[] = [];
  const inner = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    if (!input.startsWith("https://db.test")) return inner(input, init);
    const url = new URL(input);
    if (!url.pathname.endsWith("triage_api_keys")) return new Response(null, { status: 201 });
    const body = init.body && JSON.parse(String(init.body));
    if (init.method === "POST") rows.push({ created_at: "2026-12-23T00:00:00Z", last_used_at: null, ...body });
    const hit = init.method === "POST" ? rows.slice(-1) : rows.filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
    if (init.method === "PATCH") hit.forEach((r) => Object.assign(r, body));
    return json(hit);
  });
  return rows;
}

describe.each(["memory", "supabase"])("key stacks in %s", (store) => {
  let rows: Record<string, unknown>[] = [];
  beforeEach(() => {
    if (store === "supabase") rows = useFakeSupabase();
  });

  it("are saved with the key and listed", async () => {
    const stack = { job: "trading", filters: ["cheaper", "long_context"], routingMode: "preselected", selectedModels: TEN };
    const { key } = await newKey(stack);
    expect(key).toMatchObject({ ...stack, spendCapUsd: 5 });
    const { keys } = await (await listKeys(get("", as("stack_me")))).json();
    expect(keys.find((k: { id: string }) => k.id === key.id)).toMatchObject(stack);
    if (store === "supabase") {
      expect(rows[0]).toMatchObject({ job: "trading", filters: ["cheaper", "long_context"], routing_mode: "preselected", selected_models: TEN });
    }
  });

  it("default to Auto Route without a job, and keep a description", async () => {
    const made = await create({ filters: ["free"] }, "stack_new");
    expect(made.status).toBe(201);
    expect((await made.json()).key).toMatchObject({ job: null, customPrompt: null, filters: ["free"], routingMode: "auto", selectedModels: [], spendCapUsd: 0 });
    const { key } = await newKey({ job: "custom", customPrompt: "making video edits" });
    expect(await (await getKey(get("", as("stack_me")), ctx(key.id))).json()).toMatchObject({ job: "custom", customPrompt: "making video edits" });
  });

  it("can be changed by their owner only, without changing the key", async () => {
    const { key, secret } = await newKey({ job: "coding" });
    const change = { routingMode: "preselected", selectedModels: ["lab-e/steady"] };
    expect((await patch(key.id, change, "stack_other")).status).toBe(404);
    expect((await patchKey(post(change), ctx(key.id))).status).toBe(401);
    expect(await (await getKey(get("", as("stack_me")), ctx(key.id))).json()).toMatchObject({ routingMode: "auto", selectedModels: [] });

    const res = await patch(key.id, change);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: key.id, prefix: key.prefix, job: "coding", ...change });
    const sent = await run(secret);
    expect(sent.res.headers.get("x-triage-routed-model")).toBe("lab-e/steady");

    expect(await (await patch(key.id, { routingMode: "auto" })).json()).toMatchObject({ routingMode: "auto", selectedModels: ["lab-e/steady"] });
  });
});

describe("free keys (a $0 spend cap)", () => {
  const free = { spendCapUsd: 0 };

  it.each([
    ["Auto Route", { job: "coding" }],
    ["no job or priorities", {}],
    ["a stack with paid models in it", { routingMode: "preselected", selectedModels: ["lab-a/genius", "lab-f/gift:free"] }],
  ])("keep working, and only run free models: %s", async (_, stack) => {
    const { key, secret } = await newKey({ ...free, ...stack });
    expect(key.spendCapUsd).toBe(0);
    const sent = openRouter();
    for (let i = 0; i < 2; i++) expect((await run(secret)).res.status).toBe(200);
    expect(sent.map((b) => b.model)).toEqual(["lab-f/gift:free", "lab-f/gift:free"]);
  });

  it("refuse a paid model, unless the user pays with their own key", async () => {
    const { secret } = await newKey(free);
    const sent = openRouter();
    for (const model of ["lab-b/flagship", "lab-k/composer", "lab-z/unknown"]) {
      const { res, body } = await run(secret, { model });
      expect(res.status).toBe(402);
      expect(body.error.code).toBe("free_key_only");
    }
    expect(sent).toHaveLength(0);
    expect((await run(secret, { model: "lab-b/flagship" }, { "X-OpenRouter-Key": "sk-or-v1-mine" })).res.status).toBe(200);
    expect(sent.map((b) => b.model)).toEqual(["lab-b/flagship"]);
  });

  it("can't be switched to a stack with paid models in it", async () => {
    const { key } = await newKey(free);
    const res = await patch(key.id, { routingMode: "preselected", selectedModels: ["lab-f/gift:free", "lab-b/flagship"] });
    expect(res.status).toBe(402);
    expect((await res.json()).error).toMatchObject({ code: "free_key_only", message: expect.stringContaining("lab-b/flagship") });
    expect((await patch(key.id, { routingMode: "preselected", selectedModels: ["lab-f/gift:free"] })).status).toBe(200);
  });
});

it("reads keys saved before stacks existed, and odd values, as Auto Route", async () => {
  const rows = useFakeSupabase();
  await newKey({ job: "coding" });
  Object.assign(rows[0], { job: null, filters: null, routing_mode: null, selected_models: null });
  const list = async () => (await (await listKeys(get("", as("stack_me")))).json()).keys[0];
  expect(await list()).toMatchObject({ job: null, filters: [], routingMode: "auto", selectedModels: [] });
  Object.assign(rows[0], { job: "cooking", filters: ["shiny"], routing_mode: "?", selected_models: "x" });
  expect(await list()).toMatchObject({ job: null, filters: [], routingMode: "auto", selectedModels: [] });
});

describe("stack limits", () => {
  const eleven = [...TEN, "lab-l/listener"];
  const bad: [string, object][] = [
    ["11 models", { routingMode: "preselected", selectedModels: eleven }],
    ["11 models in auto mode", { routingMode: "auto", selectedModels: eleven }],
    ["no models in preselected mode", { routingMode: "preselected", selectedModels: [] }],
    ["preselected mode with models left out", { routingMode: "preselected" }],
    ["a model that doesn't exist", { routingMode: "preselected", selectedModels: ["nobody/nothing"] }],
    ["a batch-only model", { routingMode: "preselected", selectedModels: ["lab-a/genius:batch"] }],
    ["a malformed id", { selectedModels: ["not an id"] }],
    ["an unknown mode", { routingMode: "magic" }],
    ["an unknown job", { job: "cooking" }],
    ["an unknown filter", { filters: ["shiny"] }],
    ["a misspelled field", { selected_models: [] }],
    ["a secret in the description", { job: "custom", customPrompt: "legal winner thank year wave sausage worth useful legal winner thank yellow" }],
  ];
  it.each(bad)("POST and PATCH refuse %s", async (_, body) => {
    expect((await create(body)).status).toBe(400);
    const { key } = await newKey({ job: "coding" });
    expect((await patch(key.id, body)).status).toBe(400);
  });

  it("accepts exactly 10, counts repeats once, and refuses an empty change", async () => {
    const { key } = await newKey({ routingMode: "preselected", selectedModels: ["lab-g/plain"] });
    expect(await (await patch(key.id, { selectedModels: ["lab-e/steady", "lab-e/steady"] })).json()).toMatchObject({ selectedModels: ["lab-e/steady"] });
    expect((await patch(key.id, { selectedModels: TEN })).status).toBe(200);
    expect((await patch(key.id, {})).status).toBe(400);
    expect((await patch(key.id, { selectedModels: [] })).status).toBe(400);
  });

  it("refuses to change a revoked key", async () => {
    const { key } = await newKey({ job: "coding" });
    await revokeKey(get("", as("stack_me")), ctx(key.id));
    expect((await patch(key.id, { routingMode: "auto" })).status).toBe(409);
  });
});

/* ------------------------------------------------------------------ */

async function run(secret: string, body: object = {}, headers: Record<string, string> = {}) {
  const res = await complete(post({ messages: [{ role: "user", content: "Say hello" }], ...body }, { Authorization: `Bearer ${secret}`, ...headers }));
  return { res, body: await res.json() };
}
const models = (sent: Body[]) => sent.map((b) => b.model);
const stackOf = (...selectedModels: string[]) => newKey({ job: "coding", routingMode: "preselected", selectedModels });

describe("POST /chat/completions with a preselected stack", () => {
  it.each([["triage/auto"], ["auto"], [undefined]])("stays inside the stack for model %s", async (asked) => {
    const { secret } = await stackOf("lab-e/steady", "lab-d/tiny-mini");
    const sent = openRouter();
    const { res } = await run(secret, { model: asked });
    expect(res.status).toBe(200);
    expect(["lab-e/steady", "lab-d/tiny-mini"]).toContain(models(sent)[0]);
    expect(sent).toHaveLength(1);
  });

  it.each([[500], [429], [404], [402]])("moves through the whole stack on HTTP %i, and never leaves it", async (status) => {
    const stack = ["lab-e/steady", "lab-d/tiny-mini", "lab-b/flagship", "lab-c/swift-flash", "lab-g/plain"];
    const { secret } = await stackOf(...stack);
    let n = 0;
    let sent = openRouter((b) => (++n < 5 ? json({}, status) : reply(b.model)));
    const ok = await run(secret);
    expect(ok.res.status).toBe(200);
    expect(ok.res.headers.get("x-triage-routed-model")).toBe(models(sent)[4]);
    expect(models(sent).sort()).toEqual([...stack].sort());

    sent = openRouter(() => json({}, status));
    const failed = await run(secret);
    expect(failed.res.status).toBeGreaterThanOrEqual(400);
    expect(failed.body.error.code).not.toBe("model_not_found");
    expect(models(sent).sort()).toEqual([...stack].sort());
  });

  it("picks the best model in the stack for the prompt", async () => {
    const { secret } = await stackOf("lab-h/painter", "lab-b/flagship", "lab-k/composer");
    const first = async (content: unknown, extra: object = {}) => {
      const sent = openRouter();
      await run(secret, { messages: [{ role: "user", content }], ...extra });
      return models(sent)[0];
    };
    expect(await first("Generate a poster of a red fox")).toBe("lab-h/painter");
    expect(await first("Fix this function: const a = ;")).toBe("lab-b/flagship");
  });

  it("prefers a model that can take the request: images, tools and length", async () => {
    const { secret } = await stackOf("lab-d/tiny-mini", "lab-g/plain", "lab-j/watcher");
    const first = async (body: object) => {
      const sent = openRouter();
      await run(secret, body);
      return models(sent)[0];
    };
    const image = { type: "image_url", image_url: { url: "https://x.test/a.png" } };
    expect(await first({ messages: [{ role: "user", content: [{ type: "text", text: "What is this?" }, image] }] })).toBe("lab-j/watcher");
    expect(await first({ tools: [{ type: "function", function: { name: "f" } }] })).not.toBe("lab-g/plain");
    expect(await first({ messages: [{ role: "user", content: "word ".repeat(30_000) }] })).not.toBe("lab-d/tiny-mini");
  });

  it("still runs any model asked for by name", async () => {
    const { secret } = await stackOf("lab-e/steady");
    const sent = openRouter(() => json({}, 500));
    await run(secret, { model: "lab-a/genius" });
    expect(models(sent)).toEqual(["lab-a/genius"]);
  });

  it("works on the user's own OpenRouter key", async () => {
    const { secret } = await stackOf("lab-e/steady", "lab-d/tiny-mini");
    let n = 0;
    const sent = openRouter((b) => (++n === 1 ? json({}, 402) : reply(b.model)));
    expect((await run(secret, {}, { "X-OpenRouter-Key": "sk-or-users-own" })).res.status).toBe(200);
    expect(sent).toHaveLength(2);
  });
});

describe("POST /chat/completions with Auto Route", () => {
  it("runs the best-ranked model for the saved job and filters", async () => {
    for (const stack of [{ job: "coding", filters: ["highest_quality"] }, { job: "coding", filters: ["cheaper"] }, { job: "video" }, { job: "custom", customPrompt: "logos for my shop" }, { filters: ["free"] }]) {
      const { secret } = await newKey(stack);
      const sent = openRouter();
      const { res } = await run(secret, { model: "triage/auto" });
      expect(res.status).toBe(200);
      expect(models(sent)).toEqual([(await rank(stack)).rankedModels[0].id]);
    }
  });

  it("moves to the next pick if the first one fails", async () => {
    const { secret } = await newKey({ job: "coding" });
    const picks = (await rank({ job: "coding" })).preselectedModelIds;
    let n = 0;
    const sent = openRouter((b) => (++n < 3 ? json({}, 429) : reply(b.model)));
    expect((await run(secret)).res.status).toBe(200);
    expect(models(sent)).toEqual(picks.slice(0, 3));
  });

  it("falls back to a free model when credit runs out", async () => {
    const { secret } = await newKey({ job: "coding", filters: ["highest_quality"] });
    openRouter((b) => (b.model.endsWith(":free") ? reply(b.model) : json({}, 402)));
    const { res } = await run(secret);
    expect(res.headers.get("x-triage-routed-model")).toBe("lab-f/gift:free");
  });
});

describe("models that answer with pictures or sound", () => {
  it("are asked for them, and a text backup isn't", async () => {
    const { secret } = await newKey({ job: "image", routingMode: "preselected", selectedModels: ["lab-h/painter", "lab-j/watcher"] });
    const sent = openRouter((b) => (b.model === "lab-h/painter" ? json({}, 500) : reply(b.model)));
    await run(secret, { image_config: { aspect_ratio: "16:9" } });
    expect(sent[0]).toMatchObject({ model: "lab-h/painter", modalities: ["text", "image"], image_config: { aspect_ratio: "16:9" } });
    expect(sent[1].model).toBe("lab-j/watcher");
    expect(sent[1]).not.toHaveProperty("modalities");
    expect(sent[1]).not.toHaveProperty("image_config");
  });

  it("have their sound put back together from OpenRouter's stream", async () => {
    const { secret } = await newKey({ job: "music" });
    const events = [
      { model: "lab-k/composer", choices: [{ delta: { content: "La la", audio: { data: btoa("a") } } }] },
      { choices: [{ delta: { audio: { data: btoa("bc"), transcript: "la" } }, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 5, completion_tokens: 7, cost: 0.1 } },
    ];
    const stream = `: OPENROUTER PROCESSING\n\n${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")}data: [DONE]\n\n`;
    const sent = openRouter(() => new Response(stream, { headers: { "content-type": "text/event-stream" } }));
    const { res, body } = await run(secret);
    expect(res.status).toBe(200);
    expect(sent[0]).toMatchObject({ model: "lab-k/composer", stream: true, modalities: ["text", "audio"] });
    expect(sent[0]).not.toHaveProperty("max_tokens"); // would cut the song short
    expect(body.choices[0].message).toEqual({ role: "assistant", content: "La la", audio: { data: btoa("abc"), transcript: "la" } });
    expect(body.usage.total_tokens).toBe(12);
  });

  it("fail over when the stream reports an error", async () => {
    const { secret } = await newKey({ job: "music" });
    const sent = openRouter((b) =>
      b.model === "lab-k/composer"
        ? new Response(`data: ${JSON.stringify({ error: { code: 500, message: "x" }, choices: [] })}\n\n`, { headers: { "content-type": "text/event-stream" } })
        : reply(b.model),
    );
    expect((await run(secret)).res.headers.get("x-triage-routed-model")).toBe("lab-l/listener");
    expect(sent).toHaveLength(2);
  });
});

it("tells apart prompts that ask for media and ones about it", () => {
  expect(promptJob("Generate an image of a fox")).toBe("image");
  expect(promptJob("compose a short jingle for my shop")).toBe("music");
  expect(promptJob("Edit this video clip to 10 seconds")).toBe("video");
  expect(promptJob("write a caption for this photo")).toBe("writing");
  expect(promptJob("create a video script about cats")).not.toBe("video");
  expect(promptJob("hello there")).toBeNull();
});
