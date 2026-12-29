/** Triage API keys, their Supabase storage, and POST /chat/completions. */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPTIONS, POST as complete, HOSTED_INPUT_MAX, KEY_LIMIT } from "@/app/api/v1/chat/completions/route";
import { DELETE as revokeKey } from "@/app/api/v1/keys/[id]/route";
import { GET as listKeys, POST as createKey } from "@/app/api/v1/keys/route";
import { API_BASE_URL, QUICKSTART_LANGS, quickstartSnippet } from "@/lib/integrations";
import { resetCounters } from "@/server/counters";
import { db } from "@/server/db";
import { resetCatalogue } from "@/server/models";
import { supabaseHeaders } from "@/server/supabase";
import { get, json, mintKey, mockProviders, post, signedIn, wallet, type SentRequest } from "./helpers";

const DB_KEY = "sb_secret_service";
const OWN = "sk-or-v1-users-own-key";
const PROMPT = "What are the decimals of USDC?";
const PRIVATE_KEY = "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318";
const SEED = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type Row = Record<string, unknown> & { id: string };

/** Enough of PostgREST for our queries: eq filters, select, and returned rows. */
function fakeSupabase() {
  const tables: Record<string, Row[]> = { triage_api_keys: [], triage_usage_logs: [] };
  const calls: { method: string; url: URL; headers: Record<string, string>; body?: Record<string, unknown> }[] = [];
  const state = { down: false };
  const answer = (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const headers = init.headers as Record<string, string>;
    calls.push({ method, url, headers, body });
    if (state.down) return json({ message: `leak ${DB_KEY}` }, 500);
    const table = tables[url.pathname.replace("/rest/v1/", "")];
    let rows: Row[];
    if (method === "POST") {
      rows = [{ created_at: new Date().toISOString(), last_used_at: null, ...body }];
      table.push(...rows);
    } else {
      rows = table.filter((r) =>
        [...url.searchParams].every(([col, f]) => {
          if (["select", "order", "limit"].includes(col)) return true;
          return String(r[col]) === f.match(/^eq\.(.*)$/)![1];
        }),
      );
      if (method === "PATCH") rows.forEach((r) => Object.assign(r, body));
    }
    if (method !== "GET" && !headers.Prefer.includes("representation")) return new Response(null, { status: 201 });
    const cols = url.searchParams.get("select")!.split(",");
    return json(rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]]))));
  };
  return { tables, calls, state, answer };
}

