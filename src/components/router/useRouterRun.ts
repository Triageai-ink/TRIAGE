"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ByokProvider, RouteDecision, RouterSimulateRequest } from "@/types/triage";
import { newRequestId, simulateRoute } from "@/lib/router-sim";
import { mockResponse } from "@/lib/router-mock";
import { WALLET_REQUIRED } from "@/lib/auth";
import { ApiClientError, executeRouteApi, simulateRouteApi } from "@/lib/api-client";

export type RunPhase = "idle" | "classifying" | "failover" | "streaming" | "done" | "stopped" | "error";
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

/** How a run is carried out: null simulates it, otherwise it runs live. */
export type LiveOptions = { byokKey: string; byokProvider: ByokProvider } | null;

/** What the panels need to know about a live run; null for a simulated one. */
export interface LiveResult {
  /** False when no key was available and the reply is a sandbox notice. */
  answered: boolean;
  modelUsed: string | null;
  /** Why a free model answered, if one did. */
  note?: string;
}

/** Simulated classification time before the decision appears. */
export const CLASSIFY_MS = 300;
/** Simulated wait for the first-choice model before the backup takes over. */
export const FAILOVER_MS = 700;
/** Longest response the sandbox will stream. */
export const SANDBOX_TOKEN_CAP = 512;

/** The server refused the prompt because it looks like it contains a wallet secret. */
const isShielded = (err: unknown) => err instanceof ApiClientError && err.code === "secret_detected";

/** No wallet is signed in, or its session ran out. */
const isLocked = (err: unknown) => err instanceof ApiClientError && err.code === WALLET_REQUIRED;

type RunMeta = { requestId: string; decidedAt: string };

/**
 * Asks POST /api/v1/router/simulate for the decision. With `meta`, the
 * decision keeps that request's id and time (a settings change re-prices the
 * same request). If the server can't be reached, the same logic runs in the
 * browser so the playground keeps working. Returns null when aborted, and
 * throws when the secret shield refuses the prompt or no wallet is signed in.
 */
async function decide(
  prompt: string,
  settings: RunSettings,
  meta: RunMeta | null,
  signal?: AbortSignal,
): Promise<RouteDecision | null> {
  try {
    const d = await simulateRouteApi({ prompt, ...settings }, signal);
    return meta ? { ...d, ...meta } : d;
  } catch (err) {
    if (signal?.aborted) return null;
    if (isShielded(err) || isLocked(err)) throw err;
    console.warn("Router API unavailable; using the in-browser simulation instead.", err);
    return simulateRoute(
      { prompt, ...settings },
      meta ?? { requestId: newRequestId(), decidedAt: new Date().toISOString() },
    );
  }
}

const settingsKey = (s: RunSettings) => `${s.policyId}|${s.payWithTriage}|${s.simulateFailover}`;

/**
 * One playground run: classify (~300 ms, or until the router API answers) →
 * optional failover → stream the response token by token. The decision is
 * fetched again whenever settings change, so cost and savings update live
 * without re-running.
 */
export function useRouterRun(settings: RunSettings) {
  const [phase, setPhase] = useState<RunPhase>("idle");
  const [run, setRun] = useState<({ prompt: string } & RunMeta) | null>(null);
  const [decision, setDecision] = useState<RouteDecision | null>(null);
  const [output, setOutput] = useState<RunOutput | null>(null);
  /** Set as soon as a live run starts; null for simulated runs. */
  const [live, setLive] = useState<LiveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const liveRequest = useRef<AbortController | null>(null);
  /** Bumped by every start(), so a slow answer from an earlier run is ignored. */
  const runSeq = useRef(0);
  /** Request id + settings the current decision was made for. */
  const decidedFor = useRef("");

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
  useEffect(
    () => () => {
      clearTimers();
      liveRequest.current?.abort();
    },
    [],
  );

  const { policyId, payWithTriage, simulateFailover } = settings;
  // Settings changed after a run was decided: re-price the same request.
  useEffect(() => {
    if (!run) return;
    const s = { policyId, payWithTriage, simulateFailover };
    const key = `${run.requestId}|${settingsKey(s)}`;
    if (decidedFor.current === key) return;
    const ctrl = new AbortController();
    decide(run.prompt, s, run, ctrl.signal).then(
      (d) => {
        if (!d || ctrl.signal.aborted) return;
        decidedFor.current = key;
        setDecision(d);
      },
      () => {}, // the prompt already passed the shield, so keep the last decision
    );
    return () => ctrl.abort();
  }, [run, policyId, payWithTriage, simulateFailover]);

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

  /** One request that returns the decision and the whole answer together. */
  const runLive = async (prompt: string, options: NonNullable<LiveOptions>, seq: number, onCounted?: () => void) => {
    const ctrl = new AbortController();
    liveRequest.current = ctrl;
    const { byokKey, byokProvider } = options;
    try {
      const r = await executeRouteApi(
        {
          prompt,
          mode: "auto",
          policyId: settingsRef.current.policyId,
          ...(byokKey ? { byokKey, byokProvider } : {}),
        },
        ctrl.signal,
      );
      onCounted?.();
      if (seq !== runSeq.current) return;
      const words = r.reply.match(/\S+/g)?.length ?? 0;
      setLive({ answered: r.live, modelUsed: r.modelUsed, note: r.note });
      setDecision(r.routeDecision);
      setOutput({
        text: r.reply,
        tokens: words,
        total: words,
        modelId: r.routeDecision.selectedModelId,
        truncated: false,
      });
      setPhase("done");
    } catch (err) {
      if (!isShielded(err) && !isLocked(err)) onCounted?.();
      if (ctrl.signal.aborted || seq !== runSeq.current) return;
      setError(err instanceof ApiClientError ? err.message : "Something went wrong. Try again.");
      setPhase("error");
    }
  };

  /** `onCounted` is called once the run counts towards the limit: never for a prompt the server refused. */
  const start = useCallback((prompt: string, options: LiveOptions = null, onCounted?: () => void) => {
    clearTimers();
    const seq = ++runSeq.current;
    setRun(null);
    setDecision(null);
    setOutput(null);
    setError(null);
    setLive(options ? { answered: false, modelUsed: null } : null);
    setPhase("classifying");
    if (options) {
      void runLive(prompt, options, seq, onCounted);
      return;
    }

    const s = settingsRef.current;
    const minWait = new Promise((r) => window.setTimeout(r, CLASSIFY_MS));
    Promise.all([decide(prompt, s, null), minWait]).then(
      ([d]) => {
        onCounted?.();
        if (!d || seq !== runSeq.current) return; // stopped or replaced by a newer run
        decidedFor.current = `${d.requestId}|${settingsKey(s)}`;
        setRun({ prompt, requestId: d.requestId, decidedAt: d.decidedAt });
        setDecision(d);
        if (d.fallbackUsed) {
          setPhase("failover");
          later(() => stream(prompt, d), FAILOVER_MS);
        } else {
          stream(prompt, d);
        }
      },
      (err) => {
        if (seq !== runSeq.current) return;
        setError(err instanceof ApiClientError ? err.message : "Something went wrong. Try again.");
        setPhase("error");
      },
    );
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
    live,
    error,
    start,
    stop,
    busy: phase === "classifying" || phase === "failover",
  };
}
