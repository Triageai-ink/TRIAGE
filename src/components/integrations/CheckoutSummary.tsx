"use client";

import { useId } from "react";
import {
  CREDIT_PACKS,
  ROUTING_FEE_PERCENT,
  TREASURY_MISSING_NOTICE,
  formatDollars,
  paymentQuote,
  type CreditPack,
  type StackCost,
} from "@/lib/payments";

interface CheckoutSummaryProps {
  cost: StackCost;
  credit: CreditPack;
  onCredit: (credit: CreditPack) => void;
  /** Whether a treasury wallet is set up to receive payments. */
  canPay: boolean;
  /** The transaction of a payment already sent, when only the key is left to make. */
  paidTx?: string;
  disabled: boolean;
  onUseFree: () => void;
}

/** What the chosen models cost, right above the create button. */
export default function CheckoutSummary({ cost, credit, onCredit, canPay, paidTx, disabled, onUseFree }: CheckoutSummaryProps) {
  const id = useId();
  if (cost === "free" && !paidTx) {
    return (
      <div className="ig-pay ig-pay--free" role="status">
        <strong>Free key — $0 due</strong>
        <span>Every model you’ve chosen is free to run.</span>
      </div>
    );
  }

  const quote = paymentQuote(credit);
  return (
    <section className="ig-pay" aria-labelledby={`${id}-h`}>
      <div className="ig-pay__head">
        <h3 id={`${id}-h`} className="ig-pay__title">
          {paidTx ? "Payment sent" : "Pay for this key"}
        </h3>
        {!paidTx && (
          <div className="ig-pay__packs" role="radiogroup" aria-label="Key usage allowance">
            {CREDIT_PACKS.map((p) => (
              <label key={p} className={`lb-pill ig-pay__pack${credit === p ? " is-active" : ""}`}>
                <input type="radio" className="sr-only" name={`${id}-pack`} checked={credit === p} disabled={disabled} onChange={() => onCredit(p)} />${p}
              </label>
            ))}
          </div>
        )}
      </div>
      <dl className="ig-pay__lines" aria-live="polite">
        <div>
          <dt>Key usage allowance</dt>
          <dd>{formatDollars(quote.creditUsd)}</dd>
        </div>
        <div>
          <dt>Triage routing fee ({ROUTING_FEE_PERCENT}%)</dt>
          <dd>{formatDollars(quote.feeUsd)}</dd>
        </div>
        <div className="ig-pay__total">
          <dt>Total {paidTx ? "paid" : "due"} (USDC on Base)</dt>
          <dd>{formatDollars(quote.totalUsd)}</dd>
        </div>
      </dl>
      {paidTx ? (
        <p className="ig-pay__note">
          You won’t be charged again. Create your key to use this allowance.{" "}
          <a className="link-quiet" href={`https://basescan.org/tx/${paidTx}`} target="_blank" rel="noopener noreferrer">
            View payment
          </a>
        </p>
      ) : canPay ? (
        <p className="ig-pay__note">
          You pay once, straight from your wallet, for this API key only. There’s no Triage account balance to top up. Your wallet
          is the record: reconnect it anytime and your paid keys appear in the list below with what each has used, e.g. “$0.00 /{" "}
          {formatDollars(quote.creditUsd)} used”. Your wallet also pays a small Base network fee in ETH.{" "}
          <button type="button" className="ig-link" disabled={disabled} onClick={onUseFree}>
            Use free models instead
          </button>
        </p>
      ) : (
        <p className="ig-pay__notice" role="note">
          {TREASURY_MISSING_NOTICE}{" "}
          <button type="button" className="ig-link" disabled={disabled} onClick={onUseFree}>
            Use free models
          </button>
        </p>
      )}
    </section>
  );
}
