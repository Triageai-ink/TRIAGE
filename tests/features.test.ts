/** The launch switches: off by default, everything back when set to "true". */
import { afterEach, describe, expect, it, vi } from "vitest";
import { get } from "./helpers";

/** Always on. `permanent: false` is HTTP 307. */
const PLAYGROUND = { source: "/playground", destination: "/router", permanent: false };

/** Loads the modules afresh, because the switches are read once on import. */
async function load(value?: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_ENABLE_LEADERBOARD", value);
  vi.stubEnv("NEXT_PUBLIC_ENABLE_PHASE2_TOKEN", value);
  const { default: config } = await import("../next.config");
  const { NAV_LINKS } = await import("@/components/SiteNav");
  const { GET: testQuote } = await import("@/app/api/v1/x402/test-quote/route");
  return { redirects: await config.redirects!(), nav: NAV_LINKS.map((l) => l.label), testQuote };
}

afterEach(() => vi.unstubAllEnvs());

describe("launch switches", () => {
  it.each([undefined, "", "false"])("hides the leaderboard and token when set to %j", async (value) => {
    const { redirects, nav, testQuote } = await load(value);
    expect(redirects).toEqual([
      PLAYGROUND,
      { source: "/leaderboard", destination: "/", permanent: false },
      { source: "/token", destination: "/", permanent: false },
    ]);
    expect(nav).toEqual(["Home", "Router", "Integrations", "Docs"]);

    const res = testQuote(get());
    const body = await res.json();
    expect(res.status).toBe(402);
    expect(body.quote.assetSymbol).toBe("USDC");
    expect(body.paymentRequired.accepts).toHaveLength(1);
    expect(testQuote(get("?asset=triage")).status).toBe(400);
  });

  it('brings both back when set to "true"', async () => {
    const { redirects, nav, testQuote } = await load("true");
    expect(redirects).toEqual([PLAYGROUND]);
    expect(nav).toEqual(["Home", "Router", "Integrations", "Docs", "Leaderboard", "Token"]);

    const res = testQuote(get("?asset=triage"));
    const body = await res.json();
    expect(res.status).toBe(402);
    expect(body.quote.assetSymbol).toBe("TRIAGE");
    expect(body.paymentRequired.accepts).toHaveLength(2);
  });
});
