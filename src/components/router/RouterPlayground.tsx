"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import type { ByokProvider } from "@/types/triage";
import { LEADERBOARD_ENABLED } from "@/lib/features";
import { defaultRoutingPolicy } from "@/lib/mock-data";
import type { StarterPrompt } from "@/lib/router-mock";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";
import { useWalletSession } from "@/components/wallet/WalletSession";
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

  const session = useWalletSession();
  const { openWallet } = useWalletDialog();
  const { connected, isDemo } = useWallet();
  /** Set while signed out: what the run button does instead of running. */
  const unlockLabel = session.address || session.loading ? null : connected && !isDemo ? "Verify Wallet" : "Connect Wallet";

  const [prompt, setPrompt] = useState("");
  const [policyId, setPolicyId] = useState(defaultRoutingPolicy.id);
  const [payWithTriage, setPayWithTriage] = useState(false);
  const [simulateFailover, setSimulateFailover] = useState(false);

  const [liveMode, setLiveMode] = useState(false);
  // Kept in memory only, so the key is gone when the page closes.
  const [byokKey, setByokKey] = useState("");
  const [byokProvider, setByokProvider] = useState<ByokProvider>("openrouter");

  const settings: RunSettings = useMemo(
    () => ({ policyId, payWithTriage, simulateFailover }),
    [policyId, payWithTriage, simulateFailover],
  );
  const { phase, decision, output, live, error, start, stop, busy } = useRouterRun(settings);
  const quota = useSandboxQuota();
  const { consume } = quota;
  const inspectorRef = useRef<HTMLElement>(null);

  // A run on the user's own key doesn't use up the sandbox's runs.
  const ownKey = liveMode && byokKey.trim().length > 0;
  const limitReached = !ownKey && quota.remaining <= 0;
  const canRun = prompt.trim().length > 0 && !busy && !limitReached && !!session.address;

  const run = useCallback(
    (text: string) => {
      if (!text.trim() || busy || limitReached || !session.address) return;
      start(text, liveMode ? { byokKey: byokKey.trim(), byokProvider } : null, ownKey ? undefined : consume);
      if (window.innerWidth <= STACKED_MAX) {
        requestAnimationFrame(() =>
          inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        );
      }
    },
    [session.address, busy, limitReached, consume, start, ownKey, liveMode, byokKey, byokProvider],
  );

  const runStarter = (s: StarterPrompt) => {
    setPrompt(s.prompt);
    if (unlockLabel) openWallet();
    else run(s.prompt);
  };

  const decided = phase !== "classifying" ? decision : null;

  return (
    <div className="rt">
      <PlaygroundHeader remaining={quota.remaining} total={quota.total} live={liveMode} />

      {LEADERBOARD_ENABLED && compareId && bannerOpen && (
        <ModelCompareBanner modelId={compareId} decision={decided} onDismiss={() => setBannerOpen(false)} />
      )}

      {unlockLabel && (
        <div className="rt-banner rt-gate">
          <span className="status-dot" aria-hidden="true" />
          <p className="rt-banner__text">
            <strong>Connect your wallet to run prompts and save your private workspace.</strong> Look around freely;
            signing in is free, with no gas and no transaction.
          </p>
          <button type="button" className="lb-btn-ghost" onClick={openWallet}>
            {unlockLabel}
          </button>
        </div>
      )}

      <div className="rt-grid">
        <div className="rt-col">
          <PromptComposer
            value={prompt}
            onChange={setPrompt}
            onRun={() => run(prompt)}
            unlockLabel={unlockLabel}
            onUnlock={openWallet}
            onStarter={runStarter}
            canRun={canRun}
            busy={busy}
            limitReached={limitReached}
            live={liveMode}
            onLive={setLiveMode}
            byokKey={byokKey}
            onByokKey={setByokKey}
            byokProvider={byokProvider}
            onByokProvider={setByokProvider}
          />
          <StreamingOutput
            phase={phase}
            output={output}
            decision={decision}
            limitReached={limitReached}
            total={quota.total}
            live={live}
            error={error}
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
          <DecisionInspector ref={inspectorRef} phase={phase} decision={decision} live={!!live} />
        </div>
      </div>

      <p className="rt-footnote">
        {liveMode ? (
          <>
            Live prompts run through <code>POST /api/v1/router/execute</code>, and the answer comes from a real
            model. Trap scores, prices and latencies are still estimates from sample data.
          </>
        ) : (
          <>
            Everything on this page is simulated from sample data: classifications, prices, latencies and
            responses. Routing decisions come from <code>POST /api/v1/router/simulate</code>; the streamed
            responses are sandbox text.
          </>
        )}
      </p>
    </div>
  );
}
