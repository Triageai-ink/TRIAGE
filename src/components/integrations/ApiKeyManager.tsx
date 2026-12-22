"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MAX_ACTIVE_KEYS, createKeySchema, formatCap, maskKey, type ApiKeyRecord } from "@/lib/integrations";
import { formatRelative, formatTimestamp } from "@/lib/leaderboard";
import { ApiClientError, createKey, listKeys, revokeKey } from "@/lib/api-client";
import CopyButton from "./CopyButton";

type FieldErrors = Partial<Record<"label" | "monthlySpendCapUsd" | "form", string>>;

/** Puts a server error next to the field it's about, or under the form. */
function serverErrors(err: unknown): FieldErrors {
  if (!(err instanceof ApiClientError)) return { form: String(err) };
  const out: FieldErrors = {};
  for (const i of err.issues) {
    if (i.field === "label" || i.field === "monthlySpendCapUsd") out[i.field] ??= i.message;
  }
  if (!out.label && !out.monthlySpendCapUsd) out.form = err.message;
  return out;
}

export default function ApiKeyManager() {
  const id = useId();
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [now, setNow] = useState<number | null>(null);
  const [label, setLabel] = useState("");
  const [cap, setCap] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [revealed, setRevealed] = useState<{ secret: string; label: string } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const revealRef = useRef<HTMLDivElement>(null);

  // Keys come from GET /api/v1/keys; the clock runs on the client only
  // (relative times depend on it). `now` stays null until the keys arrive.
  useEffect(() => {
    let live = true;
    listKeys()
      .then((r) => live && setKeys(r.keys))
      .catch((e: unknown) => live && setErrors({ form: e instanceof Error ? e.message : String(e) }))
      .finally(() => live && setNow(Date.now()));
    const iv = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      live = false;
      window.clearInterval(iv);
    };
  }, []);

  useEffect(() => {
    if (revealed) revealRef.current?.focus();
  }, [revealed]);

  const active = keys.filter((k) => !k.revokedAt);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const parsed = createKeySchema.safeParse({ label, monthlySpendCapUsd: cap });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof FieldErrors;
        next[field] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    if (active.length >= MAX_ACTIVE_KEYS) {
      setErrors({ form: `You can have up to ${MAX_ACTIVE_KEYS} active keys. Revoke one to create another.` });
      return;
    }
    if (active.some((k) => k.label.toLowerCase() === parsed.data.label.toLowerCase())) {
      setErrors({ label: "You already have an active key with this label." });
      return;
    }

    // The server makes the key (POST /api/v1/keys) and stores only its hash.
    setSaving(true);
    let created: { key: ApiKeyRecord; secret: string };
    try {
      created = await createKey(parsed.data.label, parsed.data.monthlySpendCapUsd);
    } catch (err) {
      setErrors(serverErrors(err));
      return;
    } finally {
      setSaving(false);
    }
    setKeys((ks) => [created.key, ...ks]);
    // Only the masked form is kept; the full secret lives in the banner until dismissed.
    setRevealed({ secret: created.secret, label: created.key.label });
    setErrors({});
    setLabel("");
    setCap("");
  };

  const revoke = async (keyId: string) => {
    try {
      const updated = await revokeKey(keyId);
      setKeys((ks) => ks.map((k) => (k.id === keyId ? updated : k)));
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : String(err) });
    }
    setConfirmId(null);
  };

  const err = (f: keyof FieldErrors) =>
    errors[f] ? (
      <p id={`${id}-${f}-err`} className="ig-error">
        {errors[f]}
      </p>
    ) : null;

  return (
    <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          API keys
        </h2>
        <span className="rt-tag rt-tag--sim">Sandbox · /api/v1/keys</span>
      </div>

      {revealed && (
        <div className="ig-reveal" role="alert" tabIndex={-1} ref={revealRef}>
          <p className="ig-reveal__title">
            New key for “{revealed.label}”. Copy it now.
          </p>
          <p className="ig-reveal__warn">
            You won’t be able to see this key again once you dismiss this message. Store it somewhere
            safe, like a secrets manager.
          </p>
          <div className="ig-reveal__key">
            <code>{revealed.secret}</code>
            <CopyButton text={revealed.secret} label="API key" />
          </div>
          <button type="button" className="lb-btn-ghost" onClick={() => setRevealed(null)}>
            I’ve saved it, dismiss
          </button>
        </div>
      )}

      <form className="ig-form" onSubmit={onSubmit} noValidate>
        <div className="ig-form__field">
          <label htmlFor={`${id}-label`} className="ig-label">
            Label
          </label>
          <input
            id={`${id}-label`}
            className="ig-input"
            value={label}
            maxLength={60}
            placeholder="e.g. Trading bot"
            autoComplete="off"
            aria-invalid={!!errors.label}
            aria-describedby={errors.label ? `${id}-label-err` : undefined}
            onChange={(e) => {
              setLabel(e.target.value);
              if (errors.label) setErrors((x) => ({ ...x, label: undefined }));
            }}
          />
          {err("label")}
        </div>
        <div className="ig-form__field">
          <label htmlFor={`${id}-cap`} className="ig-label">
            Monthly spend cap (USD)
          </label>
          <div className="ig-money">
            <span aria-hidden="true">$</span>
            <input
              id={`${id}-cap`}
              className="ig-input"
              value={cap}
              inputMode="decimal"
              placeholder="250"
              autoComplete="off"
              aria-invalid={!!errors.monthlySpendCapUsd}
              aria-describedby={errors.monthlySpendCapUsd ? `${id}-monthlySpendCapUsd-err` : undefined}
              onChange={(e) => {
                setCap(e.target.value);
                if (errors.monthlySpendCapUsd) setErrors((x) => ({ ...x, monthlySpendCapUsd: undefined }));
              }}
            />
          </div>
          {err("monthlySpendCapUsd")}
        </div>
        <button type="submit" className="btn-enter ig-create" disabled={saving}>
          Create key
        </button>
        {err("form")}
      </form>

      <table className="ig-keys">
        <caption className="sr-only">Your API keys</caption>
        <thead>
          <tr>
            <th scope="col">Key</th>
            <th scope="col">Label</th>
            <th scope="col" className="is-num">
              Spend cap / mo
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
              <td colSpan={5} className="ig-keys__empty">
                {now === null ? "Loading keys…" : "No keys yet. Create one above."}
              </td>
            </tr>
          )}
          {keys.map((k) => (
            <tr key={k.id} className={k.revokedAt ? "is-revoked" : undefined}>
              <td data-label="Key">
                <code className="ig-mask">{maskKey(k)}</code>
              </td>
              <td data-label="Label">{k.label}</td>
              <td data-label="Spend cap / mo" className="is-num">
                {formatCap(k.monthlySpendCapUsd)}
              </td>
              <td data-label="Last used">
                {k.lastUsedAt ? (
                  <time dateTime={k.lastUsedAt} title={formatTimestamp(k.lastUsedAt)}>
                    {now === null ? formatTimestamp(k.lastUsedAt) : formatRelative(k.lastUsedAt, now)}
                  </time>
                ) : (
                  <span className="lb-muted">Never</span>
                )}
              </td>
              <td className="ig-keys__action">
                {k.revokedAt ? (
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
                  <button
                    type="button"
                    className="ig-link"
                    onClick={() => setConfirmId(k.id)}
                    aria-label={`Revoke ${k.label}`}
                  >
                    Revoke
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ig-note">
        {active.length} of {MAX_ACTIVE_KEYS} active keys. Sandbox test keys, kept on the server until
        it restarts.
      </p>
    </section>
  );
}
