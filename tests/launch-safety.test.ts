/** Rate limits, the daily cap on hosted calls, and the health route. */
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch as proxyMatches } from "next/experimental/testing/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as health } from "@/app/api/v1/health/route";
import { POST as execute } from "@/app/api/v1/router/execute/route";
import { config, proxy } from "@/proxy";
import { resetCounters } from "@/server/counters";
import { dailyCap } from "@/server/daily-cap";
import { resetCatalogue } from "@/server/models";
import { chat, json, mockProviders, post, signedIn, wallet } from "./helpers";

const EXECUTE = "/api/v1/router/execute";
const OWN_KEY = { byokKey: "sk-or-users-own-key-123", byokProvider: "openrouter" };

beforeEach(() => {
  resetCounters();
  resetCatalogue();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T18:00:00Z") });
  for (const name of ["OPENROUTER_API_KEY", "DAILY_LIVE_REQUEST_CAP", "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
    vi.stubEnv(name, "");
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const call = (path: string, { method = "GET", ip = "203.0.113.1" } = {}) =>
  proxy(new NextRequest(`http://localhost${path}`, { method, headers: { "x-forwarded-for": `${ip}, 10.0.0.1` } }));
async function statuses(n: number, send: () => Promise<Response>) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push((await send()).status);
  return out;
}
const times = (n: number, status: number) => Array<number>(n).fill(status);

/** A stand-in for Upstash's /multi-exec, shared like the real one. */
function fakeRedis() {
  const store = new Map<string, number>();
  const commands: unknown[][] = [];
  const answer = (init?: RequestInit) => {
    const batch = JSON.parse(String(init?.body)) as [string, string, ...unknown[]][];
    commands.push(...batch);
    return json(
      batch.map(([op, key]) => {
        if (op === "SET") return { result: store.has(key) ? null : (store.set(key, 0), "OK") };
        if (op === "INCR") return { result: store.set(key, store.get(key)! + 1).get(key) };
        return { result: 42_000 };
      }),
    );
  };
  return { store, commands, answer };
}
function useRedis() {
  vi.stubEnv("KV_REST_API_URL", "https://redis.test/");
  vi.stubEnv("KV_REST_API_TOKEN", "redis-token");
}

describe("rate limits", () => {
  it("allows 10 execute requests a minute, then answers 429 with Retry-After", async () => {
    const send = () => call(EXECUTE, { method: "POST" });
    expect(await statuses(10, send)).toEqual(times(10, 200));
    vi.advanceTimersByTime(15_000);
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("45");
    expect(await res.json()).toEqual({
      error: { code: "rate_limited", message: "Too many requests: the limit is 10 per minute. Try again in 45 seconds." },
    });
    vi.advanceTimersByTime(45_000);
    expect((await send()).status).toBe(200);
  });

  it("allows 60 requests a minute across the other routes, counted apart from execute", async () => {
    let i = 0;
    const paths = ["/api/v1/models", "/api/v1/health", "/api/v1/leaderboard"];
    const send = () => call(paths[i++ % 3]);
    expect(await statuses(61, send)).toEqual([...times(60, 200), 429]);
    expect((await call(EXECUTE, { method: "POST" })).status).toBe(200);
  });

  it.each([
    [EXECUTE, 10],
    ["/api/v1/router/simulate", 60],
    ["/api/v1/router/recommend", 60],
  ])("reports the limit and what's left on %s", async (path, limit) => {
    const send = () => call(path, { method: "POST" });
    const state = (res: Response) => ["Limit", "Remaining"].map((h) => res.headers.get(`X-RateLimit-${h}`));
    const first = await send();
    expect(state(first)).toEqual([String(limit), String(limit - 1)]);
    expect(first.headers.get("Retry-After")).toBeNull();
    await statuses(limit - 1, send);
    const res = await send();
    expect(res.status).toBe(429);
    expect(state(res)).toEqual([String(limit), "0"]);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect((await call("/api/v1/models")).status).toBe(200); // counted apart
  });

  it("limits the gateway by itself, with errors OpenAI SDKs understand", async () => {
    const send = () => call("/api/v1/chat/completions", { method: "POST" });
    await statuses(60, send);
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect((await res.json()).error).toMatchObject({ code: "rate_limited", type: "rate_limit_error", param: null });
    expect((await call("/api/v1/models")).status).toBe(200);
  });

  it("counts each IP separately", async () => {
    await statuses(11, () => call(EXECUTE, { method: "POST" }));
    expect((await call(EXECUTE, { method: "POST" })).status).toBe(429);
    expect((await call(EXECUTE, { method: "POST", ip: "203.0.113.2" })).status).toBe(200);
  });

  it("isn't dodged by writing the execute path another way", async () => {
    const paths = [EXECUTE, `${EXECUTE}/`, "/api/v1/router/%65xecute", `${EXECUTE}?a=1`];
    let i = 0;
    expect(await statuses(11, () => call(paths[i++ % 4], { method: "POST" }))).toEqual([...times(10, 200), 429]);
  });

  it("covers every API route and no page", () => {
    const covers = (url: string) => proxyMatches({ config, nextConfig: {}, url });
    for (const url of [EXECUTE, "/api/v1/health", "/api/v1/keys/abc"]) expect(covers(url)).toBe(true);
    for (const url of ["/", "/leaderboard", "/playground", "/router", "/integrations", "/docs", "/token"]) expect(covers(url)).toBe(false);
  });

  it("shares counts through Redis, and uses memory if Redis is down", async () => {
    useRedis();
    const redis = fakeRedis();
    const fetchMock = vi.fn(async (_: string, init?: RequestInit) => redis.answer(init));
    vi.stubGlobal("fetch", fetchMock);
    const send = () => call(EXECUTE, { method: "POST" });
    await statuses(5, send);
    resetCounters(); // what a second instance would see
    expect(await statuses(6, send)).toEqual([...times(5, 200), 429]);
    expect((await send()).headers.get("Retry-After")).toBe("42");
    expect(fetchMock.mock.calls[0][0]).toBe("https://redis.test/multi-exec");
    expect(redis.commands[0]).toEqual(["SET", "triage:rate:execute:203.0.113.1", 0, "PX", 60_000, "NX"]);

    fetchMock.mockImplementation(() => Promise.reject(new Error("down")));
    expect(await statuses(11, send)).toEqual([...times(10, 200), 429]);
  });
});

describe("daily cap on hosted calls", () => {
  const run = (body: object = {}) => execute(post({ mode: "auto", prompt: "What are the decimals of USDC?", ...body }, signedIn(wallet("safety"))));
  beforeEach(() => {
    vi.stubEnv("OPENROUTER_API_KEY", "server-key");
    vi.stubEnv("DAILY_LIVE_REQUEST_CAP", "2");
  });

  it("stops calling OpenRouter once the cap is reached, until midnight UTC", async () => {
    const { sent } = mockProviders(() => chat("ok"));
    expect(await statuses(2, run)).toEqual([200, 200]);
    const res = await run();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(String(6 * 60 * 60));
    const { error } = await res.json();
    expect(error.code).toBe("daily_cap_reached");
    expect(error.message).toContain("your own API key");
    expect(sent).toHaveLength(2);

    vi.setSystemTime(new Date("2026-12-23T00:00:00Z"));
    expect((await run()).status).toBe(200);
  });

  it("neither counts nor blocks requests with the user's own key", async () => {
    const { sent } = mockProviders(() => chat("ok"));
    expect(await statuses(3, () => run(OWN_KEY))).toEqual(times(3, 200));
    expect(await statuses(3, run)).toEqual([200, 200, 429]);
    expect((await run(OWN_KEY)).status).toBe(200);
    expect(sent.at(-1)!.headers.Authorization).toBe(`Bearer ${OWN_KEY.byokKey}`);
  });

  it("counts a request once even if it needs a backup, and skips ones that never go live", async () => {
    let n = 0;
    mockProviders(() => (n++ === 0 ? json({}, 500) : chat("ok")));
    expect((await run({ prompt: "" })).status).toBe(400);
    expect((await run({ mode: "manual", model: "nobody/nothing" })).status).toBe(400);
    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect((await run()).status).toBe(200); // sandbox reply
    vi.stubEnv("OPENROUTER_API_KEY", "server-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await statuses(3, run)).toEqual([200, 200, 429]);
  });

  it("defaults to 200, and 0 turns hosted calls off", async () => {
    for (const [value, cap] of [["", 200], ["lots", 200], ["-1", 200], ["1.5", 200], [" 50 ", 50], ["0", 0]] as const) {
      vi.stubEnv("DAILY_LIVE_REQUEST_CAP", value);
      expect(dailyCap()).toBe(cap);
    }
    const { sent } = mockProviders(() => chat("no"));
    expect((await run()).status).toBe(429);
    expect(sent).toHaveLength(0);
  });

  it("is shared through Redis, and refuses hosted calls if Redis is down", async () => {
    useRedis();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchMock } = mockProviders(() => chat("ok"));
    const providers = fetchMock.getMockImplementation()!;
    const redis = fakeRedis();
    let down = false;
    fetchMock.mockImplementation(async (url, init) => {
      if (!String(url).startsWith("https://redis.test")) return providers(url, init);
      if (down) throw new Error("redis-token");
      return redis.answer(init);
    });
    await run();
    resetCounters();
    expect(await statuses(2, run)).toEqual([200, 429]);
    expect([...redis.store]).toEqual([["triage:hosted-requests:2026-12-22", 3]]);

    down = true;
    const res = await run();
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("live_unavailable");
    expect((await run(OWN_KEY)).status).toBe(200);
    expect(JSON.stringify(errors.mock.calls)).not.toContain("redis-token");
  });
});

describe("GET /health", () => {
  it.each([["sk-or-server-secret", true], ["", false], ["  ", false]])("with key %j says liveAiConfigured: %s and nothing else", async (key, configured) => {
    vi.stubEnv("OPENROUTER_API_KEY", key);
    const res = health();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, liveAiConfigured: configured, databaseConfigured: false });
  });

  it("says databaseConfigured only when both Supabase settings are there, and never returns them", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.test");
    expect((await health().json()).databaseConfigured).toBe(false);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_x");
    expect(await health().json()).toEqual({ ok: true, liveAiConfigured: false, databaseConfigured: true });
  });
});
