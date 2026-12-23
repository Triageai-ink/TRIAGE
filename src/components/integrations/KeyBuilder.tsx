"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useConnection } from "wagmi";
import { DEFAULT_SPEND_CAP, MAX_ACTIVE_KEYS, createKeySchema, type ApiKeyRecord } from "@/lib/integrations";
import { DEFAULT_CREDIT_PACK, formatDollars, paymentQuote, stackCost, treasuryWallet, type CreditPack, type StackCost } from "@/lib/payments";
import {
  CUSTOM_PROMPT_MAX,
  EMPTY_STACK_MESSAGE,
  FILTERS,
  JOBS,
  MAX_STACK,
  type FilterId,
  type JobId,
  type KeyStack,
  type RankedModel,
  type RecommendResponse,
  type RoutingMode,
} from "@/lib/smart-router";
import { ApiClientError, createKey, recommendModels, updateKeyStack } from "@/lib/api-client";
import {
  CheckoutError,
  checkoutProvider,
  pendingPayments,
  recordWithRetry,
  savePending,
  sendUsdc,
  waitForPayment,
  type PendingPayment,
} from "@/lib/usdc-checkout";
import { walletErrorMessage } from "@/lib/wallet";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";
import CheckoutSummary from "./CheckoutSummary";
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

export function createLabel(p: { signedIn: boolean; cost: StackCost | null; checkout: boolean; paid: boolean; total: string }): string {
  if (p.paid) return p.signedIn ? "Create Paid Key" : "Connect Wallet & Create Key";
  if (p.checkout) return p.signedIn ? `Pay ${p.total} USDC & Create Key` : `Connect Wallet & Pay ${p.total} USDC`;
  if (!p.signedIn) return "Connect Wallet & Create Key";
  return p.cost === "free" ? "Create Free Unified Key" : "Create Unified Key";
}

/** What the button says while a key is being made. */
type Stage = "pay" | "confirm" | "create";
const STAGE_LABELS: Record<Stage, string> = {
  pay: "Confirm in wallet…",
  confirm: "Waiting for Base…",
  create: "Creating key…",
};

interface KeyBuilderProps {
  /** The signed-in wallet, or null. */
  owner: string | null;
  /** That wallet's keys, to catch a full list or a repeated name before it pays. */
  keys: ApiKeyRecord[];
  /** The saved key being changed, or null to create one. */
  editing: ApiKeyRecord | null;
  onCreated: (key: ApiKeyRecord, secret: string) => void;
  onUpdated: (key: ApiKeyRecord) => void;
  onCancel: () => void;
}

