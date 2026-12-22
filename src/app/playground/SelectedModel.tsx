"use client";

import { useSearchParams } from "next/navigation";
import { getModelById } from "@/lib/mock-data";
import { formatPercent } from "@/lib/leaderboard";

/** Shows the model picked from the leaderboard via ?model=<id>. */
export default function SelectedModel() {
  const id = useSearchParams().get("model");
  if (!id) return null;
  const model = getModelById(id);

  return (
    <div className="placeholder__model">
      {model ? (
        <>
          <span className="placeholder__model-label">Selected model</span>
          <strong>{model.name}</strong>
          <span className="lb-muted">
            {model.provider} · Trap Score {formatPercent(model.trapScore)}
          </span>
        </>
      ) : (
        <span className="lb-muted">Unknown model “{id}”.</span>
      )}
    </div>
  );
}
