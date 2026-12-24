/** The launch switches: off by default, everything back when set to "true". */
import { afterEach, describe, expect, it, vi } from "vitest";
import { get, post } from "./helpers";

/** Pages that are gone, whatever the switches say. `permanent: false` is HTTP 307. */
const GONE = [
  { source: "/playground", destination: "/router", permanent: false },
  { source: "/token", destination: "/", permanent: false },
];

/** Loads the modules afresh, because the switches are read once on import. */
async function load(leaderboard?: string, token = leaderboard) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_ENABLE_LEADERBOARD", leaderboard);
  vi.stubEnv("NEXT_PUBLIC_ENABLE_PHASE2_TOKEN", token);
  const { default: config } = await import("../next.config");
  const { NAV_LINKS } = await import("@/components/SiteNav");
  const { GET: testQuote } = await import("@/app/api/v1/x402/test-quote/route");
  const { GET: board } = await import("@/app/api/v1/leaderboard/route");
  const { GET: tier } = await import("@/app/api/v1/token/tier/route");
  const bounties = await import("@/app/api/v1/bounties/submissions/route");
  const { POST: claim } = await import("@/app/api/v1/bounties/submissions/[id]/claim/route");
  const answers = async () => {
    const all: Record<string, Response> = {
      leaderboard: await board(),
      tier: await tier(get("?address=nope")),
      quote: testQuote(get("?asset=triage")),
      list: await bounties.GET(get()),
      submit: await bounties.POST(post({})),
      claim: await claim(post({}), { params: Promise.resolve({ id: "ST-0001" }) }),
    };
    return Object.fromEntries(Object.entries(all).map(([k, r]) => [k, r.status]));
  };
  return { config, redirects: await config.redirects!(), nav: NAV_LINKS.map((l) => l.label), testQuote, answers };
}
/** What each hidden route answers here when it is on. The bad requests prove that the real handler ran. */
const ON = { leaderboard: 200, tier: 400, quote: 402, list: 200, submit: 400, claim: 400 };
const OFF = Object.fromEntries(Object.keys(ON).map((k) => [k, 404]));

afterEach(() => vi.unstubAllEnvs());

describe("launch switches", () => {
  it.each([undefined, "", "false"])("hides the leaderboard and the Phase 2 API when set to %j", async (value) => {
    const { redirects, nav, testQuote, answers } = await load(value);
    expect(redirects).toEqual([...GONE, { source: "/leaderboard", destination: "/", permanent: false }]);
    expect(nav).toEqual(["Home", "Router", "Integrations", "Docs"]);

    expect(await answers()).toEqual(OFF);
    expect(await (await testQuote(get())).json()).toEqual({ error: { code: "not_found", message: "Not found." } });
  });

  it("locks each feature's API with its own switch", async () => {
    expect(await (await load("true", "false")).answers()).toEqual({ ...OFF, leaderboard: ON.leaderboard });
    expect(await (await load("false", "true")).answers()).toEqual({ ...ON, leaderboard: 404 });
  });

  it("sends the security headers with every answer", async () => {
    const { config } = await load();
    expect(await config.headers!()).toEqual([
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
    ]);
  });

  it('brings both back when set to "true"', async () => {
    const { redirects, nav, testQuote, answers } = await load("true");
    expect(await answers()).toEqual(ON);
    expect(redirects).toEqual(GONE);
    expect(nav).toEqual(["Home", "Router", "Integrations", "Docs", "Leaderboard"]);

    const res = testQuote(get("?asset=triage"));
    const body = await res.json();
    expect(res.status).toBe(402);
    expect(body.quote.assetSymbol).toBe("TRIAGE");
    expect(body.paymentRequired.accepts).toHaveLength(2);
  });
});
