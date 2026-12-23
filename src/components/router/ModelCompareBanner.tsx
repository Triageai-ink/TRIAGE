"use client";

import Link from "next/link";
import type { RouteDecision } from "@/types/triage";
import { getModelById, getTier } from "@/lib/mock-data";
import { costUsd, getPolicy, trapFloor } from "@/lib/router-sim";
import { formatPercent } from "@/lib/leaderboard";

interface ModelCompareBannerProps {
  modelId: string;
  /** Only passed once the decision is on screen. */
  decision: RouteDecision | null;
  onDismiss: () => void;
}

/** Compares the router's pick with the model chosen on the leaderboard. */
export default function ModelCompareBanner({ modelId, decision, onDismiss }: ModelCompareBannerProps) {
  const compared = getModelById(modelId);

  let body;
  if (!compared) {
    body = (
      <>
        We couldn’t find a model called “{modelId}”.{" "}
        <Link className="link-quiet" href="/leaderboard">
          Pick one on the leaderboard
        </Link>
      </>
    );
  } else if (!decision) {
    body = (
      <>
        Comparing against <strong>{compared.name}</strong> from the Leaderboard. Run a prompt to see
        whether the Smart Router picks it.
      </>
    );
  } else {
    // Undefined when a free model stepped in: those aren't benchmarked
    const picked = getModelById(decision.selectedModelId);
    const tier = getTier(decision.tier);
    const policy = getPolicy(decision.policyId);
    const floor = trapFloor(policy, decision.tier);
    const theirCost = costUsd(compared, decision.tokens, decision.paymentDiscountPct);
    const belowFloor = compared.trapScore < floor;

    body =
      decision.selectedModelId === compared.id ? (
        <>
          The Smart Router picked <strong>{compared.name}</strong> too for this {tier.label} prompt.
        </>
      ) : (
        <>
          The Smart Router picked <strong>{picked?.name ?? decision.selectedModelId}</strong> instead of{" "}
          <strong>{compared.name}</strong>:{" "}
          {costPhrase(decision.estimatedCostUsd, theirCost)}{" "}
          for this prompt, with {picked ? `a trap score of ${formatPercent(picked.trapScore)}` : "no trap score"} vs{" "}
          {formatPercent(compared.trapScore)}.
          {belowFloor && (
            <>
              {" "}
              {compared.name} is below the {floor}% trap-score floor {policy.name} requires for{" "}
              {tier.label} prompts.
            </>
          )}
        </>
      );
  }

  return (
    <div className="rt-banner" role="status">
      <span className="status-dot" aria-hidden="true" />
      <p className="rt-banner__text">{body}</p>
      <button type="button" className="rt-icon-btn" onClick={onDismiss} aria-label="Dismiss comparison">
        ×
      </button>
    </div>
  );
}

/** "62% cheaper", "about the same cost", "40% more expensive" or "3.2× the cost". */
function costPhrase(ours: number, theirs: number): string {
  if (ours === 0 && theirs > 0) return "free to run";
  if (theirs <= 0 || ours <= 0) return "about the same cost";
  const ratio = ours / theirs;
  if (Math.abs(ratio - 1) < 0.005) return "about the same cost";
  if (ratio < 1) return `${Math.round((1 - ratio) * 100)}% cheaper`;
  if (ratio < 2) return `${Math.round((ratio - 1) * 100)}% more expensive`;
  return `${ratio < 10 ? ratio.toFixed(1) : Math.round(ratio)}× the cost`;
}
