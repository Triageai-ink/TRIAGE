"use client";

import { useId } from "react";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { getTier } from "@/lib/mock-data";
import type { ByokProvider } from "@/types/triage";
import { STARTER_PROMPTS, type StarterPrompt } from "@/lib/router-mock";

export const PROMPT_MAX = 2000;

const BYOK_PROVIDERS: { id: ByokProvider; label: string }[] = [
  { id: "openrouter", label: "OpenRouter" },
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "google", label: "Google" },
  { id: "xai", label: "xAI" },
];

interface PromptComposerProps {
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  /** Set while no wallet is signed in: the run button then says this and calls onUnlock. */
  unlockLabel: string | null;
  onUnlock: () => void;
  onStarter: (s: StarterPrompt) => void;
  canRun: boolean;
  busy: boolean;
  limitReached: boolean;
  /** False simulates the run (the default); true sends the prompt to a real model. */
  live: boolean;
  onLive: (v: boolean) => void;
  byokKey: string;
  onByokKey: (v: string) => void;
  byokProvider: ByokProvider;
  onByokProvider: (v: ByokProvider) => void;
}

export default function PromptComposer({
  value,
  onChange,
  onRun,
  unlockLabel,
  onUnlock,
  onStarter,
  canRun,
  busy,
  limitReached,
  live,
  onLive,
  byokKey,
  onByokKey,
  byokProvider,
  onByokProvider,
}: PromptComposerProps) {
  const id = useId();
  const submit = () => {
    if (unlockLabel) onUnlock();
    else if (canRun) onRun();
  };
  const active = STARTER_PROMPTS.find((s) => s.prompt === value)?.id;

  return (
    <section className="lb-panel rt-panel rt-area-composer" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Prompt
        </h2>
        <div className="rt-mode" role="group" aria-label="Run mode">
          <button type="button" aria-pressed={!live} disabled={busy} onClick={() => onLive(false)}>
            Simulate Routing
          </button>
          <button type="button" aria-pressed={live} disabled={busy} onClick={() => onLive(true)}>
            Run Live Prompt
          </button>
        </div>
        <span className="rt-panel__hint">{unlockLabel ? "Pick a starter prompt to preview it" : "Starter prompts run straight away"}</span>
      </div>

      <div className="rt-chips" role="group" aria-label="Starter prompts">
        {STARTER_PROMPTS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`lb-pill rt-chip${active === s.id ? " is-active" : ""}`}
            onClick={() => onStarter(s)}
            disabled={busy || limitReached}
          >
            <span className={`rt-tier rt-tier--${s.tier}`}>{getTier(s.tier).label}</span>
            <span className="rt-chip__title">{s.title}</span>
          </button>
        ))}
      </div>

      <form
        className="rt-composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`${id}-prompt`} className="sr-only">
          Prompt
        </label>
        <textarea
          id={`${id}-prompt`}
          className="rt-textarea"
          placeholder="Ask about a token, paste calldata or a contract snippet…"
          value={value}
          maxLength={PROMPT_MAX}
          rows={5}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {live && (
          <div className="rt-byok">
            <div className="rt-byok__row">
              <select
                className="lb-select"
                aria-label="Provider of your API key"
                value={byokProvider}
                onChange={(e) => onByokProvider(e.target.value as ByokProvider)}
              >
                {BYOK_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <input
                type="password"
                className="lb-select rt-byok__key"
                aria-label="Your API key (optional)"
                aria-describedby={`${id}-byok`}
                placeholder="Your API key (optional)"
                value={byokKey}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => onByokKey(e.target.value)}
              />
            </div>
            <p id={`${id}-byok`} className="rt-byok__note">
              Your prompt goes to a real AI model. Your key is used for this request only and is never stored
              or logged.{" "}
              {PHASE2_TOKEN_ENABLED
                ? "The discount and failover switches only affect simulated runs."
                : "The failover switch only affects simulated runs."}
            </p>
          </div>
        )}
        <div className="rt-composer__foot">
          <span className="rt-composer__meta">
            {value.length.toLocaleString("en-US")} / {PROMPT_MAX.toLocaleString("en-US")}
            <span className="rt-composer__kbd" aria-hidden="true">
              {" "}
              · Ctrl/⌘ + Enter to run
            </span>
          </span>
          <button type="submit" className="btn-enter rt-run" disabled={!unlockLabel && !canRun}>
            {unlockLabel ? unlockLabel.toUpperCase() : busy ? "ROUTING…" : "RUN"}
          </button>
        </div>
      </form>
    </section>
  );
}
