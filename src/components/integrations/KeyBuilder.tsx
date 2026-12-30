"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useConnection } from "wagmi";
import { defaultKeyName, type ApiKeyRecord, type CreateKeyResponse } from "@/lib/integrations";
import { PAYMENT_DEAD, TREASURY_MISSING_NOTICE, formatDollars, paymentQuote, stackSubtotal, treasuryWallet, type PaymentRequiredResponse } from "@/lib/payments";
import {
  CUSTOM_PROMPT_MAX,
  EMPTY_STACK_MESSAGE,
  FILTERS,
  JOBS,
  MAX_STACK,
  type FilterId,
  type JobId,
  type KeyStack,
  type KnownModel,
  type RecommendResponse,
  type RoutingMode,
} from "@/lib/smart-router";
import { ApiClientError, checkSharedModels, createFreeKey, createKey, recommendModels, updateKeyStack } from "@/lib/api-client";
import {
  CheckoutError,
  checkoutProvider,
  createPaidKey,
  pendingPayments,
  savePending,
  sendUsdc,
  waitForPayment,
  type PendingPayment,
} from "@/lib/usdc-checkout";
import { readStackLink, skippedNote, type SharedStack } from "@/lib/stack-link";
import { walletErrorMessage } from "@/lib/wallet";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";
import CheckoutSummary from "./CheckoutSummary";
import RankedModels from "./RankedModels";
import ShareStack from "./ShareStack";

/** Waits for a pause in typing before ranking again. */
const TYPING_MS = 400;

const MODES: { id: RoutingMode; title: string; text: string }[] = [
  { id: "auto", title: "Auto Route", text: "Smart Router chooses for me" },
  { id: "preselected", title: "Preselected Stack", text: `Edit & combine up to ${MAX_STACK} models` },
];

type FieldErrors = Partial<Record<"name" | "form", string>>;

/** Puts a server error next to the field it's about, or under the form. */
function serverErrors(err: unknown): FieldErrors {
  if (!(err instanceof ApiClientError)) return { form: String(err) };
  const out: FieldErrors = {};
  for (const i of err.issues) {
    if (i.field === "name") out.name ??= i.message;
    else out.form ??= i.message;
  }
  if (!Object.keys(out).length) out.form = err.message;
  return out;
}

/** `totalUsd` is null until the price is known. `paid` means a payment was already sent. */
export function createLabel(p: { signedIn: boolean; totalUsd: number | null; canPay: boolean; paid: boolean }): string {
  if (p.totalUsd && !p.canPay) return "Paid Keys Not Available Yet";
  if (p.totalUsd && !p.paid) {
    const amount = formatDollars(p.totalUsd);
    return p.signedIn ? `Pay ${amount} USDC & Create Key` : `Connect Wallet & Pay ${amount} USDC`;
  }
  if (p.totalUsd) return "Create Paid Key";
  return p.totalUsd === 0 ? "Create Free Unified Key" : "Create Unified Key";
}

const FREE_KEY_LABEL = "Create Free Unified Key ($0)";

/** What the button says while a key is being made. */
type Stage = "check" | "pay" | "confirm" | "create";
const STAGE_LABELS: Record<Stage, string> = {
  check: "Checking price…",
  pay: "Confirm in wallet…",
  confirm: "Waiting for Base…",
  create: "Creating key…",
};

interface KeyBuilderProps {
  /** The signed-in wallet, or null. Only paid keys need one. */
  owner: string | null;
  /** True until it is known whether a wallet is signed in. */
  sessionLoading: boolean;
  /** The user's keys, to suggest a name that isn't taken. */
  keys: ApiKeyRecord[];
  /** The saved key being changed, or null to create one. */
  editing: ApiKeyRecord | null;
  onCreated: (key: ApiKeyRecord, secret: string) => void;
  onUpdated: (key: ApiKeyRecord) => void;
  onCancel: () => void;
}

