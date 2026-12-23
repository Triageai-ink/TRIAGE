"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DEFAULT_SPEND_CAP, createKeySchema, type ApiKeyRecord } from "@/lib/integrations";
import {
  CUSTOM_PROMPT_MAX,
  EMPTY_STACK_MESSAGE,
  FILTERS,
  JOBS,
  MAX_STACK,
  type FilterId,
  type JobId,
  type KeyStack,
  type RecommendResponse,
  type RoutingMode,
} from "@/lib/smart-router";
import { ApiClientError, createKey, recommendModels, updateKeyStack } from "@/lib/api-client";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";
import RankedModels from "./RankedModels";

/** Waits for a pause in typing before ranking again. */
const TYPING_MS = 400;

const MODES: { id: RoutingMode; title: string; text: string }[] = [
  { id: "auto", title: "Auto Route", text: "Smart Router chooses for me" },
  { id: "preselected", title: "Preselected Stack", text: `Edit & combine up to ${MAX_STACK} models` },
];

type FieldErrors = Partial<Record<"name" | "spendCapUsd" | "form", string>>;

/** Puts a server error next to the field it's about, or under the form. */
function serverErrors(err: unknown): FieldErrors {
  if (!(err instanceof ApiClientError)) return { form: String(err) };
  const out: FieldErrors = {};
  for (const i of err.issues) {
    if (i.field === "name" || i.field === "spendCapUsd") out[i.field] ??= i.message;
    else out.form ??= i.message;
  }
  if (!Object.keys(out).length) out.form = err.message;
  return out;
}

interface KeyBuilderProps {
  signedIn: boolean;
  /** The saved key being changed, or null to create one. */
  editing: ApiKeyRecord | null;
  onCreated: (key: ApiKeyRecord, secret: string) => void;
  onUpdated: (key: ApiKeyRecord) => void;
  onCancel: () => void;
}

