import Link from "next/link";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";

const CARDS = [
  {
    title: "Unified API",
    body: "One OpenAI-compatible endpoint across fast and reasoning models.",
    href: "/integrations?tab=api",
  },
  {
    title: "MCP Server",
    body: "Drop-in routing and crypto-trap tools for Cursor, Claude Desktop, and custom agents.",
    href: "/integrations?tab=mcp",
  },
  {
    title: "x402 Agent Pay",
    body: PHASE2_TOKEN_ENABLED
      ? "Autonomous HTTP 402 pay-per-call with USDC or $TRIAGE discounts."
      : "Autonomous HTTP 402 pay-per-call with USDC on Base.",
    href: "/integrations?tab=x402",
  },
] as const;

/** Three ways in: each card opens its Integrations Hub tab. */
export default function IntegrationTrio() {
  return (
    <section className="hm-trio" aria-labelledby="hm-trio-title">
      <h2 id="hm-trio-title" className="sr-only">
        One integration, three ways in
      </h2>
      <ul className="hm-trio__list">
        {CARDS.map((c) => (
          <li key={c.href}>
            <Link className="hm-card" href={c.href}>
              <span className="hm-card__title">{c.title}</span>
              <span className="hm-card__body">{c.body}</span>
              <span className="hm-card__cta" aria-hidden="true">
                Open <span className="hm-card__arrow">→</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
