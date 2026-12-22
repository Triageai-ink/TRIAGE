"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { defaultRoutingPolicy } from "@/lib/mock-data";
import type { StarterPrompt } from "@/lib/router-mock";
import PlaygroundHeader from "./PlaygroundHeader";
import ModelCompareBanner from "./ModelCompareBanner";
import PromptComposer from "./PromptComposer";
import RoutingControls from "./RoutingControls";
import DecisionInspector from "./DecisionInspector";
import StreamingOutput from "./StreamingOutput";
import { useRouterRun, type RunSettings } from "./useRouterRun";
import { useSandboxQuota } from "./useSandboxQuota";

/** Below this width the panels stack, so a run scrolls to the decision. */
const STACKED_MAX = 960;

export default function RouterPlayground() {
  const compareId = useSearchParams().get("model");
  const [bannerOpen, setBannerOpen] = useState(true);

  const [prompt, setPrompt] = useState("");
  const [policyId, setPolicyId] = useState(defaultRoutingPolicy.id);
  const [payWithTriage, setPayWithTriage] = useState(false);
  const [simulateFailover, setSimulateFailover] = useState(false);

  const settings: RunSettings = useMemo(
    () => ({ policyId, payWithTriage, simulateFailover }),
    [policyId, payWithTriage, simulateFailover],
  );
  const { phase, decision, output, start, stop, busy } = useRouterRun(settings);
  const quota = useSandboxQuota();
  const inspectorRef = useRef<HTMLElement>(null);

  const limitReached = quota.remaining <= 0;
  const canRun = prompt.trim().length > 0 && !busy && !limitReached;

  const run = useCallback(
    (text: string) => {
      if (!text.trim() || busy || !quota.consume()) return;
      start(text);
      if (window.innerWidth <= STACKED_MAX) {
        requestAnimationFrame(() =>
          inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        );
      }
    },
    [busy, quota, start],
  );

  const runStarter = (s: StarterPrompt) => {
    setPrompt(s.prompt);
    run(s.prompt);
  };

  const decided = phase !== "classifying" ? decision : null;

  return (
    <div className="rt">
      <PlaygroundHeader remaining={quota.remaining} total={quota.total} />

      {compareId && bannerOpen && (
        <ModelCompareBanner modelId={compareId} decision={decided} onDismiss={() => setBannerOpen(false)} />
      )}

      <div className="rt-grid">
        <div className="rt-col">
          <PromptComposer
            value={prompt}
            onChange={setPrompt}
            onRun={() => run(prompt)}
            onStarter={runStarter}
            canRun={canRun}
            busy={busy}
            limitReached={limitReached}
          />
          <StreamingOutput
            phase={phase}
            output={output}
            decision={decision}
            remaining={quota.remaining}
            total={quota.total}
            onStop={stop}
          />
        </div>
        <div className="rt-col rt-col--side">
          <RoutingControls
            policyId={policyId}
            onPolicy={setPolicyId}
            payWithTriage={payWithTriage}
            onPayWithTriage={setPayWithTriage}
            simulateFailover={simulateFailover}
            onSimulateFailover={setSimulateFailover}
            decision={decided}
          />
          <DecisionInspector ref={inspectorRef} phase={phase} decision={decision} />
        </div>
      </div>

      <p className="rt-footnote">
        Everything on this page is simulated from sample data: classifications, prices, latencies and
        responses. Routing decisions come from <code>POST /api/v1/router/simulate</code>; the streamed
        responses are sandbox text.
      </p>
    </div>
  );
}
