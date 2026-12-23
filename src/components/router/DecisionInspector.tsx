"use client";

import { forwardRef, useId } from "react";
import type { RouteDecision } from "@/types/triage";
import { getModelById, getTier } from "@/lib/mock-data";
import { FAILOVER_PENALTY_MS, formatPer1k, formatUsd } from "@/lib/router-sim";
import { formatLatency, formatPercent } from "@/lib/leaderboard";
import type { RunPhase } from "./useRouterRun";

interface DecisionInspectorProps {
  phase: RunPhase;
  decision: RouteDecision | null;
  /** True when the decision comes from a live run. */
  live: boolean;
}

const STEPS = ["Scoring complexity", "Applying policy", "Selecting model"];

const DecisionInspector = forwardRef<HTMLElement, DecisionInspectorProps>(function DecisionInspector(
  { phase, decision, live },
  ref,
) {
  const id = useId();

  return (
    <section ref={ref} className="lb-panel rt-panel rt-area-inspector" aria-labelledby={`${id}-h`} aria-busy={phase === "classifying"}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Routing decision
        </h2>
        <span className="rt-tag rt-tag--sim">{live ? "Estimates" : "Simulated"}</span>
      </div>

      {(phase === "idle" || phase === "error") && !decision && (
        <p className="rt-empty">Run a prompt to see which model it’s routed to, and why.</p>
      )}

      {phase === "classifying" && (
        <ol className="rt-steps" aria-label="Classifying prompt">
          {STEPS.map((s, i) => (
            <li key={s} className="rt-step" style={{ animationDelay: `${i * 90}ms` }}>
              <span className="rt-spinner" aria-hidden="true" />
              {s}
            </li>
          ))}
        </ol>
      )}

      {decision && phase !== "classifying" && <DecisionBody d={decision} live={live} />}
    </section>
  );
});

export default DecisionInspector;

function DecisionBody({ d, live }: { d: RouteDecision; live: boolean }) {
  // A free model that stepped in isn't on the leaderboard, so it has no score or latency here.
  const model = getModelById(d.selectedModelId);
  const modelName = model?.name ?? d.selectedModelId;
  const failed = d.failedModelId ? getModelById(d.failedModelId) : undefined;
  const baseline = getModelById(d.baselineModelId)!;
  const tier = getTier(d.tier);
  const costShare = d.baselineCostUsd > 0 ? Math.min(100, (d.estimatedCostUsd / d.baselineCostUsd) * 100) : 0;
  const fallbacks = d.fallbackModelIds.map((x) => getModelById(x)?.name).filter(Boolean);

  return (
    // Re-keyed so a settings change briefly highlights the new figures
    <div className="rt-decision" key={`${d.requestId}-${d.policyId}-${d.selectedModelId}-${d.paymentDiscountPct}`}>
      {d.fallbackUsed && failed && (
        <div className="rt-failover" role="alert">
          <strong>Failover:</strong> {failed.name} {live ? "couldn’t answer" : "didn’t respond (simulated timeout)"}, so{" "}
          <strong>{modelName}</strong> served this request as the backup.
          {!live && <> Adds about {formatLatency(FAILOVER_PENALTY_MS)}.</>}
        </div>
      )}

      <div className="rt-row">
        <span className="rt-row__label">Complexity tier</span>
        <div className="rt-tier-line">
          <span className={`rt-tier rt-tier--${d.tier}`}>{tier.label}</span>
          <span className="lb-bar rt-bar" aria-hidden="true">
            <span className="lb-bar__fill" style={{ width: `${d.complexity * 100}%` }} />
          </span>
          <span className="rt-num">{d.complexity.toFixed(2)}</span>
        </div>
      </div>

      <div className="rt-row">
        <span className="rt-row__label">Selected model</span>
        <div className="rt-model">
          <span className="rt-model__name">
            {modelName}
            {d.fallbackUsed && <span className="rt-tag rt-tag--warn">Backup</span>}
          </span>
          <span className="rt-model__meta">
            {model ? `${model.provider} · Trap score ${formatPercent(model.trapScore)}` : "Not benchmarked: no trap score"}
          </span>
        </div>
      </div>

      <div className="rt-row">
        <span className="rt-row__label">Why</span>
        <p className="rt-reason">{d.reason}</p>
      </div>

      <dl className="lb-stats rt-stats">
        <div>
          <dt>Latency</dt>
          <dd>{model ? formatLatency(d.estimatedLatencyMs) : "Unknown"}</dd>
        </div>
        <div>
          <dt>Savings vs frontier</dt>
          <dd className="rt-savings">{d.savingsPct.toFixed(1)}%</dd>
        </div>
      </dl>

      <div className="rt-cost">
        <div className="rt-cost__row">
          <span className="rt-cost__label">
            Estimated cost
            {d.paymentDiscountPct > 0 && <span className="rt-tag">−{d.paymentDiscountPct}% $TRIAGE</span>}
          </span>
          <span className="rt-num">{formatUsd(d.estimatedCostUsd)}</span>
        </div>
        <span className="lb-bar rt-bar rt-bar--full" aria-hidden="true">
          <span className="lb-bar__fill" style={{ width: `${Math.max(costShare, 1.5)}%` }} />
        </span>
        <div className="rt-cost__row">
          <span className="rt-cost__label">Frontier baseline ({baseline.name})</span>
          <span className="rt-num rt-muted">{formatUsd(d.baselineCostUsd)}</span>
        </div>
        <span className="lb-bar rt-bar rt-bar--full rt-bar--base" aria-hidden="true">
          <span className="lb-bar__fill" style={{ width: "100%" }} />
        </span>
        <p className="rt-cost__scale">
          {formatPer1k(d.estimatedCostUsd)} vs {formatPer1k(d.baselineCostUsd)} ·{" "}
          {d.tokens.input.toLocaleString("en-US")} in / {d.tokens.output.toLocaleString("en-US")} out tokens
        </p>
      </div>

      <p className="rt-fallbacks">
        <span className="rt-row__label">Fallbacks</span>{" "}
        {fallbacks.length ? fallbacks.join(" → ") : "None left for this tier"}
      </p>

      <p className="rt-request">
        <code>{d.requestId}</code>
      </p>
    </div>
  );
}
