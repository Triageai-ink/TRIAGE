"use client";

import { useId, useState } from "react";
import {
  DEFAULT_MONTHLY_SPEND,
  DISCOUNT_TIERS,
  MAX_MONTHLY_SPEND,
  SLIDER_MAX_SPEND,
  TRIAGE_PRICE_USD,
  formatMoney,
  formatTokens,
  getDiscountTier,
  parseSpend,
  savingsFor,
  type DiscountTier,
  type TierId,
} from "@/lib/token";

const group = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export default function DiscountCalculator({ walletTier }: { walletTier: DiscountTier | null }) {
  const id = useId();
  const [spendText, setSpendText] = useState(group.format(DEFAULT_MONTHLY_SPEND));
  const [lastValid, setLastValid] = useState(DEFAULT_MONTHLY_SPEND);
  // null: follow the connected wallet's tier (Builder when there is none)
  const [picked, setPicked] = useState<TierId | null>(null);

  const parsed = parseSpend(spendText);
  const spend = parsed ?? lastValid;
  const tier = getDiscountTier(picked ?? walletTier?.id ?? "builder");
  const s = savingsFor(spend, tier.discountPct);
  const error = parsed === null ? `Enter an amount from $0 to ${formatMoney(MAX_MONTHLY_SPEND)}.` : null;

  const onText = (v: string) => {
    setSpendText(v);
    const n = parseSpend(v);
    if (n !== null) setLastValid(n);
  };

  return (
    <section className="lb-panel rt-panel tk-calc" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Savings calculator
        </h2>
        <span className="rt-panel__hint">No wallet needed</span>
      </div>

      <div className="tk-calc__inputs">
        <div className="tk-field">
          <label htmlFor={`${id}-spend`} className="ig-label">
            Monthly AI spend (USD)
          </label>
          <div className="ig-money">
            <span aria-hidden="true">$</span>
            <input
              id={`${id}-spend`}
              className="ig-input tk-spend"
              inputMode="decimal"
              autoComplete="off"
              value={spendText}
              onChange={(e) => onText(e.target.value)}
              onBlur={() => parsed !== null && setSpendText(group.format(parsed))}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-spend-err` : undefined}
            />
          </div>
          <input
            type="range"
            className="tk-range"
            min={0}
            max={SLIDER_MAX_SPEND}
            step={50}
            value={Math.min(spend, SLIDER_MAX_SPEND)}
            onChange={(e) => onText(group.format(Number(e.target.value)))}
            aria-label="Monthly AI spend"
            aria-valuetext={formatMoney(spend)}
            style={{ ["--pct" as string]: `${(Math.min(spend, SLIDER_MAX_SPEND) / SLIDER_MAX_SPEND) * 100}%` }}
          />
          <div className="tk-range__scale" aria-hidden="true">
            <span>$0</span>
            <span>{formatMoney(SLIDER_MAX_SPEND)}+</span>
          </div>
          {error && (
            <p id={`${id}-spend-err`} className="ig-error">
              {error}
            </p>
          )}
        </div>

        <div className="tk-field">
          <span id={`${id}-tier`} className="ig-label">
            Discount tier
          </span>
          <div className="rt-seg tk-seg" role="radiogroup" aria-labelledby={`${id}-tier`}>
            {DISCOUNT_TIERS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={tier.id === t.id}
                className={`lb-pill${tier.id === t.id ? " is-active" : ""}`}
                onClick={() => setPicked(t.id)}
              >
                {t.name} {t.discountPct}%
              </button>
            ))}
          </div>
          <p className="tk-sub tk-calc__tiernote">
            {walletTier && tier.id === walletTier.id
              ? "Your wallet’s current tier."
              : `Needs ${formatTokens(tier.minBalance)} TRIAGE held (≈ ${formatMoney(tier.minBalance * TRIAGE_PRICE_USD)} at placeholder price).`}
          </p>
        </div>
      </div>

      <dl className="tk-results" aria-live="polite">
        <div className="tk-result">
          <dt>Standard (USDC)</dt>
          <dd>
            {formatMoney(s.standard)}
            <span>/mo</span>
          </dd>
          <span className="tk-cmp" aria-hidden="true">
            <span className="tk-cmp__fill tk-cmp__fill--muted" style={{ width: "100%" }} />
          </span>
        </div>
        <div className="tk-result">
          <dt>With $TRIAGE ({tier.discountPct}% off)</dt>
          <dd>
            {formatMoney(s.discounted)}
            <span>/mo</span>
          </dd>
          <span className="tk-cmp" aria-hidden="true">
            <span className="tk-cmp__fill" style={{ width: `${100 - tier.discountPct}%` }} />
          </span>
        </div>
        <div className="tk-result tk-result--save">
          <dt>Monthly savings</dt>
          <dd>{formatMoney(s.monthly)}</dd>
        </div>
        <div className="tk-result tk-result--save">
          <dt>Annual savings</dt>
          <dd>{formatMoney(s.annual)}</dd>
        </div>
      </dl>
    </section>
  );
}
