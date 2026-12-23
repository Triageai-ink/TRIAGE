"use client";

import { useEffect, useId, useState } from "react";
import { MAX_ACTIVE_KEYS, formatCap, type ApiKeyRecord } from "@/lib/integrations";
import { FILTERS, JOBS } from "@/lib/smart-router";
import { formatUsd } from "@/lib/router-sim";
import { formatRelative, formatTimestamp } from "@/lib/leaderboard";
import { revokeKey } from "@/lib/api-client";

interface KeysTableProps {
  keys: ApiKeyRecord[];
  loaded: boolean;
  persistent: boolean;
  loadError: string | null;
  editingId: string | null;
  onEdit: (key: ApiKeyRecord) => void;
  onRevoked: (key: ApiKeyRecord) => void;
}

function modeLabel(k: ApiKeyRecord): string {
  const n = k.selectedModels.length;
  return k.routingMode === "preselected" && n ? `${n} ${n === 1 ? "model" : "models"}` : "Auto Route";
}

function modeDetail(k: ApiKeyRecord): string {
  const job = k.job === "custom" ? (k.customPrompt ?? "Custom") : JOBS.find((j) => j.id === k.job)?.label;
  const filters = FILTERS.filter((f) => k.filters.includes(f.id)).map((f) => f.label);
  return [job, ...filters].filter(Boolean).join(" · ") || "Any job";
}

export default function KeysTable({ keys, loaded, persistent, loadError, editingId, onEdit, onRevoked }: KeysTableProps) {
  const id = useId();
  const [now, setNow] = useState(() => Date.now());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const iv = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(iv);
  }, []);

  const revoke = async (keyId: string) => {
    setError(null);
    try {
      onRevoked(await revokeKey(keyId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setConfirmId(null);
  };

  const problem = error ?? loadError;
  return (
    <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Your keys
        </h2>
        <span className="rt-panel__hint">Change models anytime. Your key stays the same.</span>
      </div>

      {problem && (
        <p className="ig-error" role="alert">
          {problem}
        </p>
      )}

      <table className="ig-keys">
        <caption className="sr-only">Your API keys</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Models</th>
            <th scope="col" className="is-num">
              Spent / cap
            </th>
            <th scope="col" className="is-num">
              Requests
            </th>
            <th scope="col">Last used</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {keys.length === 0 && (
            <tr>
              <td colSpan={6} className="ig-keys__empty">
                {!loaded ? "Loading keys…" : loadError ? "Your keys couldn’t be loaded." : "No keys yet. Create one above."}
              </td>
            </tr>
          )}
          {keys.map((k) => (
            <tr key={k.id} className={k.revoked ? "is-revoked" : undefined}>
              <td data-label="Name">
                {k.name}
                <code className="ig-mask ig-keys__sub">{k.prefix}</code>
              </td>
              <td data-label="Models" title={k.routingMode === "preselected" ? k.selectedModels.join("\n") : undefined}>
                {modeLabel(k)}
                <span className="ig-keys__sub">{modeDetail(k)}</span>
              </td>
              <td data-label="Spent / cap" className="is-num">
                {formatUsd(k.spentUsd)} / {formatCap(k.spendCapUsd)}
              </td>
              <td data-label="Requests" className="is-num">
                {k.requestCount.toLocaleString("en-US")}
              </td>
              <td data-label="Last used">
                {k.lastUsedAt ? (
                  <time dateTime={k.lastUsedAt} title={formatTimestamp(k.lastUsedAt)}>
                    {formatRelative(k.lastUsedAt, now)}
                  </time>
                ) : (
                  <span className="lb-muted">Never</span>
                )}
              </td>
              <td className="ig-keys__action">
                {k.revoked ? (
                  <span className="rt-tag rt-tag--warn">Revoked</span>
                ) : confirmId === k.id ? (
                  <span className="ig-confirm">
                    <button type="button" className="ig-danger" onClick={() => revoke(k.id)}>
                      Confirm revoke
                    </button>
                    <button type="button" className="ig-link" onClick={() => setConfirmId(null)}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <span className="ig-confirm">
                    <button
                      type="button"
                      className="ig-link"
                      disabled={editingId === k.id}
                      onClick={() => onEdit(k)}
                      aria-label={`Edit models for ${k.name}`}
                    >
                      {editingId === k.id ? "Editing above" : "Edit Models"}
                    </button>
                    <button
                      type="button"
                      className="ig-link"
                      onClick={() => setConfirmId(k.id)}
                      aria-label={`Revoke ${k.name}`}
                    >
                      Revoke
                    </button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ig-note">
        {keys.filter((k) => !k.revoked).length} of {MAX_ACTIVE_KEYS} active keys. A key stops working once it
        reaches its spend cap or you revoke it. Only your wallet can see and manage this list.
        {persistent ? "" : " No database is set up here, so keys are lost when the server restarts."}
      </p>
    </section>
  );
}
