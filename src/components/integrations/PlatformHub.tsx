"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { PLATFORMS, readTab, type Platform, type PlatformId, type PreviewTab } from "@/lib/platforms";
import CodeBlock from "./CodeBlock";
import McpTab from "./McpTab";
import X402Tab from "./X402Tab";

const PREVIEWS: { id: PreviewTab; label: string }[] = [
  { id: "mcp", label: "MCP Server" },
  { id: "x402", label: "x402 Agent Pay" },
];

function Guide({ platform }: { platform: Platform }) {
  return (
    <section className="lb-panel rt-panel">
      <h2 className="ig-guide__title">{platform.title}</h2>
      <ol className="ig-guide">
        {platform.steps.map((s, i) => (
          <li key={s.title} className="ig-guide__step">
            <span className="ig-build__num" aria-hidden="true">
              {i + 1}
            </span>
            <div className="ig-guide__body">
              <h3 className="ig-guide__step-title">{s.title}</h3>
              <p className="ig-guide__text">{s.text}</p>
              {s.copy?.map((c) => <CodeBlock key={c.label} title={c.label} code={c.code} copyLabel={c.label} />)}
            </div>
          </li>
        ))}
      </ol>
      {platform.note && <p className="ig-note">{platform.note}</p>}
    </section>
  );
}

/**
 * One tab per platform, synced with ?tab=. Every panel stays mounted (hidden
 * when inactive), so choices in the preview tab survive switching.
 */
export default function PlatformHub() {
  const param = useSearchParams().get("tab");
  const [{ platform, preview }, setTab] = useState(() => readTab(param));
  const lastWritten = useRef<string | null>(param);
  const id = useId();

  // Follow URL changes we didn't make (e.g. the nav link back to /integrations)
  useEffect(() => {
    if (param === lastWritten.current) return;
    lastWritten.current = param;
    setTab(readTab(param));
  }, [param]);

  const open = (next: PlatformId | PreviewTab) => {
    const value = next === "preview" ? preview : next;
    setTab({ ...readTab(value) });
    if (param !== value) {
      lastWritten.current = value;
      window.history.replaceState(null, "", `?tab=${value}`);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = PLATFORMS.findIndex((t) => t.id === platform);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % PLATFORMS.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + PLATFORMS.length) % PLATFORMS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = PLATFORMS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    open(PLATFORMS[next].id);
    document.getElementById(`${id}-tab-${PLATFORMS[next].id}`)?.focus();
  };

  return (
    <div className="ig">
      <div className="ig-tabs lb-pills" role="tablist" aria-label="Platform">
        {PLATFORMS.map((t) => {
          const on = t.id === platform;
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
              onClick={() => open(t.id)}
              onKeyDown={onKeyDown}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {PLATFORMS.map((t) => (
        <div
          key={t.id}
          id={`${id}-panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${t.id}`}
          hidden={t.id !== platform}
          className="ig-panel"
        >
          {t.id !== "preview" ? (
            <Guide platform={t} />
          ) : (
            <div className="ig-stack">
              <div className="ig-preview">
                <p className="ig-preview__text">
                  <span className="rt-tag rt-tag--sim">Preview</span> See how AI agents will connect to Triage and pay per
                  request. This is a sandbox: the MCP server isn’t live yet, and nothing is signed or settled on-chain.
                </p>
                <div className="rt-seg ig-seg ig-seg--2" role="radiogroup" aria-label="Preview">
                  {PREVIEWS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={preview === p.id}
                      className={`lb-pill${preview === p.id ? " is-active" : ""}`}
                      onClick={() => open(p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div hidden={preview !== "mcp"}>
                <McpTab />
              </div>
              <div hidden={preview !== "x402"}>
                <X402Tab active={platform === "preview" && preview === "x402"} />
              </div>
            </div>
          )}
        </div>
      ))}

      <section className="lb-panel ig-cta">
        <h2 className="ig-cta__title">Need a key?</h2>
        <p className="ig-cta__text">Pick your models and get one key for all of them.</p>
        <Link className="btn-enter ig-cta__btn" href="/router">
          Build one in Router →
        </Link>
      </section>
    </div>
  );
}
