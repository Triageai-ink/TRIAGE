"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Simulated runs allowed per browser session in the sandbox. */
export const SANDBOX_RUNS = 10;
const KEY = "triage:sandbox-runs-used";

function read(): number {
  try {
    const n = Number(sessionStorage.getItem(KEY));
    return Number.isFinite(n) && n > 0 ? Math.min(SANDBOX_RUNS, Math.floor(n)) : 0;
  } catch {
    return 0;
  }
}

export function useSandboxQuota() {
  const [used, setUsed] = useState(0);
  const usedRef = useRef(0);

  useEffect(() => {
    usedRef.current = read();
    setUsed(usedRef.current);
  }, []);

  /** Uses one run; false when the sandbox limit is already reached. */
  const consume = useCallback((): boolean => {
    if (usedRef.current >= SANDBOX_RUNS) return false;
    usedRef.current += 1;
    setUsed(usedRef.current);
    try {
      sessionStorage.setItem(KEY, String(usedRef.current));
    } catch {
      /* storage unavailable: the limit just resets on reload */
    }
    return true;
  }, []);

  return { remaining: SANDBOX_RUNS - used, total: SANDBOX_RUNS, consume };
}
