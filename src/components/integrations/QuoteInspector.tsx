"use client";

import { useId } from "react";
import type { X402Quote } from "@/types/triage";
import {
  ASSETS,
  PAY_ASSETS,
  PRICE_PER_REQUEST_USD,
  TRIAGE_REFERENCE_PRICE_USD,
  formatUnits,
  usdToPay,
  type PayAsset,
} from "@/lib/x402";
import { formatUsd } from "@/lib/router-sim";

interface QuoteInspectorProps {
  quote: X402Quote;
  asset: PayAsset;
  onAsset: (a: PayAsset) => void;
  secondsLeft: number;
  onNewQuote: () => void;
}

/** Shortens addresses, and leaves the names that stand in for missing ones whole. */
const short = (addr: string) => (addr.startsWith("0x") ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr);

export default function QuoteInspector({ quote, asset, onAsset, secondsLeft, onNewQuote }: QuoteInspectorProps) {
  const id = useId();
  const a = ASSETS[asset];
  const usd = usdToPay(asset);
  const saved = PRICE_PER_REQUEST_USD - usd;
  const mm = Math.floor(secondsLeft / 60);
  const ss = String(secondsLeft % 60).padStart(2, "0");

  return (
    <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          HTTP 402 quote
        </h2>
        <span className="rt-tag rt-tag--sim">Sandbox · /api/v1/x402/test-quote</span>
      </div>

      <div className="ig-quote">
        <div className="ig-quote__main">
          <span id={`${id}-asset`} className="ig-label">
            Pay with
          </span>
          {PAY_ASSETS.length > 1 ? (
            <div className="rt-seg ig-seg ig-seg--2" role="radiogroup" aria-labelledby={`${id}-asset`}>
              {PAY_ASSETS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={asset === k}
                  className={`lb-pill${asset === k ? " is-active" : ""}`}
                  onClick={() => onAsset(k)}
                >
                  {ASSETS[k].label}
                  {ASSETS[k].discountPct > 0 && ` −${ASSETS[k].discountPct}%`}
                </button>
              ))}
            </div>
          ) : (
            <span className="wl-net">{a.label}</span>
          )}

          <div className="ig-amount" aria-live="polite">
            <span className="ig-amount__value">
              {formatUnits(quote.maxAmountRequired, a.decimals)} {a.symbol}
            </span>
            <span className="ig-amount__usd">
              ≈ {formatUsd(usd)} per request
              {saved > 0 && (
                <>
                  {" "}
                  · <strong>{a.discountPct}% off</strong>, saves {formatUsd(saved)}
                </>
              )}
            </span>
          </div>

          <p className={`ig-expiry${secondsLeft === 0 ? " is-expired" : ""}`}>
            {secondsLeft > 0 ? (
              <>
                Quote expires in{" "}
                <time dateTime={quote.expiresAt}>
                  {mm}:{ss}
                </time>
              </>
            ) : (
              "Quote expired."
            )}{" "}
            <button type="button" className="ig-link" onClick={onNewQuote}>
              New quote
            </button>
          </p>
        </div>

        <dl className="ig-fields">
          <div>
            <dt>quoteId</dt>
            <dd><code>{quote.quoteId}</code></dd>
          </div>
          <div>
            <dt>scheme</dt>
            <dd><code>{quote.scheme}</code></dd>
          </div>
          <div>
            <dt>network</dt>
            <dd><code>{quote.network}</code> <span className="lb-muted">Base</span></dd>
          </div>
          <div>
            <dt>asset</dt>
            <dd>
              <code title={quote.asset}>{short(quote.asset)}</code> <span className="lb-muted">{quote.assetSymbol}</span>
              {a.placeholder && <span className="rt-tag rt-tag--warn">Placeholder</span>}
            </dd>
          </div>
          <div>
            <dt>maxAmountRequired</dt>
            <dd><code>{quote.maxAmountRequired}</code></dd>
          </div>
          <div>
            <dt>payTo</dt>
            <dd><code title={quote.payTo}>{short(quote.payTo)}</code></dd>
          </div>
          <div>
            <dt>resource</dt>
            <dd><code>POST {new URL(quote.resource).pathname}</code></dd>
          </div>
          <div>
            <dt>maxTimeoutSeconds</dt>
            <dd><code>{quote.maxTimeoutSeconds}</code></dd>
          </div>
        </dl>
      </div>

      {a.placeholder && (
        <p className="ig-note">
          $TRIAGE isn’t deployed yet: it has no token address, and the amount uses a simulated
          reference price of {formatUsd(TRIAGE_REFERENCE_PRICE_USD)} per TRIAGE. The token must support
          EIP-3009 for this flow.
        </p>
      )}
    </section>
  );
}
