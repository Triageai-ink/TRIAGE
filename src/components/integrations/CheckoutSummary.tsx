"use client";

import { useId } from "react";
import { REQUESTS_PER_MILLION, ROUTING_FEE_PERCENT, TREASURY_MISSING_NOTICE, formatDollars, paymentQuote } from "@/lib/payments";
import type { PendingPayment } from "@/lib/usdc-checkout";

interface CheckoutSummaryProps {
  /** The chosen models' prices added up, in USD. */
  subtotal: number;
  modelCount: number;
  /** Whether one of the models charges per request instead of per token. */
  perRequest: boolean;
  /** Whether a treasury wallet is set up to receive payments. */
  canPay: boolean;
  /** A payment already sent, when only the key is left to make. */
  paid?: PendingPayment;
  disabled: boolean;
  onUseFree: () => void;
}

/** What the chosen models cost, right above the create button. Follows every change to the stack. */
export default function CheckoutSummary({ subtotal, modelCount, perRequest, canPay, paid, disabled, onUseFree }: CheckoutSummaryProps) {
  const id = useId();
  if (subtotal === 0) {
    return (
      <div className="ig-pay ig-pay--free" role="status">
        <strong>$0.00 — Free key</strong>
        <span>
          Every model you’ve chosen is free to run.
          {paid && ` The ${formatDollars(paid.totalUsd)} you already sent stays ready for your next paid key.`}
        </span>
      </div>
    );
  }

  const quote = paymentQuote(subtotal);
  return (
    <section className="ig-pay" aria-labelledby={`${id}-h`}>
      <div className="ig-pay__head">
        <h3 id={`${id}-h`} className="ig-pay__title">
          {paid ? "Payment sent" : "Pay for this key"}
        </h3>
      </div>
      <dl className="ig-pay__lines" aria-live="polite">
        <div>
          <dt>
            {modelCount === 1 ? "1 model" : `${modelCount} models`}, price per 1M tokens{modelCount > 1 && " added up"}
          </dt>
          <dd>{formatDollars(quote.creditUsd)}</dd>
        </div>
        <div>
          <dt>Triage routing fee ({ROUTING_FEE_PERCENT}%)</dt>
          <dd>{formatDollars(quote.feeUsd)}</dd>
        </div>
        <div className="ig-pay__total">
          <dt>Total due (USDC on Base)</dt>
          <dd>{formatDollars(quote.totalUsd)}</dd>
        </div>
      </dl>
      {perRequest && <p className="ig-pay__note">A model that charges per request is priced as {REQUESTS_PER_MILLION} requests.</p>}
      {paid ? (
        <p className="ig-pay__note">
          You already sent {formatDollars(paid.totalUsd)}, so you won’t be charged again.{" "}
          {paid.totalUsd < quote.totalUsd
            ? "This stack costs more than that: remove a model or pick cheaper ones to use your payment."
            : "Create your key to use it."}
          {paid.totalUsd > quote.totalUsd && " This stack costs less than you sent, and the difference isn’t returned or added to the key."}{" "}
          <a className="link-quiet" href={`https://basescan.org/tx/${paid.txHash}`} target="_blank" rel="noopener noreferrer">
            View payment
          </a>
        </p>
      ) : canPay ? (
        <p className="ig-pay__note">
          You pay once, straight from your wallet, for this API key only. The key can spend up to {formatDollars(quote.creditUsd)} on
          its models, and there’s no Triage account balance to top up. Your wallet is the record: reconnect it anytime and your paid
          keys appear in the list below with what each has used. Your wallet also pays a small Base network fee in ETH.{" "}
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