const reply = (model: string, extra: object = {}) =>
  json({
    model,
    choices: [{ message: { role: "assistant", content: "Six." }, finish_reason: "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.002 },
    ...extra,
  });

let supa: ReturnType<typeof fakeSupabase>;
let logs: ReturnType<typeof vi.spyOn>[];
/** Fakes Supabase and OpenRouter together. */
function setup(answer: (r: SentRequest) => Response | Promise<Response> = (r) => reply(r.body.model)) {
  const mock = mockProviders(answer);
  const providers = mock.fetchMock.getMockImplementation()!;
  mock.fetchMock.mockImplementation(async (url, init) =>
    String(url).startsWith("https://db.test/") ? supa.answer(String(url), init) : providers(url, init),
  );
  return mock.sent;
}

beforeEach(() => {
  resetCounters();
  resetCatalogue();
  supa = fakeSupabase();
  for (const name of ["DAILY_LIVE_REQUEST_CAP", "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("SUPABASE_URL", "https://db.test/");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", DB_KEY);
  vi.stubEnv("OPENROUTER_API_KEY", "server-key");
  logs = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  setup();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const as = (id: string) => signedIn(wallet(id));
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const newKey = (stack: Parameters<typeof mintKey>[1] = {}, owner = "gateway_1") => mintKey(wallet(owner), stack);
async function chat(token: string | null, body: object = {}, headers: Record<string, string> = {}) {
  const auth: Record<string, string> = token === null ? {} : { Authorization: `Bearer ${token}` };
  const res = await complete(post({ messages: [{ role: "user", content: PROMPT }], ...body }, { ...auth, ...headers }));
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null };
}

describe("Supabase headers", () => {
  it("sends sb_secret_ keys as apikey only, and legacy keys as a Bearer token too", () => {
    expect(supabaseHeaders("sb_secret_abc")).toEqual({ apikey: "sb_secret_abc" });
    expect(supabaseHeaders("eyJlegacy")).toEqual({ apikey: "eyJlegacy", Authorization: "Bearer eyJlegacy" });
  });

  it("uses them on real requests", async () => {
    await listKeys(get("", as("gateway_1")));
    expect(supa.calls[0].headers).toEqual({ apikey: DB_KEY });
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "eyJlegacy");
    await listKeys(get("", as("gateway_1")));
    expect(supa.calls[1].headers.Authorization).toBe("Bearer eyJlegacy");
  });
});

describe.each(["supabase", "memory"])("API keys in %s", (store) => {
  beforeEach(() => {
    if (store === "memory") vi.stubEnv("SUPABASE_URL", "");
  });

  it("are created, listed, kept apart by wallet, and revoked", async () => {
    const [me, other] = [`${store}_me`, `${store}_other`];
    const { key, secret } = await (await createKey(post({ name: "Bot", filters: ["free"] }, as(me)))).json();
    expect(secret).toMatch(/^trg_sk_[0-9a-f]{32}$/);
    expect(key).toMatchObject({ name: "Bot", prefix: `${secret.slice(0, 11)}...`, spendCapUsd: 0, spentUsd: 0, revoked: false });
    await newKey({ spendCapUsd: 20 }, other);

    const listed = await (await listKeys(get("", as(me)))).text();
    expect(JSON.parse(listed)).toMatchObject({ keys: [key], activeCount: 1, persistent: store === "supabase" });
    expect(listed).not.toContain(secret);
    expect(listed).not.toContain(sha256(secret));

    expect((await chat(secret)).status).toBe(200);
    expect((await revokeKey(get("", as(other)), ctx(key.id))).status).toBe(404);
    expect((await chat(secret)).status).toBe(200);
    expect((await (await revokeKey(get("", as(me)), ctx(key.id))).json()).revoked).toBe(true);
    const refused = await chat(secret);
    expect(refused.status).toBe(401);
    expect(refused.body.error.message).toContain("revoked");
    expect((await (await listKeys(get("", as(me)))).json()).keys[0]).toMatchObject({ requestCount: 2, revoked: true });
  });
});

describe("key storage", () => {
  it("saves only the hash of the key, with a UUID and the owner's lowercase wallet", async () => {
    const { secret } = await (await createKey(post({ name: "Bot", filters: ["free"] }, as("gateway_1")))).json();
    expect(supa.tables.triage_api_keys[0]).toMatchObject({ owner_wallet: wallet("gateway_1"), key_hash: sha256(secret), spend_cap_usd: 0, revoked: false });
    expect(supa.tables.triage_api_keys[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(JSON.stringify([supa.tables, supa.calls])).not.toContain(secret);
  });

  it("refuses a cap or price chosen by the caller", async () => {
    for (const extra of [{ spendCapUsd: 0 }, { spendCapUsd: 5000 }, { spend_cap_usd: 1 }, { totalUsd: 0 }]) {
      expect((await createKey(post({ name: "Bot", filters: ["free"], ...extra }, as("gateway_1")))).status).toBe(400);
    }
  });

  it("answers 503 without details when Supabase is down", async () => {
    const { secret } = await newKey();
    supa.state.down = true;
    const list = await listKeys(get("", as("gateway_1")));
    expect(list.status).toBe(503);
    expect(await list.text()).not.toContain("leak");
    expect((await chat(secret)).status).toBe(503);
    expect(JSON.stringify(logs.flatMap((l) => l.mock.calls))).not.toContain(DB_KEY);
  });

  it("loses no usage when requests finish together", async () => {
    const { key } = await newKey();
    await Promise.all(Array.from({ length: 5 }, () => db.apiKeys.addUsage(key.id, 0.5, new Date().toISOString())));
    expect(supa.tables.triage_api_keys[0]).toMatchObject({ request_count: 5, spent_usd: 2.5 });
  });
});

describe("POST /chat/completions: who may call it", () => {
  it.each([["no key", null], ["a malformed key", "sk-123"], ["an unknown key", `trg_sk_${"0".repeat(32)}`]])("401 for %s", async (_, token) => {
    const sent = setup();
    const r = await chat(token);
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ error: { message: expect.any(String), type: "authentication_error", param: null, code: "invalid_api_key" } });
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(sent).toHaveLength(0);
  });

  it("402 once the spend cap is reached", async () => {
    const sent = setup((r) => reply(r.body.model, { usage: { prompt_tokens: 1, completion_tokens: 1, cost: 1 } }));
    const { secret } = await newKey({ spendCapUsd: 1 });
    expect((await chat(secret)).status).toBe(200);
    const r = await chat(secret);
    expect(r.status).toBe(402);
    expect(r.body.error).toMatchObject({ code: "spend_cap_reached", type: "insufficient_quota" });
    expect(sent).toHaveLength(1);
  });

  it("limits each key and says how much is left", async () => {
    const { secret } = await newKey();
    const first = await chat(secret);
    expect(first.headers.get("x-ratelimit-limit-requests")).toBe(String(KEY_LIMIT));
    expect(first.headers.get("x-ratelimit-remaining-requests")).toBe(String(KEY_LIMIT - 1));
    for (let i = 1; i < KEY_LIMIT; i++) await chat(secret, { messages: [] });
    const r = await chat(secret);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBeTruthy();
  });

  it("counts towards the site-wide daily cap, except on the user's own key", async () => {
    vi.stubEnv("DAILY_LIVE_REQUEST_CAP", "1");
    const { secret } = await newKey();
    expect((await chat(secret)).status).toBe(200);
    expect((await chat(secret)).body.error.code).toBe("daily_cap_reached");
    expect((await chat(secret, {}, { "X-OpenRouter-Key": OWN })).status).toBe(200);
  });

  it.each(["https://www.triageai.ink", "https://triage-two-eta.vercel.app"])("answers CORS preflights on %s", (site) => {
    const res = OPTIONS(new Request(`${site}/api/v1/chat/completions`, { headers: { Origin: site, "Access-Control-Request-Headers": "authorization,x-stainless-os" } }));
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Headers")).toBe("authorization,x-stainless-os");
  });
});

describe("POST /chat/completions: secret shield", () => {
  it.each([
    ["a user message", { messages: [{ role: "user", content: `0x${PRIVATE_KEY}` }] }],
    ["an earlier user message", { messages: [{ role: "user", content: SEED }, { role: "assistant", content: "Hm" }, { role: "user", content: "hi" }] }],
    ["a phrase split over text parts", { messages: [{ role: "user", content: SEED.match(/(\w+ ?){6}/g)!.map((text) => ({ type: "text", text })) }] }],
    ["a system message", { messages: [{ role: "system", content: SEED }, { role: "user", content: "hi" }] }],
    ["a tool definition", { tools: [{ type: "function", function: { name: "f", description: SEED } }] }],
  ])("400 for a secret in %s", async (_, body) => {
    const sent = setup();
    const { secret } = await newKey();
    for (const headers of [{}, { "X-OpenRouter-Key": OWN }] as Record<string, string>[]) {
      const r = await chat(secret, body, headers);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe("secret_detected");
      expect(r.text).not.toMatch(/sausage|4c0883/);
    }
    expect(sent).toHaveLength(0);
    expect(JSON.stringify(supa.calls)).not.toMatch(/sausage|4c0883/);
  });
});

describe("POST /chat/completions: routing", () => {
  it.each([["triage/auto"], ["auto"], [undefined]])("lets the router choose for model %s", async (model) => {
    const sent = setup();
    const { secret } = await newKey();
    const r = await chat(secret, { model, messages: [{ role: "user", content: "Is this token safe to approve?" }], temperature: 0.2, max_tokens: 99 });
    expect(r.status).toBe(200);
    expect(sent[0].body).toMatchObject({ model: "anthropic/claude-opus-5.6", temperature: 0.2, max_tokens: 99 });
    expect(sent[0].headers.Authorization).toBe("Bearer server-key");
    expect(r.body).toEqual({
      id: expect.stringMatching(/^chatcmpl-/),
      object: "chat.completion",
      created: expect.any(Number),
      model: "anthropic/claude-opus-5.6",
      choices: [{ index: 0, message: { role: "assistant", content: "Six." }, logprobs: null, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      triage: { requested_model: model ?? "triage/auto", routed_model: "anthropic/claude-opus-5.6", fallback: false, reason: null },
    });
    expect(r.headers.get("x-triage-routed-model")).toBe("anthropic/claude-opus-5.6");
    expect(r.headers.get("x-triage-tier")).toBe("critical");
    expect(Number(r.headers.get("x-triage-savings-percent"))).toBeGreaterThanOrEqual(0);
  });

  it("follows X-Triage-Policy and refuses unknown ones", async () => {
    const sent = setup();
    const { secret } = await newKey();
    await chat(secret, {}, { "X-Triage-Policy": "lowest-cost" });
    await chat(secret, {}, { "X-Triage-Policy": "max-security" });
    expect(sent[0].body.model).not.toBe(sent[1].body.model);
    expect((await chat(secret, {}, { "X-Triage-Policy": "constructor" })).status).toBe(400);
  });

  it("answers with a free model when auto runs out of credit", async () => {
    setup((r) => (r.body.model.endsWith(":free") ? reply(r.body.model, { usage: { prompt_tokens: 9, completion_tokens: 9 } }) : json({}, 402)));
    const { secret } = await newKey();
    const r = await chat(secret);
    expect(r.headers.get("x-triage-routed-model")).toBe("google/gemma-4-31b-it:free");
    expect(r.headers.get("x-triage-savings-percent")).toBe("100");
    expect(supa.tables.triage_api_keys[0].spent_usd).toBe(0);
  });

  it("runs exactly the model asked for, and never swaps it", async () => {
    const sent = setup();
    const { secret } = await newKey();
    for (const model of ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4", "deepseek/deepseek-r1"]) {
      expect((await chat(secret, { model })).body.model).toBe(model);
      expect(sent.at(-1)!.body.model).toBe(model);
    }
    const failed = setup(() => json({}, 402));
    expect((await chat(secret, { model: "openai/gpt-4o-mini" })).body.error.code).toBe("provider_no_credit");
    expect(failed).toHaveLength(1);
    setup(() => json({}, 404));
    expect((await chat(secret, { model: "nobody/nothing" })).body.error).toMatchObject({ code: "model_not_found", param: "model" });
  });

  it("keeps tool calls, and prices answers from the catalogue if no cost is given", async () => {
    const tool_calls = [{ id: "c1", type: "function", function: { name: "f", arguments: "{}" } }];
    setup((r) =>
      reply(r.body.model, {
        choices: [{ message: { role: "assistant", content: null, tool_calls }, finish_reason: "tool_calls" }],
        usage: { prompt_tokens: 1000, completion_tokens: 1000 },
      }),
    );
    const { secret } = await newKey();
    const r = await chat(secret, { model: "qwen/model-4", tools: [{ type: "function", function: { name: "f" } }] });
    expect(r.body.choices[0]).toMatchObject({ message: { content: null, tool_calls }, finish_reason: "tool_calls" });
    expect(supa.tables.triage_api_keys[0].spent_usd).toBeCloseTo(0.004);
  });

  it("streams in OpenAI's format when asked", async () => {
    const { secret } = await newKey();
    const r = await chat(secret, { stream: true, stream_options: { include_usage: true } });
    expect(r.headers.get("content-type")).toContain("text/event-stream");
    const events = r.text.trim().split("\n\n").map((l) => l.replace("data: ", ""));
    expect(events.pop()).toBe("[DONE]");
    const [first, last, usage] = events.map((e) => JSON.parse(e));
    expect(first).toMatchObject({ object: "chat.completion.chunk", choices: [{ delta: { role: "assistant", content: "Six." } }] });
    expect(last.choices[0].finish_reason).toBe("stop");
    expect(usage.usage.total_tokens).toBe(150);
  });

  it("limits what the server's key pays for, but not the user's own", async () => {
    const sent = setup();
    const { secret } = await newKey();
    const long = [{ role: "user", content: "qqqq ".repeat(HOSTED_INPUT_MAX / 5 + 1) }];
    await chat(secret, { max_tokens: 50_000 });
    expect(sent[0].body.max_tokens).toBe(4096);
    expect((await chat(secret, { messages: long })).body.error.code).toBe("context_length_exceeded");
    expect((await chat(secret, { messages: long, max_tokens: 50_000 }, { "X-OpenRouter-Key": OWN })).status).toBe(200);
    expect(sent.at(-1)!.body.max_tokens).toBe(50_000);
  });

  it("says so when live AI isn't switched on", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const { secret } = await newKey();
    expect((await chat(secret)).body.error.code).toBe("live_unavailable");
  });
});

describe("POST /chat/completions: usage", () => {
  it("updates the key and logs metadata, never the prompt or the answer", async () => {
    const { key, secret } = await newKey();
    await chat(secret, { model: "openai/gpt-4o-mini" });
    expect(supa.tables.triage_api_keys[0]).toMatchObject({ request_count: 1, spent_usd: 0.002, last_used_at: expect.any(String) });
    expect(supa.tables.triage_usage_logs).toEqual([
      {
        created_at: expect.any(String),
        last_used_at: null,
        api_key_id: key.id,
        requested_model: "openai/gpt-4o-mini",
        routed_model: "openai/gpt-4o-mini",
        tier: "trivial",
        prompt_tokens: 100,
        completion_tokens: 50,
        estimated_cost_usd: 0.002,
        status: "success",
      },
    ]);
    const saved = JSON.stringify([supa.calls, logs.flatMap((l) => l.mock.calls)]);
    expect(saved).not.toContain(PROMPT);
    expect(saved).not.toContain("Six.");
  });

  it("logs failures as errors that cost nothing", async () => {
    setup(() => json({}, 500));
    const { secret } = await newKey();
    expect((await chat(secret)).status).toBe(502);
    expect(supa.tables.triage_usage_logs[0]).toMatchObject({ status: "error", estimated_cost_usd: 0 });
  });

  it("Zero-Log mode uses the user's key, spends nothing here and writes no log", async () => {
    const sent = setup();
    const { secret } = await newKey();
    expect((await chat(secret, {}, { "X-OpenRouter-Key": OWN })).status).toBe(200);
    expect(sent[0].headers.Authorization).toBe(`Bearer ${OWN}`);
    expect(supa.tables.triage_usage_logs).toHaveLength(0);
    expect(supa.tables.triage_api_keys[0]).toMatchObject({ request_count: 1, spent_usd: 0 });
    setup(() => json({ error: { message: OWN } }, 401));
    const bad = await chat(secret, {}, { "X-OpenRouter-Key": OWN });
    expect(bad.body.error.code).toBe("byok_rejected");
    expect(JSON.stringify([bad.text, supa.calls, logs.flatMap((l) => l.mock.calls)])).not.toContain(OWN);
  });
});

describe("quickstart", () => {
  it.each(QUICKSTART_LANGS.map((l) => l.id))("%s shows the live URL with both kinds of model", (lang) => {
    const code = quickstartSnippet(lang, "balanced");
    expect(API_BASE_URL).toBe("https://www.triageai.ink/api/v1");
    for (const text of [API_BASE_URL, "triage/auto", "openai/gpt-4o-mini"]) expect(code).toContain(text);
    expect(code).not.toContain(".example");
  });
});
