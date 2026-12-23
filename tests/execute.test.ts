import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/router/execute/route";
import { resetCatalogue } from "@/server/models";
import type { RouterExecuteResponse } from "@/types/triage";
import { chat, json, mockProviders, post, signedIn, wallet } from "./helpers";

const PROMPT = "What are the decimals of USDC?";
const CRITICAL = "Is this token safe to approve?";
const KEY = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const SEED = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const OWN = "sk-or-users-own-key-123";

async function execute(body: Record<string, unknown>) {
  const res = await POST(post({ mode: "auto", prompt: PROMPT, ...body }, signedIn(wallet("execute"))));
  const text = await res.text();
  return { status: res.status, text, ok: JSON.parse(text) as RouterExecuteResponse, error: JSON.parse(text).error };
}

let logs: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  resetCatalogue();
  vi.stubEnv("OPENROUTER_API_KEY", "");
  logs = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const logged = () => JSON.stringify(logs.flatMap((l) => l.mock.calls));

describe("secret shield", () => {
  it.each([
    ["a seed phrase", { prompt: `help: ${SEED}` }],
    ["a private key", { prompt: `0x${KEY}` }],
    ["a private key pasted as the API key", { byokKey: KEY, byokProvider: "openai" }],
    ["a private key pasted as the model", { mode: "manual", model: KEY }],
  ])("refuses %s before anything is sent", async (_, body) => {
    vi.stubEnv("OPENROUTER_API_KEY", "server-key");
    const { fetchMock } = mockProviders(() => chat("no"));
    const r = await execute({ byokKey: OWN, byokProvider: "openrouter", ...body });
    expect(r.status).toBe(400);
    expect(r.error.code).toBe("secret_detected");
    expect(r.text).not.toContain(KEY);
    expect(r.text).not.toContain("sausage");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged()).toBe("[]");
  });
});

