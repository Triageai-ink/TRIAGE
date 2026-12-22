"use client";

import { useId, useState } from "react";
import {
  API_BASE_URL,
  POLICY_HEADER_VALUES,
  QUICKSTART_LANGS,
  ROUTER_MODEL,
  quickstartSnippet,
  type PolicyHeaderValue,
  type QuickstartLang,
} from "@/lib/integrations";
import Switch from "@/components/router/Switch";
import CodeBlock from "./CodeBlock";

export default function QuickstartCode() {
  const id = useId();
  const [lang, setLang] = useState<QuickstartLang>("typescript");
  const [withPolicy, setWithPolicy] = useState(true);
  const [policy, setPolicy] = useState<PolicyHeaderValue>("balanced");
  const file = QUICKSTART_LANGS.find((l) => l.id === lang)!.file;

  return (
    <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Quickstart
        </h2>
        <span className="rt-panel__hint">
          OpenAI-compatible · <code className="ig-inline">POST /v1/chat/completions</code>
        </span>
      </div>

      <p className="ig-intro">
        Point any OpenAI SDK at <code className="ig-inline">{API_BASE_URL}</code> and use the model{" "}
        <code className="ig-inline">{ROUTER_MODEL}</code>. TRIAGE picks the model for each request.
      </p>

      <div className="ig-toolbar">
        <div className="rt-seg ig-seg" role="radiogroup" aria-label="Language">
          {QUICKSTART_LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={lang === l.id}
              className={`lb-pill${lang === l.id ? " is-active" : ""}`}
              onClick={() => setLang(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      <div className="ig-policy">
        <Switch
          checked={withPolicy}
          onChange={setWithPolicy}
          label="X-Triage-Policy header"
          description="Optional. Without it, requests use your account’s default policy."
        />
        {withPolicy && (
          <div className="ig-policy__select">
            <label htmlFor={`${id}-policy`} className="ig-label">
              Policy
            </label>
            <select
              id={`${id}-policy`}
              className="lb-select"
              value={policy}
              onChange={(e) => setPolicy(e.target.value as PolicyHeaderValue)}
            >
              {POLICY_HEADER_VALUES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label} ({p.value})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <CodeBlock code={quickstartSnippet(lang, withPolicy ? policy : null)} title={file} copyLabel={`${file} snippet`} />
    </section>
  );
}