export default function KeyBuilder({ signedIn, editing, onCreated, onUpdated, onCancel }: KeyBuilderProps) {
  const id = useId();
  const { openWallet } = useWalletDialog();
  const { connected, isDemo } = useWallet();

  const [job, setJob] = useState<JobId | null>(editing ? editing.job : "coding");
  /** The pill to go back to when the description is cleared. */
  const lastPill = useRef<JobId | null>(job === "custom" ? "coding" : job);
  const [text, setText] = useState(editing?.customPrompt ?? "");
  const [filters, setFilters] = useState<FilterId[]>(editing?.filters ?? []);
  const [mode, setMode] = useState<RoutingMode>(editing?.routingMode ?? "auto");
  /** Null until the user changes the stack: it then follows Smart Router's picks. */
  const [chosen, setChosen] = useState<string[] | null>(editing?.selectedModels.length ? editing.selectedModels : null);

  const [ranking, setRanking] = useState<RecommendResponse | null>(null);
  const [ranked, setRanked] = useState<{ busy: boolean; error: string | null }>({ busy: true, error: null });
  const [attempt, setAttempt] = useState(0);
  const [showAll, setShowAll] = useState(false);
  /** Names of every model seen so far, for chosen ones that a new ranking leaves out. */
  const [names, setNames] = useState<Record<string, string>>({});

  const [name, setName] = useState("");
  const [cap, setCap] = useState(String(DEFAULT_SPEND_CAP));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  const description = job === "custom" ? text.trim() : "";
  const typedDescription = useRef(description);
  useEffect(() => {
    const abort = new AbortController();
    const wait = typedDescription.current === description ? 0 : TYPING_MS;
    typedDescription.current = description;
    setRanked({ busy: true, error: null });
    const timer = window.setTimeout(() => {
      recommendModels({ job: job ?? "custom", customPrompt: description, filters }, abort.signal)
        .then((r) => {
          if (abort.signal.aborted) return;
          setRanking(r);
          setNames((n) => ({ ...n, ...Object.fromEntries(r.rankedModels.map((m) => [m.id, m.name])) }));
          setRanked({ busy: false, error: null });
        })
        .catch((e: unknown) => {
          if (!abort.signal.aborted) setRanked({ busy: false, error: e instanceof Error ? e.message : String(e) });
        });
    }, wait);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [job, description, filters, attempt]);

  const smartPicks = ranking?.preselectedModelIds ?? [];
  const selected = chosen ?? smartPicks;
  const clearFormError = () => setErrors((e) => (e.form ? { ...e, form: undefined } : e));

  const toggleModel = (modelId: string) => {
    clearFormError();
    if (selected.includes(modelId)) setChosen(selected.filter((m) => m !== modelId));
    else if (selected.length < MAX_STACK) setChosen([...selected, modelId]);
  };
  const pickJob = (next: JobId) => {
    lastPill.current = next;
    setJob(next);
    setText("");
  };
  const describe = (value: string) => {
    setText(value);
    setJob(value.trim() ? "custom" : lastPill.current);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!signedIn) {
      openWallet();
      return;
    }
    const next: FieldErrors = {};
    const parsed = createKeySchema.safeParse({ name, spendCapUsd: cap });
    if (!editing && !parsed.success) {
      for (const issue of parsed.error.issues) next[issue.path[0] as "name" | "spendCapUsd"] ??= issue.message;
    }
    if (mode === "preselected" && !selected.length) next.form = EMPTY_STACK_MESSAGE;
    // Saving now would keep the picks for the previous job or filters.
    else if (mode === "preselected" && !chosen && (ranked.busy || ranked.error)) next.form = "The model list is still loading. Try again in a moment.";
    setErrors(next);
    if (Object.keys(next).length) return;

    const stack: Partial<KeyStack> = {
      job,
      customPrompt: description || null,
      filters,
      routingMode: mode,
      ...(mode === "preselected" ? { selectedModels: selected } : {}),
    };
    setSaving(true);
    try {
      if (editing) {
        onUpdated(await updateKeyStack(editing.id, stack));
        return;
      }
      const created = await createKey({ ...parsed.data!, ...stack });
      onCreated(created.key, created.secret);
      setName("");
      setCap(String(DEFAULT_SPEND_CAP));
    } catch (err) {
      setErrors(serverErrors(err));
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (f: keyof FieldErrors) =>
    errors[f] && (
      <p id={`${id}-${f}-err`} className="ig-error" role="alert">
        {errors[f]}
      </p>
    );
  const step = (n: number, title: string) => (
    <h3 className="ig-build__title" id={`${id}-s${n}`}>
      <span className="ig-build__num" aria-hidden="true">
        {n}
      </span>
      <span className="sr-only">Step {n}: </span>
      {title}
    </h3>
  );

  return (
    <section className="lb-panel rt-panel ig-build" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          {editing ? "Edit models" : "Build your unified key"}
        </h2>
        {!editing && <span className="rt-panel__hint">Free to explore, no wallet needed</span>}
      </div>
      {editing && (
        <p className="ig-build__editing" role="status">
          You’re changing the models behind <strong>{editing.name}</strong> (
          <code className="ig-mask">{editing.prefix}</code>). The key stays the same, so your app needs no change.
        </p>
      )}

      <div className="ig-build__step" role="group" aria-labelledby={`${id}-s1`}>
        {step(1, "What are you building?")}
        <div className="lb-pills">
          {JOBS.map((j) => (
            <button
              key={j.id}
              type="button"
              aria-pressed={job === j.id}
              className={`lb-pill ig-job${job === j.id ? " is-active" : ""}`}
              onClick={() => pickJob(j.id)}
            >
              {j.label}
            </button>
          ))}
        </div>
        <input
          className="ig-input ig-build__describe"
          value={text}
          maxLength={CUSTOM_PROMPT_MAX}
          aria-label="Or describe what you’re building"
          placeholder="Or describe what you’re building, e.g. making video edits…"
          autoComplete="off"
          onChange={(e) => describe(e.target.value)}
        />
      </div>

      <div className="ig-build__step" role="group" aria-labelledby={`${id}-s2`}>
        {step(2, "Pick your priorities")}
        <div className="lb-pills">
          {FILTERS.map((f) => {
            const on = filters.includes(f.id);
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                title={f.hint}
                className={`lb-pill${on ? " is-active" : ""}`}
                onClick={() => setFilters(on ? filters.filter((x) => x !== f.id) : [...filters, f.id])}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="ig-build__step" role="group" aria-labelledby={`${id}-s3`}>
        {step(3, "Choose how models are picked")}
        <div className="ig-modes" role="radiogroup" aria-label="Routing mode">
          {MODES.map((m) => (
            <label key={m.id} className={`ig-mode${mode === m.id ? " is-on" : ""}`}>
              <input
                type="radio"
                className="sr-only"
                name={`${id}-mode`}
                checked={mode === m.id}
                onChange={() => {
                  setMode(m.id);
                  clearFormError();
                }}
              />
              <span className="ig-mode__title">{m.title}</span>
              <span className="ig-mode__text">{m.text}</span>
            </label>
          ))}
        </div>

        {mode === "preselected" && (
          <div className="ig-picked">
            <div className="ig-picked__head">
              <span className="ig-picked__count" role="status">
                {selected.length} / {MAX_STACK} models selected
              </span>
              {chosen && smartPicks.length > 0 && (
                <button type="button" className="ig-link" onClick={() => setChosen(null)}>
                  Use smart picks
                </button>
              )}
            </div>
            {selected.length > 0 ? (
              <ul className="ig-picked__list" aria-label="Your stack">
                {selected.map((m) => (
                  <li key={m} className="ig-picked__chip">
                    {names[m] ?? m}
                    <button type="button" onClick={() => toggleModel(m)} aria-label={`Remove ${names[m] ?? m}`}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ig-picked__empty">Check the models you want below.</p>
            )}
          </div>
        )}

        <p className="ig-build__status" role="status">
          {ranked.busy && !ranking
            ? "Ranking models…"
            : ranking &&
              `${ranking.matchCount} of ${ranking.scannedCount} models match, best first. ${
                mode === "auto"
                  ? "Triage uses the top pick and moves to the next one if it’s busy."
                  : "Triage uses the best one in your stack for each prompt and moves to the next one if it’s busy."
              }`}
          {ranking?.source === "built-in" && " The live model list is unavailable right now, so this is a short list with sample prices."}
        </p>
        {ranked.error && (
          <p className="ig-error" role="alert">
            {ranked.error}{" "}
            <button type="button" className="ig-link" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </p>
        )}
        {ranking && ranking.matchCount === 0 && !ranked.busy && (
          <p className="ig-build__none">No model fits all of that. Try removing a priority.</p>
        )}
        {ranking && ranking.matchCount > 0 && (
          <RankedModels
            models={ranking.rankedModels}
            smartPicks={smartPicks}
            mode={mode}
            selected={selected}
            onToggle={toggleModel}
            showAll={showAll}
            onShowAll={setShowAll}
            busy={ranked.busy}
          />
        )}
      </div>

      <form className="ig-form ig-build__bar" onSubmit={onSubmit} noValidate>
        {editing ? (
          <div className="ig-build__actions">
            <button type="submit" className="btn-enter" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button type="button" className="lb-btn-ghost" onClick={onCancel}>
              Cancel
            </button>
          </div>
        ) : (
          <>
            <div className="ig-form__field">
              <label htmlFor={`${id}-name`} className="ig-label">
                Key name
              </label>
              <input
                id={`${id}-name`}
                className="ig-input"
                value={name}
                maxLength={60}
                placeholder="e.g. Trading bot"
                autoComplete="off"
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? `${id}-name-err` : undefined}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name) setErrors((x) => ({ ...x, name: undefined }));
                }}
              />
              {fieldError("name")}
            </div>
            <div className="ig-form__field">
              <label htmlFor={`${id}-cap`} className="ig-label">
                Spend cap (USD, total)
              </label>
              <div className="ig-money">
                <span aria-hidden="true">$</span>
                <input
                  id={`${id}-cap`}
                  className="ig-input"
                  value={cap}
                  inputMode="decimal"
                  placeholder={String(DEFAULT_SPEND_CAP)}
                  autoComplete="off"
                  aria-invalid={!!errors.spendCapUsd}
                  aria-describedby={errors.spendCapUsd ? `${id}-spendCapUsd-err` : undefined}
                  onChange={(e) => {
                    setCap(e.target.value);
                    if (errors.spendCapUsd) setErrors((x) => ({ ...x, spendCapUsd: undefined }));
                  }}
                />
              </div>
              {fieldError("spendCapUsd")}
            </div>
            <button type="submit" className="btn-enter ig-create" disabled={saving}>
              {saving ? "Creating…" : "Create Unified Key"}
            </button>
          </>
        )}
        {fieldError("form")}
        {!signedIn && (
          <p className="ig-build__hint">
            You’ll {connected && !isDemo ? "verify" : "connect"} your wallet to save the key. It’s free: no gas and no transaction.
          </p>
        )}
      </form>
    </section>
  );
}
