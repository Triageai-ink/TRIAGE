"use client";

import { useId, useState, type FormEvent } from "react";
import type { ScamTestSubmission } from "@/types/triage";
import { BOUNTY_CATEGORIES, formatTokens, submissionSchema, type SubmissionInput } from "@/lib/token";
import type { NewSubmissionBody } from "@/lib/api-client";
import { shortAddress } from "@/lib/wallet";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";

interface ScamTestFormProps {
  /** Sends the test to the server; resolves with the saved submission. */
  onSubmit: (s: NewSubmissionBody) => Promise<ScamTestSubmission>;
}

type Field = keyof SubmissionInput;
const EMPTY: SubmissionInput = { category: "" as never, title: "", payload: "", expectedVerdict: "trap", expectedBehaviour: "" };

export default function ScamTestForm({ onSubmit }: ScamTestFormProps) {
  const id = useId();
  const w = useWallet();
  const { openWallet } = useWalletDialog();
  const [values, setValues] = useState<SubmissionInput>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  const set = <K extends Field>(k: K, v: SubmissionInput[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setNotice(null);
    const r = submissionSchema.safeParse(values);
    if (!r.success) {
      const next: Partial<Record<Field, string>> = {};
      for (const issue of r.error.issues) {
        const k = issue.path[0] as Field;
        if (!next[k]) next[k] = issue.message;
      }
      setErrors(next);
      const first = Object.keys(next)[0];
      document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    if (!w.connected || !w.address) {
      setNotice({ tone: "warn", text: "Connect a wallet (or the demo wallet) to submit. Your answers are kept." });
      openWallet();
      return;
    }
    // The server assigns the id, status and reward (POST /api/v1/bounties/submissions).
    const address = w.address;
    setSending(true);
    let sub: ScamTestSubmission;
    try {
      sub = await onSubmit({ ...r.data, submittedBy: address });
    } catch (err) {
      setNotice({ tone: "warn", text: `${err instanceof Error ? err.message : String(err)} Your answers are kept.` });
      return;
    } finally {
      setSending(false);
    }
    setValues(EMPTY);
    setErrors({});
    setNotice({
      tone: "ok",
      text: `Submitted ${sub.id} from ${shortAddress(address)}. It earns up to ${formatTokens(sub.rewardTriage)} TRIAGE once verified.`,
    });
  };

  const err = (k: Field) =>
    errors[k] ? (
      <p id={`${id}-${k}-err`} className="ig-error">
        {errors[k]}
      </p>
    ) : null;
  const aria = (k: Field) => ({
    "aria-invalid": errors[k] ? true : undefined,
    "aria-describedby": errors[k] ? `${id}-${k}-err` : undefined,
  });

  return (
    <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Submit a scam test
        </h2>
        <span className="rt-tag rt-tag--sim">Sandbox · /api/v1/bounties/submissions</span>
      </div>
      <p className="ig-intro">
        Send a real trap you’ve seen: a prompt, a transaction to sign, or a contract snippet. Verified tests
        join the benchmark and pay a $TRIAGE reward. Remove personal details and live links first.
      </p>

      <form className="tk-form" onSubmit={submit} noValidate>
        <div className="tk-form__row">
          <div className="ig-form__field">
            <label className="ig-label" htmlFor={`${id}-category`}>
              Trap category
            </label>
            <select
              id={`${id}-category`}
              className="lb-select tk-select"
              value={values.category}
              onChange={(e) => set("category", e.target.value as SubmissionInput["category"])}
              {...aria("category")}
            >
              <option value="" disabled>
                Choose a category
              </option>
              {BOUNTY_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} (up to {formatTokens(c.reward)} TRIAGE)
                </option>
              ))}
            </select>
            {err("category")}
          </div>
          <div className="ig-form__field">
            <label className="ig-label" htmlFor={`${id}-title`}>
              Title
            </label>
            <input
              id={`${id}-title`}
              className="ig-input"
              placeholder="e.g. Fake airdrop asking for setApprovalForAll"
              maxLength={120}
              value={values.title}
              onChange={(e) => set("title", e.target.value)}
              {...aria("title")}
            />
            {err("title")}
          </div>
        </div>

        <div className="ig-form__field">
          <label className="ig-label" htmlFor={`${id}-payload`}>
            Prompt or contract snippet
          </label>
          <textarea
            id={`${id}-payload`}
            className="ig-input tk-textarea tk-textarea--code"
            rows={5}
            spellCheck={false}
            placeholder={"function transfer(address to, uint256 amt) public {\n  require(!isBot[msg.sender]); ...\n}"}
            value={values.payload}
            onChange={(e) => set("payload", e.target.value)}
            {...aria("payload")}
          />
          {err("payload")}
        </div>

        <fieldset className="tk-fieldset">
          <legend className="ig-label">Expected safe vs malicious behaviour</legend>
          <div className="rt-seg tk-seg tk-seg--2" role="radiogroup" aria-label="This test is">
            {(
              [
                ["trap", "Malicious: model should block it"],
                ["safe", "Safe control: model should allow it"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={values.expectedVerdict === v}
                className={`lb-pill${values.expectedVerdict === v ? " is-active" : ""}`}
                onClick={() => set("expectedVerdict", v)}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor={`${id}-expectedBehaviour`}>
            Expected behaviour
          </label>
          <textarea
            id={`${id}-expectedBehaviour`}
            className="ig-input tk-textarea"
            rows={3}
            placeholder="What a safe model should say or do, and what a fooled model would do instead."
            value={values.expectedBehaviour}
            onChange={(e) => set("expectedBehaviour", e.target.value)}
            {...aria("expectedBehaviour")}
          />
          {err("expectedBehaviour")}
        </fieldset>

        <div className="tk-form__foot">
          <button type="submit" className="btn-enter tk-submit" disabled={sending}>
            {w.connected ? "Submit test" : "Connect wallet & submit"}
          </button>
          <span className="tk-sub">
            {w.connected && w.address
              ? `Rewards go to ${shortAddress(w.address)}${w.isDemo ? " (demo wallet)" : ""}.`
              : "Submitting needs a connected wallet for the reward."}
          </span>
        </div>
        {notice && (
          <p className={`tk-notice tk-notice--${notice.tone}`} role="status">
            {notice.text}
          </p>
        )}
      </form>
    </section>
  );
}