export default function KeyBuilder({ owner, sessionLoading, keys, editing, onCreated, onUpdated, onCancel }: KeyBuilderProps) {
  const id = useId();
  const { openWallet } = useWalletDialog();
  const { connected } = useWallet();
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
  const [known, setKnown] = useState<Record<string, KnownModel>>({});

  /** The stack in the page's address: null when it can't be read, undefined without one. */
  const [shared, setShared] = useState<SharedStack | null | undefined>(undefined);
  const [sharedCheck, setSharedCheck] = useState<{ busy: boolean; error: string | null; skipped: string | null }>({ busy: false, error: null, skipped: null });
  const [sharedAttempt, setSharedAttempt] = useState(0);

  const [name, setName] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState<Stage>("create");
  /** The one-click free key, which ignores the models and prices chosen below it. */
  const [free, setFree] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  /** The server's price, when it differed from the one on screen, and the choices it is for. */
  const [quoted, setQuoted] = useState<{ choices: string; creditUsd: number } | null>(null);
  /** Payments sent from this browser whose key hasn't been made yet. */
  const [payments, setPayments] = useState<PendingPayment[]>([]);
  useEffect(() => setPayments(pendingPayments(owner)), [owner]);

  // Opening a shared link only fills in the choices below. Making a key or paying still takes a click.
  useEffect(() => {
    if (editing) return;
    const link = readStackLink(window.location.search);
    setShared(link);
    if (!link) return;
    setJob(link.job);
    setFilters(link.filters);
    setMode(link.routingMode);
    // Empty, not the smart picks, until the link's own models have been checked
    if (link.routingMode === "preselected") setChosen([]);
  }, [editing]);

  useEffect(() => {
    if (!shared) return;
    const { modelIds, malformed } = shared;
    if (!modelIds.length) {
      setSharedCheck({ busy: false, error: null, skipped: skippedNote(malformed, 0) });
      return;
    }
    const abort = new AbortController();
    setSharedCheck({ busy: true, error: null, skipped: null });
    checkSharedModels(modelIds, abort.signal)
      .then(({ models, skipped, overLimit }) => {
        if (abort.signal.aborted) return;
        setKnown((k) => ({ ...Object.fromEntries(models.map((m) => [m.id, m])), ...k }));
        if (models.length) setChosen(models.map((m) => m.id));
        setSharedCheck({ busy: false, error: null, skipped: skippedNote(malformed + skipped, overLimit) });
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted) setSharedCheck({ busy: false, error: e instanceof Error ? e.message : String(e), skipped: null });
      });
    return () => abort.abort();
  }, [shared, sharedAttempt]);

  /** A free key only runs free models, so only those are offered when it is edited. */
  const freeKey = editing?.spendCapUsd === 0;

  const description = job === "custom" ? text.trim() : "";
  const typedDescription = useRef(description);
  useEffect(() => {
    const abort = new AbortController();
    const wait = typedDescription.current === description ? 0 : TYPING_MS;
    typedDescription.current = description;
    setRanked({ busy: true, error: null });
    const timer = window.setTimeout(() => {
      recommendModels({ job: job ?? "custom", customPrompt: description, filters: freeKey && !filters.includes("free") ? [...filters, "free"] : filters }, abort.signal)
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
  }, [job, description, filters, freeKey, attempt]);

  const smartPicks = ranking?.preselectedModelIds ?? [];
  const selected = chosen ?? smartPicks;
  const treasury = treasuryWallet();
  /** The models this key is priced on: it changes with every pick, job and priority. */
  const priced = mode === "auto" ? smartPicks : selected;
  const choices = JSON.stringify([mode, job, description, filters, priced]);
  /** Whether what is saved, or its price, depends on Smart Router's picks. */
  const usesPicks = mode === "preselected" ? !chosen : !editing;
  /** The picks on screen are for the previous job or priorities, so they have no say in the price. */
  const outdated = usesPicks && (ranked.busy || !!ranked.error);
  const subtotal = outdated ? null : quoted?.choices === choices ? quoted.creditUsd : stackSubtotal(priced, known);
  const totalUsd = subtotal === null ? null : paymentQuote(subtotal).totalUsd;
  const due = !editing && !!totalUsd;
  /** Moments when a click couldn't do what the button says. */
  const waiting = sessionLoading || sharedCheck.busy || (usesPicks && ranked.busy);
  const suggestedName = defaultKeyName(job, !totalUsd, keys.filter((k) => !k.revoked).map((k) => k.name));
  /** Sent, but its key hasn't been made: the next paid key uses it instead of paying again. */
  const paid = payments[0];
  const clearFormError = () => setErrors((e) => (e.form ? { ...e, form: undefined } : e));

  const toggleModel = (modelId: string) => {
    // The link's models are about to replace whatever is checked
    if (sharedCheck.busy) return;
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

  const forget = (wallet: string, payment: PendingPayment) => setPayments(savePending(wallet, payment.txHash, null));

  /** Asks the wallet for the payment, and keeps it in this browser until its key is made. */
  const pay = async (wallet: string, creditUsd: number): Promise<PendingPayment> => {
    setStage("pay");
    const quote = paymentQuote(creditUsd);
    const txHash = await sendUsdc(await checkoutProvider(connector), { from: wallet, treasury: treasury!, quote });
    const payment = { txHash, totalUsd: quote.totalUsd };
    setPayments(savePending(wallet, txHash, payment));
    return payment;
  };

  /** Whether the payment has landed on Base. Shows why if it hasn't. */
  const landed = async (wallet: string, payment: PendingPayment): Promise<boolean> => {
    setStage("confirm");
    const result = await waitForPayment(await checkoutProvider(connector), payment.txHash);
    if (result === "confirmed") return true;
    if (result === "failed") forget(wallet, payment);
    setErrors({
      form:
        result === "failed"
          ? "The payment failed on Base, so no USDC was sent. Try again."
          : "Base hasn’t confirmed your payment yet. Your payment is saved here: try again in a minute and you won’t be charged twice.",
    });
    return false;
  };

  const makeFreeKey = async () => {
    if (saving || free.busy) return;
    setFree({ busy: true, error: null });
    let error: string | null = null;
    try {
      const made = await createFreeKey(job, description);
      onCreated(made.key, made.secret);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    setFree({ busy: false, error });
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || waiting || free.busy) return;
    if (due && !owner) {
      openWallet();
      return;
    }
    // The server checks the name and the number of keys, before any payment is asked for.
    const next: FieldErrors = {};
    if (mode === "preselected" && !selected.length) next.form = EMPTY_STACK_MESSAGE;
    // Saving now would keep the picks for the previous job or filters.
    else if (outdated) next.form = "The model list couldn’t be loaded, so there is nothing to save yet. Try loading it again above.";
    else if (usesPicks && !smartPicks.length) next.form = "No model fits all of that. Try removing a priority.";
    else if (due && !treasury) next.form = TREASURY_MISSING_NOTICE;
    else if (due && paid && paid.totalUsd < totalUsd!) {
      next.form = `You already sent ${formatDollars(paid.totalUsd)}, and this stack costs ${formatDollars(totalUsd!)}. Remove a model or pick cheaper ones to use that payment.`;
    }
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
    let payment: PendingPayment | undefined;
    try {
      if (editing) {
        onUpdated(await updateKeyStack(editing.id, stack));
        return;
      }
      // Left blank, the server names it: it always knows which names are taken.
      const body = { ...(name.trim() ? { name: name.trim() } : {}), ...stack };
      const done = (made: CreateKeyResponse) => {
        onCreated(made.key, made.secret);
        setName("");
      };
      // Without a wallet the server only ever makes free keys, so nothing below here runs.
      payment = due ? paid : undefined;
      if (!payment) {
        // Free keys are made right here. For paid ones the server first checks everything and names the price.
        setStage(due ? "check" : "create");
        const answer: CreateKeyResponse | PaymentRequiredResponse = await createKey(body);
        if ("key" in answer) return done(answer);
        if (!owner) return openWallet();
        if (answer.quote.totalUsd !== totalUsd) {
          setQuoted({ choices, creditUsd: answer.quote.creditUsd });
          setErrors({ form: `Model prices just changed. The total is now ${formatDollars(answer.quote.totalUsd)}. Nothing was charged: check it, then try again.` });
          return;
        }
        payment = await pay(owner, answer.quote.creditUsd);
      }
      if (!owner || !(await landed(owner, payment))) return;
      setStage("create");
      done(await createPaidKey({ ...body, txHash: payment.txHash }));
      forget(owner, payment);
    } catch (err) {
      if (owner && payment && err instanceof ApiClientError && PAYMENT_DEAD.includes(err.code)) forget(owner, payment);
      if (err instanceof ApiClientError) setErrors(serverErrors(err));
      else if (err instanceof CheckoutError) setErrors({ form: err.message });
      else setErrors({ form: due ? walletErrorMessage(err, payment ? "switch" : "pay") : String(err) });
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
        {!editing && <span className="rt-panel__hint">Free models need no wallet</span>}
      </div>
      {editing && (
        <p className="ig-build__editing" role="status">
          You’re changing the models behind <strong>{editing.name}</strong> (
          <code className="ig-mask">{editing.prefix}</code>). The key stays the same, so your app needs no change.
          {freeKey && " It’s a free key, so only free models are listed. To use paid models, create a new key."}
        </p>
      )}

      {!editing && shared !== undefined && (
        <div className="ig-build__editing" role="status">
          {shared === null ? (
            "This stack link is broken or incomplete, so nothing was loaded from it. You can build your own stack below."
          ) : sharedCheck.busy ? (
            "Loading the shared stack…"
          ) : sharedCheck.error ? (
            <>
              {sharedCheck.error}{" "}
              <button type="button" className="ig-link" onClick={() => setSharedAttempt((n) => n + 1)}>
                Try again
              </button>
            </>
          ) : (
            <>
              Stack shared via link. Review and create your key.
              {sharedCheck.skipped && ` ${sharedCheck.skipped}`}
              {shared.job === "custom" && " The job was described in the sender’s own words, which links leave out."}
            </>
          )}
        </div>
      )}

      {!editing && (
        <div className="ig-free">
          <div className="ig-free__text">
            <h3 className="ig-free__title">Start free in one click</h3>
            <p className="ig-free__note">No wallet and no payment. Your key runs the top free models for what you’re building.</p>
          </div>
          <button type="button" className="btn-enter ig-free__btn" disabled={saving || free.busy} onClick={makeFreeKey}>
            {free.busy ? STAGE_LABELS.create : FREE_KEY_LABEL}
          </button>
          {free.error && (
            <p className="ig-error" role="alert">
              {free.error}
            </p>
          )}
        </div>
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
        {!editing && (
          <ShareStack
            // Auto Route picks its models live, so its link only has models if the user chose some
            stack={sharedCheck.busy || (mode === "preselected" && (outdated || !selected.length)) ? null : { job, filters, routingMode: mode, selectedModels: mode === "auto" ? (chosen ?? []) : selected }}
            described={job === "custom" && !!description}
          />
        )}
      </div>

      <form className="ig-form ig-build__bar" onSubmit={onSubmit} noValidate>
        {editing ? (
          <div className="ig-build__actions">
            <button type="submit" className="btn-enter" disabled={saving || waiting}>
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button type="button" className="lb-btn-ghost" onClick={onCancel}>
              Cancel
            </button>
          </div>
        ) : (
          <>
            <div className="ig-form__field ig-build__name">
              <label htmlFor={`${id}-name`} className="ig-label">
                Key name
              </label>
              <input
                id={`${id}-name`}
                className="ig-input"
                value={name}
                maxLength={60}
                placeholder={suggestedName}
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
            {subtotal !== null && (
              <CheckoutSummary
                subtotal={subtotal}
                modelCount={priced.length}
                perRequest={priced.some((m) => !!known[m]?.pricePerRequest)}
                canPay={!!treasury}
                paid={paid}
                disabled={saving}
                onUseFree={useFreeModels}
              />
            )}
            <div className="ig-build__actions">
              <button type="submit" className="btn-enter ig-create" disabled={saving || waiting || free.busy || (due && !treasury)}>
                {saving ? STAGE_LABELS[stage] : waiting ? "Checking price…" : createLabel({ signedIn, totalUsd, canPay: !!treasury, paid: !!paid })}
              </button>
              {/* The same free key as the button at the top, next to the price */}
              {due && (
                <button type="button" className="lb-btn-ghost ig-free-alt" disabled={saving || free.busy} onClick={makeFreeKey}>
                  {free.busy ? STAGE_LABELS.create : FREE_KEY_LABEL}
                </button>
              )}
            </div>
            {due && free.error && (
              <p className="ig-error">{free.error}</p>
            )}
          </>
        )}
        {fieldError("form")}
        {!signedIn && due && (
          <p className="ig-build__hint">
            You’ll {connected ? "verify" : "connect"} your wallet to pay for the key. Signing in is free: no gas and no transaction.
          </p>
        )}
        {!signedIn && !editing && totalUsd === 0 && (
          <p className="ig-build__hint">No wallet needed. Your free key is saved to this browser, so manage it from here.</p>
        )}
      </form>
    </section>
  );
}
