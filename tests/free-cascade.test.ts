/** Free models standing in for each other on POST /chat/completions. */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as complete } from "@/app/api/v1/chat/completions/route";
import { resetCounters } from "@/server/counters";
import { db } from "@/server/db";
import { FREE_ATTEMPT_TIMEOUT_MS, FREE_FALLBACKS, FREE_TOTAL_TIMEOUT_MS } from "@/server/gateway";
import { resetCatalogue } from "@/server/models";
import { json, mintKey, post, wallet } from "./helpers";

const free = (id: string, extra: object = {}) => ({
  id,
  name: id,
  context_length: 100_000,
  pricing: { prompt: "0", completion: "0" },
  supported_parameters: ["tools"],
  architecture: { input_modalities: ["text"], output_modalities: ["text"] },
  ...extra,
});
const CATALOGUE = [
  ...Array.from({ length: 9 }, (_, i) => free(`lab-${i}/gift:free`, { context_length: 200_000 - i })),
  free("lab-p/painter:free", { context_length: 900_000, architecture: { input_modalities: ["text"], output_modalities: ["image"] } }),
  free("lab-t/plain:free", { context_length: 199_997.5, supported_parameters: [] }),
  free("~lab-0/gift-latest:free", { context_length: 900_000 }),
  free("openrouter/free"),
  free("lab-x/paid", { pricing: { prompt: "0.000001", completion: "0.000001" } }),
];
const ASKED = "lab-5/gift:free";
const OWN = { "X-OpenRouter-Key": "sk-or-users-own" };

type Body = { model: string } & Record<string, unknown>;
const reply = (model: string, choice: object = {}) =>
  json({ model, choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop", ...choice }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
/** Never answers; fails when its request is aborted, as fetch does. */
const hang = (signal: AbortSignal) => new Promise<Response>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

function upstream(answer: (body: Body, n: number, signal: AbortSignal) => Response | Promise<Response>) {
  const models: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "https://openrouter.ai/api/v1/models") return json({ data: CATALOGUE });
    if (url !== "https://openrouter.ai/api/v1/chat/completions") throw new Error(`Unexpected request: ${url}`);
    const body = JSON.parse(String(init!.body)) as Body;
    models.push(body.model);
    return answer(body, models.length, init!.signal!);
  });
  return models;
}

