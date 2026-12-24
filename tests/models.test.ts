import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/models/route";
import { resetCatalogue, speedTier } from "@/server/models";
import type { ListModelsResponse } from "@/types/triage";
import { get, json, openRouterList } from "./helpers";

const list = async (query = ""): Promise<ListModelsResponse> => (await GET(get(query))).json();

beforeEach(() => {
  resetCatalogue();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/v1/models", () => {
  it("lists 200+ live models with provider, pricing, context and tier", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(openRouterList)));
    const body = await list();
    expect(body).toMatchObject({ source: "triage-router", stale: false, total: 245, count: 245 });
    expect(body.models[0]).toEqual({
      id: "openai/model-0",
      name: "Model 0",
      provider: "OpenAI",
      providerId: "openai",
      pricing: { inputPer1M: 1, outputPer1M: 3, blendedPer1M: 2 },
      contextLength: 128000,
      tier: "reasoning",
      triage_tier: "solid",
      free_tier: false,
      job_tags: ["coding", "trading", "writing"],
    });
    expect(body.models.find((m) => m.id === "acme/big:free")).toMatchObject({ free_tier: true, job_tags: ["writing"] });
    expect(body.models.find((m) => m.id === "acme/guard:free")).toMatchObject({ free_tier: true, job_tags: [] });
    expect(JSON.stringify(body)).not.toMatch(/openrouter/i);
    expect(body.models.find((m) => m.id === "cohere/command-r")).toMatchObject({ provider: "Cohere", pricing: { inputPer1M: 0 } });
  });

  it("filters by search, provider and tier", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(openRouterList)));
    expect((await list("?search=COMMAND%20cohere")).models.map((m) => m.id)).toEqual(["cohere/command-r"]);
    for (const p of ["xai", "x-ai", "xAI", "grok"]) expect((await list(`?provider=${p}`)).count).toBe(30);
    for (const p of ["mistral", "Mistral%20AI", "meta", "qwen"]) expect((await list(`?provider=${p}`)).count).toBe(30);
    expect((await list("?provider=openai&tier=fast")).count).toBe(15);
    expect((await list("?provider=openai&tier=reasoning")).count).toBe(15);
    expect((await list("?provider=nobody")).count).toBe(0);
    expect((await GET(get("?tier=slow"))).status).toBe(400);
  });

  it("caches the list and shares one fetch between requests", async () => {
    const fetchMock = vi.fn(async () => json(openRouterList));
    vi.stubGlobal("fetch", fetchMock);
    await Promise.all([list(), list(), list()]);
    await list("?search=x");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["unreachable", async () => Promise.reject(new Error("offline"))],
    ["erroring", async () => json({}, 500)],
    ["sending something else", async () => new Response("<html>")],
    ["sending an empty list", async () => json({ data: [] })],
  ])("falls back to the built-in models when OpenRouter is %s", async (_, answer) => {
    const fetchMock = vi.fn(answer);
    vi.stubGlobal("fetch", fetchMock);
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body: ListModelsResponse = await res.json();
    expect(body).toMatchObject({ source: "built-in", fetchedAt: null, total: 8 });
    expect((await list("?provider=anthropic")).count).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(1); // doesn't hammer OpenRouter while it's down
  });

  it("keeps serving the last good list when a refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubGlobal("fetch", vi.fn(async () => json(openRouterList)));
    await list();
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 503)));
    expect(await list()).toMatchObject({ source: "triage-router", stale: true, total: 245 });
  });

  it("tags speed tiers sensibly", () => {
    expect(speedTier("google/gemini-2.5-pro", true)).toBe("reasoning"); // "gemini" isn't "mini"
    expect(speedTier("google/gemini-2.5-flash", true)).toBe("fast");
    expect(speedTier("openai/o4-mini", true)).toBe("reasoning");
    expect(speedTier("openai/gpt-5-mini", true)).toBe("fast");
    expect(speedTier("deepseek/deepseek-r1:free", false)).toBe("reasoning");
    expect(speedTier("meta-llama/llama-3.3-70b-instruct", false)).toBe("fast");
  });
});
