"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ScamTestSubmission, SubmissionStatus } from "@/types/triage";
import { bountyCategory, formatTokens } from "@/lib/token";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";

interface SubmissionsTableProps {
  submissions: ScamTestSubmission[];
  /** Claims the reward on the server; rejects with a message if it can't. */
  onClaim: (id: string) => Promise<void>;
  highlightId: string | null;
}

const STATUS: Record<SubmissionStatus, { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "tk-status--pending" },
  "under-review": { label: "Under review", cls: "tk-status--pending" },
  verified: { label: "Verified", cls: "tk-status--ok" },
  claimed: { label: "Claimed", cls: "tk-status--done" },
  rejected: { label: "Rejected", cls: "tk-status--warn" },
};

export default function SubmissionsTable({ submissions, onClaim, highlightId }: SubmissionsTableProps) {
  const id = useId();
  const w = useWallet();
  const { openWallet } = useWalletDialog();
  const [claiming, setClaiming] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [claimError, setClaimError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);

  const claim = async (s: ScamTestSubmission) => {
    if (!w.connected) {
      openWallet();
      return;
    }
    setClaiming(s.id);
    setClaimError(null);
    try {
      await onClaim(s.id);
      if (mounted.current) setAnnounce(`Claimed ${formatTokens(s.rewardTriage)} TRIAGE for ${s.id}.`);
    } catch (err) {
      const msg = `Couldn’t claim ${s.id}: ${err instanceof Error ? err.message : String(err)}`;
      if (mounted.current) {
        setClaimError(msg);
        setAnnounce(msg);
      }
    } finally {
      if (mounted.current) setClaiming(null);
    }
  };

  const claimable = submissions.filter((s) => s.status === "verified").reduce((n, s) => n + s.rewardTriage, 0);

  return (
    <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Submissions &amp; rewards
        </h2>
        <span className="rt-panel__hint">
          {claimable > 0 ? `${formatTokens(claimable)} TRIAGE ready to claim` : "Nothing to claim"}
        </span>
      </div>

      <table className="ig-keys tk-subs">
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">Category</th>
            <th scope="col">Title</th>
            <th scope="col">Status</th>
            <th scope="col" className="is-num">
              $TRIAGE reward
            </th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {submissions.map((s) => {
            const st = STATUS[s.status];
            const estimate = s.status === "pending" || s.status === "under-review";
            return (
              <tr key={s.id} className={s.id === highlightId ? "is-new" : undefined}>
                <td data-label="ID">
                  <code className="ig-mask">{s.id}</code>
                </td>
                <td data-label="Category">{bountyCategory(s.category).label}</td>
                <td data-label="Title" className="tk-subs__title">
                  {s.title}
                  {s.expectedVerdict === "safe" && <span className="rt-tag rt-tag--sim">Safe control</span>}
                </td>
                <td data-label="Status">
                  <span className={`tk-status ${st.cls}`}>{st.label}</span>
                </td>
                <td data-label="$TRIAGE reward" className="is-num">
                  {s.status === "rejected" ? (
                    <span className="lb-muted">—</span>
                  ) : estimate ? (
                    <span className="lb-muted">up to {formatTokens(s.rewardTriage)}</span>
                  ) : (
                    formatTokens(s.rewardTriage)
                  )}
                </td>
                <td className="ig-keys__action">
                  {s.status === "verified" && (
                    <button
                      type="button"
                      className="lb-btn-ghost tk-claim"
                      onClick={() => claim(s)}
                      disabled={claiming !== null}
                      aria-label={`Claim ${formatTokens(s.rewardTriage)} TRIAGE for ${s.id}`}
                    >
                      {claiming === s.id ? "Claiming…" : "Claim"}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {claimError && <p className="tk-notice tk-notice--warn">{claimError}</p>}
      <p className="sr-only" role="status">
        {announce}
      </p>
      <p className="ig-note">
        Sample rows are seeded so you can try claiming. Claims are simulated: nothing is sent on-chain, and
        the reward is added to the connected wallet’s sandbox balance.
      </p>
    </section>
  );
}