const freeKey = (stack: object = {}) => mintKey(wallet("cascade"), { spendCapUsd: 0, ...stack });
const paidKey = () => mintKey(wallet("cascade"), { spendCapUsd: 5 });
async function run(secret: string, body: object = {}, headers: Record<string, string> = {}) {
  const res = await complete(post({ messages: [{ role: "user", content: "Say hello" }], ...body }, { Authorization: `Bearer ${secret}`, ...headers }));
  return { res, body: await res.json() };
}

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetCounters();
  resetCatalogue();
  for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "DAILY_LIVE_REQUEST_CAP", "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("OPENROUTER_API_KEY", "server-key");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  logged = vi.spyOn(db.usageLogs, "add");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a :free model asked for by name", () => {
  it.each([429, 404, 500, 502, 503, 504])("is replaced by another on HTTP %i, on free and paid keys", async (status) => {
    for (const { secret } of [await freeKey(), await paidKey()]) {
      const models = upstream((b, n) => (n < 3 ? json({}, status) : reply(b.model)));
      const { res, body } = await run(secret, { model: ASKED });
      expect(res.status).toBe(200);
      expect(models).toEqual([ASKED, "lab-0/gift:free", "lab-1/gift:free"]);
      expect(body.model).toBe("lab-1/gift:free");
      expect(res.headers.get("x-triage-model")).toBe("lab-1/gift:free");
      expect(res.headers.get("x-triage-routed-model")).toBe("lab-1/gift:free");
      expect(logged).toHaveBeenLastCalledWith(expect.objectContaining({ requestedModel: ASKED, routedModel: "lab-1/gift:free", estimatedCostUsd: 0, status: "success" }));
    }
  });

  it("runs alone when it answers", async () => {
    const models = upstream((b) => reply(b.model));
    expect((await run((await freeKey()).secret, { model: ASKED })).body.model).toBe(ASKED);
    expect(models).toEqual([ASKED]);
  });

  it("ends with openrouter/free, and reports the model that really answered", async () => {
    const models = upstream((b) => (b.model === "openrouter/free" ? reply("lab-z/surprise:free") : json({}, 429)));
    const { res, body } = await run((await paidKey()).secret, { model: ASKED });
    expect(models).toHaveLength(1 + FREE_FALLBACKS);
    expect(new Set(models).size).toBe(models.length);
    expect(models.at(-1)).toBe("openrouter/free");
    expect([body.model, res.headers.get("x-triage-model")]).toEqual(["lab-z/surprise:free", "lab-z/surprise:free"]);
    expect(logged).toHaveBeenLastCalledWith(expect.objectContaining({ routedModel: "lab-z/surprise:free", estimatedCostUsd: 0 }));
  });

  it("is still tried first when it's no longer offered", async () => {
    const models = upstream((b) => (b.model === "gone/model:free" ? json({}, 404) : reply(b.model)));
    const { res } = await run((await freeKey()).secret, { model: "gone/model:free" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-triage-fallback-reason")).toBe("upstream_404_model_not_found");
    expect(models).toEqual(["gone/model:free", "lab-0/gift:free"]);
  });

  it("falls back on the user's own key too, but only to free models", async () => {
    const models = upstream((b, n) => (n === 1 ? json({}, 429) : reply(b.model)));
    expect((await run((await paidKey()).secret, { model: ASKED }, OWN)).res.status).toBe(200);
    expect(models).toEqual([ASKED, "lab-0/gift:free"]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("stops at once when the key itself is rejected", async () => {
    const models = upstream(() => json({}, 401));
    expect((await run((await freeKey()).secret, { model: ASKED })).res.status).toBe(502);
    expect(models).toHaveLength(1);
  });
});

/** The routing headers, which must always agree with the body. */
function routing({ res, body }: Awaited<ReturnType<typeof run>>) {
  expect(res.status).toBe(200);
  const h = (name: string) => res.headers.get(`x-triage-${name}`);
  expect(body.triage).toEqual({
    requested_model: h("requested-model"),
    routed_model: h("model"),
    fallback: h("fallback") === "true",
    reason: h("fallback-reason"),
  });
  expect(h("fallback")).toMatch(/^(true|false)$/);
  return body.triage;
}

describe("fallback transparency", () => {
  it.each([
    ["upstream_429_rate_limited", () => json({}, 429)],
    ["upstream_429_rate_limited", () => json({ error: { code: 429, message: "busy" } })],
    ["upstream_timeout", () => json({}, 504)],
    ["upstream_5xx", () => json({}, 503)],
    ["upstream_402_no_credit", () => json({}, 402)],
    ["upstream_400", () => json({}, 400)],
    ["upstream_no_answer", () => reply(ASKED, { message: { role: "assistant", content: "" } })],
    ["upstream_unreachable", () => Promise.reject(new Error("no network"))],
  ])("gives the reason %s", async (reason, bad) => {
    // The second model fails in another way: the reason is about the model asked for.
    upstream((b, n) => (n === 1 ? bad() : n === 2 ? json({}, 418) : reply(b.model)));
    expect(routing(await run((await freeKey()).secret, { model: ASKED }))).toEqual({ requested_model: ASKED, routed_model: "lab-1/gift:free", fallback: true, reason });
  });

  it("says so when the model asked for answers, even under a longer name", async () => {
    upstream((b) => reply(`${b.model}-2026`));
    expect(routing(await run((await paidKey()).secret, { model: "lab-x/paid" }))).toEqual({ requested_model: "lab-x/paid", routed_model: "lab-x/paid-2026", fallback: false, reason: null });
  });

  it.each([["auto"], ["triage/auto"], [undefined]])("is never a fallback for model %s", async (model) => {
    upstream((b, n) => (n === 1 ? json({}, 429) : reply(b.model)));
    expect(routing(await run((await freeKey()).secret, { model }))).toMatchObject({ requested_model: model ?? "triage/auto", fallback: false, reason: null });
  });

  it("is in the headers and every chunk of a stream", async () => {
    upstream((b, n) => (n === 1 ? json({}, 429) : reply(b.model)));
    const res = await complete(post({ model: ASKED, stream: true, messages: [{ role: "user", content: "Hi" }] }, { Authorization: `Bearer ${(await freeKey()).secret}` }));
    expect(res.headers.get("x-triage-fallback")).toBe("true");
    expect(res.headers.get("access-control-expose-headers")).toContain("x-triage-fallback-reason");
    const chunks = (await res.text()).trim().split("\n\n").slice(0, -1).map((l) => JSON.parse(l.replace("data: ", "")));
    expect(chunks).toHaveLength(2);
    for (const c of chunks) expect(c.triage).toMatchObject({ requested_model: ASKED, fallback: true, reason: "upstream_429_rate_limited" });
  });
});

describe("strict mode", () => {
  const STRICT = { "X-Triage-Fallback": "false" };

  it.each([
    [429, 429, "provider_rate_limited"],
    [503, 502, "provider_unavailable"],
    [504, 504, "provider_timeout"],
    [404, 404, "model_not_found"],
  ])("returns the model's own error on HTTP %i", async (status, expected, code) => {
    for (const { secret } of [await freeKey(), await paidKey()]) {
      for (const [body, headers] of [[{}, STRICT], [{ fallback: false }, {}], [{ fallback: true }, STRICT]] as const) {
        const models = upstream(() => json({}, status));
        const r = await run(secret, { model: ASKED, ...body }, headers);
        expect([r.res.status, r.body.error.code]).toEqual([expected, code]);
        expect(r.body.error.message).not.toContain("Every free model");
        expect(models).toEqual([ASKED]);
      }
    }
  });

  it("answers normally when the model works, and keeps the setting to itself", async () => {
    let sent: Body | undefined;
    upstream((b) => reply((sent = b).model));
    expect(routing(await run((await freeKey()).secret, { model: ASKED, fallback: false }))).toEqual({ requested_model: ASKED, routed_model: ASKED, fallback: false, reason: null });
    expect(sent).not.toHaveProperty("fallback");
  });

  it.each([429, 402])("tries only the first pick for auto on HTTP %i, on free, paid and stack keys", async (status) => {
    const stack = await mintKey(wallet("cascade"), { routingMode: "preselected", selectedModels: ["lab-x/paid", "lab-1/gift:free"] });
    for (const { secret } of [await freeKey(), await paidKey(), stack]) {
      const models = upstream(() => json({}, status));
      expect((await run(secret, { model: "auto" }, STRICT)).res.status).toBeGreaterThanOrEqual(400);
      expect(models).toHaveLength(1);
    }
  });

  it("leaves fallback on for true, and refuses anything else", async () => {
    const { secret } = await freeKey();
    const models = upstream((b, n) => (n === 1 ? json({}, 429) : reply(b.model)));
    expect(routing(await run(secret, { model: ASKED }, { "X-Triage-Fallback": "true" })).fallback).toBe(true);
    expect(models).toHaveLength(2);
    expect((await run(secret, { model: ASKED }, { "X-Triage-Fallback": "off" })).body.error.code).toBe("invalid_fallback");
    expect((await run(secret, { model: ASKED, fallback: "false" })).body.error.code).toBe("invalid_request");
    expect(models).toHaveLength(2);
  });
});

describe("a free key", () => {
  it.each([["auto"], ["triage/auto"], [undefined], ["openrouter/free"]])("cascades for model %s", async (model) => {
    const models = upstream((b, n) => (n < 4 ? json({}, 429) : reply(b.model)));
    expect((await run((await freeKey()).secret, { model })).res.status).toBe(200);
    expect(models).toHaveLength(4);
    expect(new Set(models).size).toBe(4);
    expect(models).not.toContain("lab-x/paid");
  });

  it("goes beyond its saved stack when all of it is down", async () => {
    const { secret } = await freeKey({ routingMode: "preselected", selectedModels: ["lab-7/gift:free", "lab-x/paid"] });
    const models = upstream((b, n) => (n === 1 ? json({}, 503) : reply(b.model)));
    expect((await run(secret)).res.status).toBe(200);
    expect(models).toEqual(["lab-7/gift:free", "lab-0/gift:free"]);
  });

  it("still refuses a paid model", async () => {
    const models = upstream((b) => reply(b.model));
    expect((await run((await freeKey()).secret, { model: "lab-x/paid" })).body.error.code).toBe("free_key_only");
    expect(models).toHaveLength(0);
  });
});

it("never swaps a paid model asked for by name", async () => {
  const models = upstream(() => json({}, 429));
  expect((await run((await paidKey()).secret, { model: "lab-x/paid" })).res.status).toBe(429);
  expect(models).toEqual(["lab-x/paid"]);
});

it("only falls back to text models that can take the request", async () => {
  const { secret } = await freeKey();
  let models = upstream((b) => (b.model === "openrouter/free" ? reply(b.model) : json({}, 429)));
  await run(secret, { model: ASKED });
  expect(models).toContain("lab-t/plain:free");
  expect(models).not.toContain("lab-p/painter:free");
  expect(models).not.toContain("~lab-0/gift-latest:free");
  models = upstream((b) => (b.model === "openrouter/free" ? reply(b.model) : json({}, 429)));
  await run(secret, { model: ASKED, tools: [{ type: "function", function: { name: "f" } }] });
  expect(models).not.toContain("lab-t/plain:free");
});

describe("a 200 without a valid completion", () => {
  it.each([
    ["an error inside", () => json({ error: { code: 429, message: "busy" } })],
    ["no text", () => reply(ASKED, { message: { role: "assistant", content: "" } })],
    ["an answer that failed part-way", () => reply(ASKED, { finish_reason: "error" })],
  ])("moves on: %s", async (_, bad) => {
    const models = upstream((b, n) => (n === 1 ? bad() : reply(b.model)));
    const { body } = await run((await freeKey()).secret, { model: ASKED });
    expect(body.model).toBe("lab-0/gift:free");
    expect(models).toHaveLength(2);
  });

  it.each([
    ["tool calls", { message: { role: "assistant", content: null, tool_calls: [{ id: "c", type: "function" }] }, finish_reason: "tool_calls" }],
    ["the caller's token limit reached", { message: { role: "assistant", content: "" }, finish_reason: "length" }],
  ])("isn't mistaken for %s", async (_, choice) => {
    const models = upstream((b) => reply(b.model, choice));
    expect((await run((await freeKey()).secret, { model: ASKED })).res.status).toBe(200);
    expect(models).toHaveLength(1);
  });
});

describe("time limits", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  });

  it("gives up on a silent model after 8 seconds", async () => {
    const { secret } = await freeKey();
    const models = upstream((b, n, signal) => (n === 1 ? hang(signal) : reply(b.model)));
    const pending = run(secret, { model: ASKED });
    await vi.advanceTimersByTimeAsync(FREE_ATTEMPT_TIMEOUT_MS - 1);
    expect(models).toEqual([ASKED]);
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).body.model).toBe("lab-0/gift:free");
  });

  it("answers 504 after 25 seconds when nothing responds", async () => {
    const { secret } = await freeKey();
    upstream((_b, _n, signal) => hang(signal));
    const start = Date.now();
    let took = 0;
    const pending = run(secret, { model: ASKED }).then((r) => {
      took = Date.now() - start;
      return r;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await pending).body.error.code).toBe("provider_timeout");
    expect(took).toBe(FREE_TOTAL_TIMEOUT_MS);
  });
});