describe("sandbox mode", () => {
  it("explains how to go live and calls nothing", async () => {
    const { fetchMock } = mockProviders(() => chat("no"));
    const r = await execute({});
    expect(r.status).toBe(200);
    expect(r.ok).toMatchObject({ live: false, modelUsed: null, routeDecision: { tier: "trivial" } });
    expect(r.ok.reply).toContain("OPENROUTER_API_KEY");
    expect(r.ok.reply).toContain("your own API key");
    expect(Object.keys(r.ok).sort()).toEqual(["fallbackUsed", "live", "modelUsed", "reply", "routeDecision"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the server's OpenRouter key", () => {
  beforeEach(() => vi.stubEnv("OPENROUTER_API_KEY", "server-key"));

  it("runs the router's pick", async () => {
    const { sent } = mockProviders(() => chat("6 decimals", "anthropic/claude-opus-5.6"));
    const r = await execute({ prompt: CRITICAL, policyId: "max-security" });
    expect(r.ok).toMatchObject({
      reply: "6 decimals",
      modelUsed: "anthropic/claude-opus-5.6",
      live: true,
      routeDecision: { tier: "critical", selectedModelId: "claude-opus-5-6", fallbackUsed: false },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(sent[0].headers.Authorization).toBe("Bearer server-key");
    expect(sent[0].body).toMatchObject({ model: "anthropic/claude-opus-5.6", max_tokens: 4096 });
    expect(sent[0].body.messages).toEqual([{ role: "user", content: CRITICAL }]);
  });

  it.each([
    ["returns an error", () => json({ error: {} }, 503)],
    ["is rate limited", () => json({}, 429)],
    ["isn't available", () => json({}, 404)],
    ["hides an error in a 200", () => json({ error: { message: "x" } })],
    ["answers with nothing", () => chat("  ")],
    ["can't be reached", () => Promise.reject(new Error("offline"))],
  ])("moves to a backup when the first model %s", async (_, fail) => {
    let n = 0;
    const { sent } = mockProviders(() => (n++ === 0 ? fail() : chat("from backup")));
    const { ok } = await execute({});
    expect(ok).toMatchObject({ reply: "from backup", live: true, routeDecision: { fallbackUsed: true } });
    expect(ok.routeDecision.failedModelId).not.toBe(ok.routeDecision.selectedModelId);
    expect(sent[1].body.model).not.toBe(sent[0].body.model);
    expect(logged()).not.toContain(PROMPT);
    expect(logged()).not.toContain("server-key");
  });

  it("gives up after three models with a clear error", async () => {
    const { sent } = mockProviders(() => json({}, 500));
    const r = await execute({});
    expect(r.status).toBe(502);
    expect(r.error.code).toBe("provider_unavailable");
    expect(sent).toHaveLength(3);
  });

  it("doesn't retry when the key itself is rejected", async () => {
    const { sent } = mockProviders(() => json({}, 401));
    expect((await execute({})).status).toBe(502);
    expect(sent).toHaveLength(1);
  });

  it.each([
    ["a 402", () => json({ error: { code: 402, message: "Insufficient credits" } }, 402)],
    ["a 402 inside a 200", () => json({ error: { code: 402, message: "Insufficient credits" } })],
    ["the key's own limit", () => json({ error: { code: 403, message: "Key limit exceeded (total limit)" } }, 403)],
  ])("answers with a free model when credit runs out: %s", async (_, broke) => {
    const { sent } = mockProviders((r) => (r.body.model.endsWith(":free") ? chat("free answer", r.body.model) : broke()));
    const { status, ok } = await execute({ prompt: CRITICAL });
    expect(status).toBe(200);
    expect(ok).toMatchObject({
      reply: "free answer",
      live: true,
      fallbackUsed: true,
      modelUsed: "google/gemma-4-31b-it:free",
      routeDecision: {
        selectedModelId: "google/gemma-4-31b-it:free",
        fallbackUsed: true,
        failedModelId: "claude-opus-5-6",
        estimatedCostUsd: 0,
      },
    });
    expect(ok.note).toContain("free model Gemma 4 31B answered instead");
    expect(ok.routeDecision.reason).toContain(ok.note);
    expect(sent).toHaveLength(2); // no other paid model is tried
  });

  it("tries the next free model, and never a paid or non-chat one", async () => {
    const { sent } = mockProviders((r) => (r.body.model.endsWith(":free") ? json({}, 429) : json({}, 402)));
    const r = await execute({});
    expect(r.error.code).toBe("provider_rate_limited");
    expect(sent.slice(1).map((s) => s.body.model)).toEqual(["google/gemma-4-31b-it:free", "acme/big:free", "acme/small:free"]);
  });

  it("falls back to a free model in manual mode, without repeating the one that failed", async () => {
    const model = "google/gemma-4-31b-it:free";
    const { sent } = mockProviders((r) => (r.body.model === model ? json({}, 402) : chat("ok", r.body.model)));
    const { ok } = await execute({ mode: "manual", model });
    expect(ok).toMatchObject({ modelUsed: "acme/big:free", fallbackUsed: true, routeDecision: { failedModelId: model } });
    expect(sent).toHaveLength(2);
  });

  it("still knows a free model when the model list is down", async () => {
    const { fetchMock } = mockProviders((r) => (r.body.model.endsWith(":free") ? chat("ok", r.body.model) : json({}, 402)));
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url, init) => (init?.method === "POST" ? answer(url, init) : json({}, 500)));
    expect((await execute({})).ok).toMatchObject({ modelUsed: "google/gemma-4-31b-it:free", routeDecision: { estimatedCostUsd: 0 } });
  });

  it("gives up if free models are refused for credit too", async () => {
    const { sent } = mockProviders(() => json({}, 402));
    expect((await execute({})).error.code).toBe("provider_no_credit");
    expect(sent).toHaveLength(2);
  });

  it("runs any catalogue model in manual mode, with a router backup", async () => {
    let n = 0;
    const { sent } = mockProviders(() => (n++ === 0 ? json({}, 500) : chat("ok")));
    const { ok } = await execute({ mode: "manual", model: "qwen/model-4" });
    expect(sent[0].body.model).toBe("qwen/model-4");
    expect(ok.routeDecision).toMatchObject({ fallbackUsed: true, failedModelId: "qwen/model-4" });
  });

  it("prices manual models from the live catalogue", async () => {
    mockProviders(() => chat("ok"));
    const { routeDecision: d } = (await execute({ mode: "manual", model: "qwen/model-4" })).ok;
    expect(d.selectedModelId).toBe("qwen/model-4");
    expect(d.estimatedCostUsd).toBeCloseTo((d.tokens.input * 1 + d.tokens.output * 3) / 1e6);
  });

  it("refuses unknown models", async () => {
    const { sent } = mockProviders(() => chat("no"));
    const r = await execute({ mode: "manual", model: "nobody/nothing" });
    expect(r.status).toBe(400);
    expect(r.error.code).toBe("invalid_model");
    expect(sent).toHaveLength(0);
  });
});

describe("the user's own key", () => {
  it.each([
    ["openrouter", "https://openrouter.ai/api/v1/chat/completions", /^[\w-]+\//],
    ["openai", "https://api.openai.com/v1/chat/completions", /^gpt-5$/],
    ["google", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", /^gemini-pro-latest$/],
    ["xai", "https://api.x.ai/v1/chat/completions", /^grok-4\.7$/],
  ])("goes straight to %s and replaces the server's key", async (byokProvider, url, model) => {
    vi.stubEnv("OPENROUTER_API_KEY", "server-key");
    const { sent } = mockProviders(() => chat("hi"));
    const { ok } = await execute({ prompt: CRITICAL, byokKey: OWN, byokProvider });
    expect(ok.live).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(url);
    expect(sent[0].headers.Authorization).toBe(`Bearer ${OWN}`);
    expect(sent[0].body.model).toMatch(model);
    expect(JSON.stringify(sent)).not.toContain("server-key");
  });

  it.each([
    [402, 400, "byok_no_credit"],
    [401, 401, "byok_rejected"],
  ])("never falls back to a free model or the server's key on HTTP %i", async (from, status, code) => {
    vi.stubEnv("OPENROUTER_API_KEY", "server-key");
    const { sent } = mockProviders(() => json({}, from));
    const r = await execute({ byokKey: OWN, byokProvider: "openrouter" });
    expect(r.status).toBe(status);
    expect(r.error.code).toBe(code);
    expect(sent).toHaveLength(1);
  });

  it("accepts a real-format OpenRouter key, which contains 64 hex characters", async () => {
    mockProviders(() => chat("hi"));
    expect((await execute({ byokKey: `sk-or-v1-${KEY}` })).ok.live).toBe(true);
    expect((await execute({ prompt: `my key: sk-or-v1-${KEY}` })).error.code).toBe("secret_detected");
  });

  it("says when a newer model stands in for a retired one", async () => {
    mockProviders(() => chat("hi"));
    const { ok } = await execute({ byokKey: OWN, byokProvider: "xai" });
    expect(ok.routeDecision.reason).toContain("Grok 4 is no longer offered, so Grok 4.7 runs in its place");
  });

  it("speaks Anthropic's format", async () => {
    const { sent } = mockProviders(() =>
      json({ model: "claude-x", content: [{ type: "thinking", thinking: "…" }, { type: "text", text: "hello" }] }),
    );
    const { ok } = await execute({ byokKey: OWN, byokProvider: "anthropic", mode: "manual", model: "anthropic/claude-haiku-4.5" });
    expect(ok).toMatchObject({ reply: "hello", modelUsed: "claude-x", live: true });
    expect(sent[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(sent[0].headers).toMatchObject({ "x-api-key": OWN, "anthropic-version": "2023-06-01" });
    expect(sent[0].body).toMatchObject({ model: "claude-haiku-4-5", max_tokens: 4096 });
  });

  it("never logs or returns the key or prompt, even when the provider repeats them", async () => {
    mockProviders(() => json({ error: { message: `bad key ${OWN} for ${PROMPT}` } }, 401));
    const r = await execute({ byokKey: OWN, byokProvider: "openai" });
    expect(r.status).toBe(401);
    expect(r.error.code).toBe("byok_rejected");
    expect(r.text).not.toContain(OWN);
    expect(r.text).not.toContain(PROMPT);
    mockProviders(() => json({}, 500));
    await execute({ byokKey: OWN, byokProvider: "openai" });
    expect(logged()).toBe("[]");
  });

  it("only runs the chosen model in manual mode", async () => {
    const { sent } = mockProviders(() => json({}, 500));
    await execute({ byokKey: OWN, byokProvider: "openrouter", mode: "manual", model: "gpt-5" });
    expect(sent.map((s) => s.body.model)).toEqual(["openai/gpt-5"]);
  });

  it("won't run another provider's model", async () => {
    mockProviders(() => chat("no"));
    for (const model of ["anthropic/claude-haiku-4.5", "claude-opus-5-6"]) {
      const r = await execute({ byokKey: OWN, byokProvider: "openai", mode: "manual", model });
      expect(r.error.code).toBe("invalid_model");
    }
  });
});

describe("validation", () => {
  it.each([
    ["an empty prompt", { prompt: "  " }],
    ["a long prompt", { prompt: "a".repeat(2001) }],
    ["an unknown mode", { mode: "turbo" }],
    ["manual mode without a model", { mode: "manual" }],
    ["a key with an unclear provider", { byokKey: "sk-something-123" }],
    ["an unknown provider", { byokKey: OWN, byokProvider: "acme" }],
    ["a key with line breaks", { byokKey: "sk-or-abc\r\nX: y", byokProvider: "openai" }],
  ])("rejects %s", async (_, body) => {
    const { fetchMock } = mockProviders(() => chat("no"));
    const r = await execute(body);
    expect(r.status).toBe(400);
    expect(r.error.code).toBe("invalid_request");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
