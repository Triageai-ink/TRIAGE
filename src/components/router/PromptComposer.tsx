"use client";

import { useId } from "react";
import { getTier } from "@/lib/mock-data";
import { STARTER_PROMPTS, type StarterPrompt } from "@/lib/router-mock";

export const PROMPT_MAX = 2000;

interface PromptComposerProps {
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  onStarter: (s: StarterPrompt) => void;
  canRun: boolean;
  busy: boolean;
  limitReached: boolean;
}

export default function PromptComposer({
  value,
  onChange,
  onRun,
  onStarter,
  canRun,
  busy,
  limitReached,
}: PromptComposerProps) {
  const id = useId();
  const active = STARTER_PROMPTS.find((s) => s.prompt === value)?.id;

  return (
    <section className="lb-panel rt-panel rt-area-composer" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Prompt
        </h2>
        <span className="rt-panel__hint">Starter prompts run straight away</span>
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
          if (canRun) onRun();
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
              if (canRun) onRun();
            }
          }}
        />
        <div className="rt-composer__foot">
          <span className="rt-composer__meta">
            {value.length.toLocaleString("en-US")} / {PROMPT_MAX.toLocaleString("en-US")}
            <span className="rt-composer__kbd" aria-hidden="true">
              {" "}
              · Ctrl/⌘ + Enter to run
            </span>
          </span>
          <button type="submit" className="btn-enter rt-run" disabled={!canRun}>
            {busy ? "ROUTING…" : "RUN"}
          </button>
        </div>
      </form>
    </section>
  );
}
