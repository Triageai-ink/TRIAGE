"use client";

import Link from "next/link";
import { useId } from "react";
import type { RouteDecision } from "@/types/triage";
import { getModelById } from "@/lib/mock-data";
import { SANDBOX_TOKEN_CAP, type RunOutput, type RunPhase } from "./useRouterRun";

interface StreamingOutputProps {
  phase: RunPhase;
  output: RunOutput | null;
  decision: RouteDecision | null;
  remaining: number;
  total: number;
  onStop: () => void;
}

export default function StreamingOutput({ phase, output, decision, remaining, total, onStop }: StreamingOutputProps) {
  const id = useId();
  const outModel = output ? getModelById(output.modelId) : undefined;
  const failed = decision?.failedModelId ? getModelById(decision.failedModelId) : undefined;
  const backup = decision ? getModelById(decision.selectedModelId) : undefined;
  const settingsChanged =
    !!output && !!decision && (phase === "done" || phase === "stopped") && decision.selectedModelId !== output.modelId;

  const status =
    phase === "classifying"
      ? "Routing your prompt…"
      : phase === "failover"
        ? "First-choice model timed out. Retrying on the backup…"
        : phase === "streaming"
          ? "Streaming response…"
          : phase === "done"
            ? "Response complete."
            : phase === "stopped"
              ? "Response stopped."
              : "";

  return (
    <section className="lb-panel rt-panel rt-area-output" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Response
          {outModel && <span className="rt-panel__via"> via {outModel.name}</span>}
        </h2>
        <span className="rt-tag rt-tag--sim">Simulated sandbox output</span>
      </div>

      <p className="sr-only" aria-live="polite">
        {status}
      </p>

      <div className="rt-output" aria-busy={phase === "streaming"}>
        {phase === "idle" && !output && (
          <p className="rt-empty">The routed model’s answer streams here, token by token.</p>
        )}
        {phase === "classifying" && (
          <p className="rt-waiting">
            <span className="rt-spinner" aria-hidden="true" /> Waiting for the router…
          </p>
        )}
        {phase === "failover" && (
          <p className="rt-waiting rt-waiting--warn">
            <span className="rt-spinner" aria-hidden="true" />
            {failed?.name ?? "The first-choice model"} didn’t respond. Retrying on {backup?.name ?? "the backup"}…
          </p>
        )}
        {output && (phase === "streaming" || phase === "done" || phase === "stopped") && (
          <pre className="rt-output__text">
            {output.text}
            {phase === "streaming" && <span className="rt-caret" aria-hidden="true" />}
          </pre>
        )}
      </div>

      {output && (phase === "streaming" || phase === "done" || phase === "stopped") && (
        <div className="rt-output__foot">
          <span className="rt-output__meta">
            {output.tokens} / {output.total} tokens
            {phase === "stopped" && " · stopped"}
            {output.truncated && phase === "done" && " · truncated at the sandbox limit"}
            <span className="rt-output__cap"> · sandbox cap {SANDBOX_TOKEN_CAP} tokens</span>
          </span>
          {phase === "streaming" && (
            <button type="button" className="lb-btn-ghost rt-stop" onClick={onStop}>
              Stop
            </button>
          )}
        </div>
      )}

      {settingsChanged && (
        <p className="rt-note">
          Settings changed. Run again to stream a response from {backup?.name ?? "the new model"}.
        </p>
      )}

      {remaining === 0 && (
        <div className="rt-limit" role="status">
          <p className="rt-limit__title">Sandbox limit reached</p>
          <p className="rt-limit__text">
            You’ve used all {total} simulated runs for this session. A new browser session starts the
            count again. Paid routing with x402 and $TRIAGE is coming soon.
          </p>
          <Link className="lb-btn-ghost rt-limit__cta" href="/token">
            About $TRIAGE
          </Link>
        </div>
      )}
    </section>
  );
}
