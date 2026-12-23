import Link from "next/link";

const PHASES = ["Phase 2", "Phase 3"];

/** What Triage does today, and two quiet teasers for what comes next. */
export default function FeatureCards() {
  return (
    <section className="hm-features" aria-labelledby="hm-features-title">
      <h2 id="hm-features-title" className="sr-only">
        What Triage does
      </h2>
      <ul className="hm-features__list">
        <li>
          <Link className="hm-card" href="/router">
            <span className="hm-card__icon" aria-hidden="true">
              {/* one path splitting into two */}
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
                <circle cx="5" cy="12" r="2" />
                <circle cx="19" cy="6" r="2" />
                <circle cx="19" cy="18" r="2" />
                <path d="M7 12h2c4 0 3-6 8-6M9 12c4 0 3 6 8 6" />
              </svg>
            </span>
            <span className="hm-card__title">Unified API / Smart Router</span>
            <span className="hm-card__body">Pick up to 10 models, route automatically, and combine them into one key.</span>
            <span className="hm-card__cta" aria-hidden="true">
              Open <span className="hm-card__arrow">→</span>
            </span>
          </Link>
        </li>
        {PHASES.map((phase) => (
          <li key={phase}>
            <div className="hm-card hm-card--soon">
              <span className="hm-card__badge">Soon</span>
              <span className="hm-card__title">{phase}</span>
              <span className="hm-card__body">Coming soon. Stay tuned.</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
