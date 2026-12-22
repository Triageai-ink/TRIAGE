"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RouteDecision, RouterSimulateRequest } from "@/types/triage";
import { newRequestId, simulateRoute } from "@/lib/router-sim";
import { mockResponse } from "@/lib/router-mock";

export type RunPhase = "idle" | "classifying" | "failover" | "streaming" | "done" | "stopped";
export type RunSettings = Omit<RouterSimulateRequest, "prompt">;

export interface RunOutput {
  text: string;
  /** Tokens streamed so far. */
  tokens: number;
  total: number;
  /** The model that produced this output. */
  modelId: string;
  truncated: boolean;
}

/** Simulated classification time before the decision appears. */
export const CLASSIFY_MS = 300;
/** Simulated wait for the first-choice model before the backup takes over. */
export const FAILOVER_MS = 700;
/** Longest response the sandbox will stream. */
export const SANDBOX_TOKEN_CAP = 512;

/**
 * One playground run: classify (~300 ms) → optional failover → stream the
 * response token by token. The decision is re-derived whenever settings
 * change, so cost and savings update live without re-running.
 */
export function useRouterRun(settings: RunSettings) {
  const [phase, setPhase] = useState<RunPhase>("idle");
  const [run, setRun] = useState<{ prompt: string; requestId: string; decidedAt: string } | null>(null);
  const [output, setOutput] = useState<RunOutput | null>(null);

  const timers = useRef<number[]>([]);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  useEffect(() => clearTimers, []);

  const { policyId, payWithTriage, simulateFailover } = settings;
  const decision: RouteDecision | null = useMemo(
    () => (run ? simulateRoute({ prompt: run.prompt, policyId, payWithTriage, simulateFailover }, run) : null),
    [run, policyId, payWithTriage, simulateFailover],
  );

  const stream = (prompt: string, d: RouteDecision) => {
    const all = mockResponse(prompt, d).match(/\s*\S+/g) ?? [];
    const truncated = all.length > SANDBOX_TOKEN_CAP;
    const chunks = truncated ? all.slice(0, SANDBOX_TOKEN_CAP) : all;
    let i = 0;
    setPhase("streaming");
    setOutput({ text: "", tokens: 0, total: chunks.length, modelId: d.selectedModelId, truncated });

    const tick = () => {
      i = Math.min(chunks.length, i + 1 + Math.floor(Math.random() * 3));
      const text = chunks.slice(0, i).join("");
      setOutput((o) => (o ? { ...o, text, tokens: i } : o));
      if (i < chunks.length) later(tick, 22 + Math.random() * 38);
      else setPhase("done");
    };
    later(tick, 120);
  };

  const start = useCallback((prompt: string) => {
    clearTimers();
    const meta = { requestId: newRequestId(), decidedAt: new Date().toISOString() };
    setRun({ prompt, ...meta });
    setOutput(null);
    setPhase("classifying");

    later(() => {
      const d = simulateRoute({ prompt, ...settingsRef.current }, meta);
      if (d.fallbackUsed) {
        setPhase("failover");
        later(() => stream(prompt, d), FAILOVER_MS);
      } else {
        stream(prompt, d);
      }
    }, CLASSIFY_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = useCallback(() => {
    clearTimers();
    setPhase((p) => (p === "streaming" ? "stopped" : p));
  }, []);

  return {
    phase,
    prompt: run?.prompt ?? null,
    decision,
    output,
    start,
    stop,
    busy: phase === "classifying" || phase === "failover",
  };
}
