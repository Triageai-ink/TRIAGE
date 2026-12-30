"use client";

import Link from "next/link";
import { useId, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useWalletSession } from "@/components/wallet/WalletSession";
import { AUTO_MODEL, KEY_PLACEHOLDER, codingTools, maskKey, type CodingToolId } from "@/lib/coding-tools";
import { onKeyChange, readKey, visibleTo } from "@/lib/session-key";
import CodeBlock from "./CodeBlock";

/** Setup steps for Cursor, Cline and Continue. A key made in this tab can be filled in; it stays in memory. */
export default function CodingTools() {
  const id = useId();
  const { address } = useWalletSession();
  const made = visibleTo(useSyncExternalStore(onKeyChange, readKey, () => null), address);
  const [tab, setTab] = useState<CodingToolId>("cursor");
  /** The id of the key the user chose to fill in. */
  const [filledId, setFilledId] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [picked, setPicked] = useState(AUTO_MODEL);

  const filled = made && made.key.id === filledId ? made : null;
  const models = [AUTO_MODEL, ...(filled?.key.selectedModels ?? [])];
  const model = models.includes(picked) ? picked : AUTO_MODEL;
  const secret = filled?.secret ?? KEY_PLACEHOLDER;
  // What the copy buttons take, and the same guides as they appear on screen
  const tools = codingTools(secret, model);
  const visible = filled && !shown ? codingTools(maskKey(secret), model) : tools;

  const fill = (keyId: string | null) => {
    setFilledId(keyId);
    setShown(false);
    setPicked(AUTO_MODEL);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = tools.findIndex((t) => t.id === tab);
    const next = { ArrowRight: (i + 1) % tools.length, ArrowLeft: (i - 1 + tools.length) % tools.length, Home: 0, End: tools.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setTab(tools[next].id);
    document.getElementById(`${id}-tab-${tools[next].id}`)?.focus();
  };

  return (
    <section className="ig ig-tools" aria-labelledby={`${id}-h`}>
      <div className="lb-panel rt-panel">
        <h2 id={`${id}-h`} className="ig-guide__title">
          Use Triage in your coding tool
        </h2>
        <p className="ig-intro">
          Copy these values into Cursor, Cline or Continue. Free models work at $0 with a free key.
        </p>

        <div className="ig-picked">
          {filled ? (
            <>
              <div className="ig-picked__head">
                <span className="ig-picked__count" role="status">
                  Using your key “{filled.key.name}”
                </span>
                <span className="ig-confirm">
                  <button type="button" className="ig-link" onClick={() => setShown(!shown)}>
                    {shown ? "Hide key" : "Show key"}
                  </button>
                  <button type="button" className="ig-link" onClick={() => fill(null)}>
                    Take it out
                  </button>
                </span>
              </div>
              <p className="ig-picked__empty">The copy buttons copy the full key, even while it’s hidden. It’s kept in this tab only, until you reload or close it.</p>
              {models.length > 1 && (
                <div className="ig-tools__model">
                  <label className="ig-label" htmlFor={`${id}-model`}>
                    Model ID
                  </label>
                  <select id={`${id}-model`} className="lb-select" value={model} onChange={(e) => setPicked(e.target.value)}>
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m === AUTO_MODEL ? "auto (Smart Router)" : m}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          ) : made ? (
            <div className="ig-picked__head">
              <span className="ig-picked__count">You just made “{made.key.name}”.</span>
              <button type="button" className="lb-btn-ghost" onClick={() => fill(made.key.id)}>
                Fill in my new key
              </button>
            </div>
          ) : (
            <div className="ig-picked__head">
              <span className="ig-picked__empty ig-tools__none">
                Put your own key in place of <code className="ig-inline">{KEY_PLACEHOLDER}</code>. No key yet?
              </span>
              <Link className="link-quiet" href="/router">
                Create a free key →
              </Link>
            </div>
          )}
        </div>

        <div className="ig-tabs lb-pills" role="tablist" aria-label="Coding tool">
          {tools.map((t) => {
            const on = t.id === tab;
            return (
              <button
                key={t.id}
                id={`${id}-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={`${id}-panel-${t.id}`}
                tabIndex={on ? 0 : -1}
                className={`lb-pill${on ? " is-active" : ""}`}
                onClick={() => setTab(t.id)}
                onKeyDown={onKeyDown}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {tools.map((t, ti) => (
          <div key={t.id} id={`${id}-panel-${t.id}`} role="tabpanel" aria-labelledby={`${id}-tab-${t.id}`} hidden={t.id !== tab} className="ig-panel">
            <ol className="ig-guide">
              {t.steps.map((s, si) => (
                <li key={s.title} className="ig-guide__step">
                  <span className="ig-build__num" aria-hidden="true">
                    {si + 1}
                  </span>
                  <div className="ig-guide__body">
                    <h3 className="ig-guide__step-title">{s.title}</h3>
                    <p className="ig-guide__text">{s.text}</p>
                    {s.copy?.map((c, ci) => (
                      <CodeBlock key={c.label} title={c.label} code={c.code} display={visible[ti].steps[si].copy![ci].code} copyLabel={c.label} />
                    ))}
                  </div>
                </li>
              ))}
            </ol>
            <p className="ig-note">
              {t.note}{" "}
              <a className="link-quiet" href={t.docs} target="_blank" rel="noopener noreferrer">
                {t.label} docs ↗
              </a>
            </p>
          </div>
        ))}

        <p className="ig-note">
          <code className="ig-inline">{AUTO_MODEL}</code> lets Smart Router choose from what’s saved with your key; any model ID from your stack works too. Every answer says
          which model replied and whether a backup stepped in: see{" "}
          <Link className="link-quiet" href="/docs#api">
            the failover headers
          </Link>
          . To never switch models, use{" "}
          <Link className="link-quiet" href="/docs#strict-mode">
            strict mode
          </Link>{" "}
          (<code className="ig-inline">X-Triage-Fallback: false</code>).
        </p>
      </div>
    </section>
  );
}
