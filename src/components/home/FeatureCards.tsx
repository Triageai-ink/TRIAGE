import Link from "next/link";
import type { ReactNode } from "react";

const CARDS: { title: string; body: string; href: string; icon: ReactNode }[] = [
  {
    title: "Unified API",
    body: "Combine up to 10 models behind one key for any app or bot.",
    href: "/integrations",
    // stacked layers
    icon: (
      <>
        <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z" />
        <path d="m3 12 9 4.5 9-4.5" />
        <path d="m3 16.5 9 4.5 9-4.5" />
      </>
    ),
  },
  {
    title: "Smart Router",
    body: "Ranks 488 models by cost, speed, and quality for your exact job.",
    href: "/playground",
    // one path splitting into two
    icon: (
      <>
        <circle cx="5" cy="12" r="2" />
        <circle cx="19" cy="6" r="2" />
        <circle cx="19" cy="18" r="2" />
        <path d="M7 12h2c4 0 3-6 8-6M9 12c4 0 3 6 8 6" />
      </>
    ),
  },
  {
    title: "Wallet Shield",
    body: "Blocks seed phrases and private keys before they ever reach an AI.",
    href: "/playground",
    // shield with a tick
    icon: (
      <>
        <path d="M12 3 5 5.5v5.8c0 4.4 2.9 8 7 9.7 4.1-1.7 7-5.3 7-9.7V5.5L12 3Z" />
        <path d="m9 11.8 2.2 2.2 3.9-4.2" />
      </>
    ),
  },
];

/** What Triage does today: each card opens the page where it lives. */
export default function FeatureCards() {
  return (
    <section className="hm-features" aria-labelledby="hm-features-title">
      <h2 id="hm-features-title" className="sr-only">
        What Triage does
      </h2>
      <ul className="hm-features__list">
        {CARDS.map((c) => (
          <li key={c.title}>
            <Link className="hm-card" href={c.href}>
              <span className="hm-card__icon" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {c.icon}
                </svg>
              </span>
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
