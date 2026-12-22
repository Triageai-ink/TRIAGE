"use client";

import { useEffect, useState } from "react";
import { formatRelative, formatTimestamp } from "@/lib/leaderboard";

const FRESH_FOR_MS = 72 * 60 * 60 * 1000; // results older than 3 days are flagged

interface FreshnessBadgeProps {
  version: string;
  lastEvaluatedAt: string;
  isSample: boolean;
}

export default function FreshnessBadge({ version, lastEvaluatedAt, isSample }: FreshnessBadgeProps) {
  // Relative time depends on the visitor's clock, so it's filled in after mount.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const stale = now !== null && now - new Date(lastEvaluatedAt).getTime() > FRESH_FOR_MS;

  return (
    <div className="lb-fresh" role="status">
      <span className={`lb-fresh__item${stale ? " is-stale" : ""}`}>
        <span className="status-dot" aria-hidden="true" />
        Last evaluated{" "}
        <time dateTime={lastEvaluatedAt} title={formatTimestamp(lastEvaluatedAt)}>
          {now === null ? formatTimestamp(lastEvaluatedAt) : formatRelative(lastEvaluatedAt, now)}
        </time>
      </span>
      <span className="lb-fresh__sep" aria-hidden="true" />
      <span className="lb-fresh__item">
        Dataset <strong>v{version}</strong>
      </span>
      {isSample && (
        <>
          <span className="lb-fresh__sep" aria-hidden="true" />
          <span className="lb-fresh__item lb-fresh__sample">Sample data</span>
        </>
      )}
    </div>
  );
}