describe("error messages", () => {
  it("never name OpenRouter", async () => {
    const [f, p] = [(await freeKey()).secret, (await paidKey()).secret];
    const texts: string[] = [];
    const add = async (...args: Parameters<typeof run>) => {
      const { res, body } = await run(...args);
      expect(res.status).toBeGreaterThanOrEqual(400);
      texts.push(body.error.message);
    };
    upstream(() => json({}, 500));
    await add(f, { model: "lab-x/paid" });
    await add(p, {}, { "X-OpenRouter-Key": "wrong" });
    for (const status of [400, 401, 402, 404, 429, 500, 504]) {
      upstream(() => json({ error: { message: "OpenRouter says no" } }, status));
      for (const headers of [{}, OWN]) {
        await add(p, { model: "lab-x/paid" }, headers);
        await add(f, { model: ASKED }, headers);
      }
    }
    vi.stubEnv("DAILY_LIVE_REQUEST_CAP", "0");
    await add(f);
    vi.stubEnv("OPENROUTER_API_KEY", "");
    await add(f);
    expect(texts.join("\n")).not.toMatch(/openrouter/i);
  });

  it("don't in the source either", () => {
    const source = readFileSync("src/app/api/v1/chat/completions/route.ts", "utf8");
    const calls = source.split("\n").filter((l) => l.includes("openAiError("));
    expect(calls.length).toBeGreaterThan(15);
    for (const line of calls) expect(line).not.toContain("OpenRouter");
  });
});
