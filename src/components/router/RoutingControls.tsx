"use client";

import { useId } from "react";
import type { RouteDecision } from "@/types/triage";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { routingPolicies } from "@/lib/mock-data";
import { TRIAGE_DISCOUNT_PCT, formatPer1k, formatUsd } from "@/lib/router-sim";
import Switch from "./Switch";

const POLICY_COPY: Record<string, { label: string; desc: string }> = {
  "lowest-cost": {
    label: "Lowest Cost",
    desc: "The cheapest model that clears the trap-score floor for each tier.",
  },
  "balanced-default": {
    label: "Balanced",
    desc: "Each tier’s preferred model, with safety floors that rise with risk.",
  },
  "max-security": {
    label: "Max Security",
    desc: "The highest trap score with false positives under 4%, whatever it costs.",
  },
};

interface RoutingControlsProps {
  policyId: string;
  onPolicy: (id: string) => void;
  payWithTriage: boolean;
  onPayWithTriage: (v: boolean) => void;
  simulateFailover: boolean;
  onSimulateFailover: (v: boolean) => void;
  decision: RouteDecision | null;
}

export default function RoutingControls({
  policyId,
  onPolicy,
  payWithTriage,
  onPayWithTriage,
  simulateFailover,
  onSimulateFailover,
  decision,
}: RoutingControlsProps) {
  const id = useId();

  // Price of the current decision without and with the discount
  const full = decision ? decision.estimatedCostUsd / (1 - decision.paymentDiscountPct / 100) : null;
  const discounted = full !== null ? full * (1 - TRIAGE_DISCOUNT_PCT / 100) : null;

  return (
    <section className="lb-panel rt-panel rt-area-controls" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Routing controls
        </h2>
      </div>

      <div className="rt-field">
        <span id={`${id}-policy`} className="rt-field__label">
          Policy
        </span>
        <div className="rt-seg" role="radiogroup" aria-labelledby={`${id}-policy`}>
          {routingPolicies.map((p) => {
            const on = p.id === policyId;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                className={`lb-pill${on ? " is-active" : ""}`}
                onClick={() => onPolicy(p.id)}
                onKeyDown={(e) => {
                  const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                  if (!dir) return;
                  e.preventDefault();
                  const i = routingPolicies.findIndex((x) => x.id === policyId);
                  const next = routingPolicies[(i + dir + routingPolicies.length) % routingPolicies.length];
                  onPolicy(next.id);
                  const group = e.currentTarget.parentElement;
                  requestAnimationFrame(() =>
                    group?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus(),
                  );
                }}
              >
                {POLICY_COPY[p.id]?.label ?? p.name}
              </button>
            );
          })}
        </div>
        <p className="rt-field__desc">{POLICY_COPY[policyId]?.desc}</p>
      </div>

      {PHASE2_TOKEN_ENABLED && (
        <div className="rt-field rt-field--switch">
          <Switch
            checked={payWithTriage}
            onChange={onPayWithTriage}
            label="$TRIAGE Payment Discount"
            badge={`−${TRIAGE_DISCOUNT_PCT}%`}
            description={`Pay with $TRIAGE for ${TRIAGE_DISCOUNT_PCT}% off every routed request.`}
          />
          {full !== null && discounted !== null && (
            <p className={`rt-live${payWithTriage ? " is-on" : ""}`} aria-live="polite">
              {payWithTriage ? (
                <>
                  <s>{formatUsd(full)}</s> → <strong>{formatUsd(discounted)}</strong> per request · saves{" "}
                  {formatPer1k(full - discounted).replace(" / 1K requests", "")} per 1K requests
                </>
              ) : (
                <>
                  Turn on to pay {formatUsd(discounted)} instead of {formatUsd(full)} per request.
                </>
              )}
            </p>
          )}
        </div>
      )}

      <div className="rt-field rt-field--switch">
        <Switch
          checked={simulateFailover}
          onChange={onSimulateFailover}
          label="Simulate Provider Failover"
          description="Make the first-choice model time out to preview the backup path."
        />
      </div>
    </section>
  );
}