export default function KeyBuilder({ owner, keys, editing, onCreated, onUpdated, onCancel }: KeyBuilderProps) {
  const id = useId();
  const { openWallet } = useWalletDialog();
  const { connected, isDemo } = useWallet();
  const { connector } = useConnection();
  const signedIn = !!owner;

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
  /** Every model seen so far, for chosen ones that a new ranking leaves out. */
  const [known, setKnown] = useState<Record<string, RankedModel>>({});

  const [name, setName] = useState("");
  const [cap, setCap] = useState(String(DEFAULT_SPEND_CAP));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState<Stage>("create");
  const [credit, setCredit] = useState<CreditPack>(DEFAULT_CREDIT_PACK);
  /** Payments sent from this browser that aren't fully dealt with yet. */
  const [payments, setPayments] = useState<PendingPayment[]>([]);
  useEffect(() => setPayments(pendingPayments(owner)), [owner]);
  const [recording, setRecording] = useState(false);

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
          setKnown((k) => ({ ...k, ...Object.fromEntries(r.rankedModels.map((m) => [m.id, m])) }));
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
  const treasury = treasuryWallet();
  const cost = stackCost(mode === "auto" ? smartPicks : selected, known);
  /** Sent, but its key hasn't been made: the next key uses it instead of paying again. */
  const paid = payments.find((p) => !p.apiKeyId);
  const unrecorded = payments.filter((p): p is Required<PendingPayment> => !!p.apiKeyId);
  const checkout = !editing && (!!paid || (cost === "paid" && !!treasury));
  const creditUsd = paid?.creditUsd ?? credit;
  const total = formatDollars(paymentQuote(creditUsd).totalUsd);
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

  const useFreeModels = () => {
    setFilters((f) => (f.includes("free") ? f : [...f, "free"]));
    setChosen(null);
    clearFormError();
  };

  /** Pays if that's still needed. Returns the payment, or null after showing why there is none. */
  const settle = async (wallet: string): Promise<PendingPayment | null> => {
    const provider = await checkoutProvider(connector);
    let payment = paid;
    if (!payment) {
      setStage("pay");
      const txHash = await sendUsdc(provider, { from: wallet, treasury: treasury!, quote: paymentQuote(credit) });
      payment = { txHash, creditUsd: credit };
      setPayments(savePending(wallet, txHash, payment));
    }
    setStage("confirm");
    const result = await waitForPayment(provider, payment.txHash);
    if (result === "confirmed") return payment;
    if (result === "failed") setPayments(savePending(wallet, payment.txHash, null));
    setErrors({
      form:
        result === "failed"
          ? "The payment failed on Base, so no USDC was sent. Try again."
          : "Base hasn’t confirmed your payment yet. Your payment is saved here: try again in a minute and you won’t be charged twice.",
    });
    return null;
  };

  const record = async (wallet: string, payment: Required<PendingPayment>) => {
    setRecording(true);
    try {
      await recordWithRetry(payment);
      setPayments(savePending(wallet, payment.txHash, null));
    } catch (err) {
      console.warn("Couldn't save the payment.", err);
    } finally {
      setRecording(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!owner) {
      openWallet();
      return;
    }
    const next: FieldErrors = {};
    const parsed = createKeySchema.safeParse({ name, spendCapUsd: checkout ? String(creditUsd) : cap });
    if (!editing && !parsed.success) {
      for (const issue of parsed.error.issues) next[issue.path[0] as "name" | "spendCapUsd"] ??= issue.message;
    }
    /** Whether what is saved, or its price, depends on the ranking now on screen. */
    const usesPicks = mode === "preselected" ? !chosen : !editing;
    if (mode === "preselected" && !selected.length) next.form = EMPTY_STACK_MESSAGE;
    // Saving now would keep the picks for the previous job or filters.
    else if (usesPicks && (ranked.busy || ranked.error)) next.form = "The model list is still loading. Try again in a moment.";
    else if (usesPicks && !smartPicks.length) next.form = "No model fits all of that. Try removing a priority.";
    // Checked here so nobody pays for a key that then can't be made
    const active = keys.filter((k) => !k.revoked);
    if (!editing && active.length >= MAX_ACTIVE_KEYS) next.form ??= `You can have up to ${MAX_ACTIVE_KEYS} active keys. Revoke one to create another.`;
    if (!editing && active.some((k) => k.name.toLowerCase() === name.trim().toLowerCase())) next.name ??= "You already have an active key with this name.";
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
      const payment = checkout ? await settle(owner) : null;
      if (checkout && !payment) return;
      setStage("create");
      const created = await createKey({ ...parsed.data!, ...stack });
      onCreated(created.key, created.secret);
      setName("");
      setCap(String(DEFAULT_SPEND_CAP));
      if (payment) {
        const made = { ...payment, apiKeyId: created.key.id };
        setPayments(savePending(owner, payment.txHash, made));
        void record(owner, made);
      }
    } catch (err) {
      if (err instanceof ApiClientError) setErrors(serverErrors(err));
      else if (err instanceof CheckoutError) setErrors({ form: err.message });
      else setErrors({ form: checkout ? walletErrorMessage(err, paid ? "switch" : "pay") : String(err) });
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
                    {known[m]?.name ?? m}
                    <button type="button" onClick={() => toggleModel(m)} aria-label={`Remove ${known[m]?.name ?? m}`}>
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
            {!checkout && (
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
            )}
            {(cost || paid) && (
              <CheckoutSummary
                cost={cost ?? "paid"}
                credit={creditUsd}
                onCredit={setCredit}
                canPay={!!treasury}
                paidTx={paid?.txHash}
                disabled={saving}
                onUseFree={useFreeModels}
              />
            )}
            <button type="submit" className="btn-enter ig-create" disabled={saving}>
              {saving ? STAGE_LABELS[stage] : createLabel({ signedIn, cost, checkout, paid: !!paid, total })}
            </button>
          </>
        )}
        {fieldError("form")}
        {!signedIn && (
          <p className="ig-build__hint">
            You’ll {connected && !isDemo ? "verify" : "connect"} your wallet to save the key. Signing in is free: no gas and no transaction.
          </p>
        )}
      </form>
      {unrecorded.length > 0 && !recording && owner && (
        <p className="ig-note" role="status">
          Your payment went through and your key works, but we couldn’t save the receipt.{" "}
          <button type="button" className="ig-link" onClick={() => unrecorded.forEach((p) => void record(owner, p))}>
            Save it now
          </button>
        </p>
      )}
    </section>
  );
}
