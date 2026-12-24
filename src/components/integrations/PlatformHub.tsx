"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { PLATFORMS, readTab, type Platform, type PlatformId } from "@/lib/platforms";
import CodeBlock from "./CodeBlock";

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

/** One tab per platform, synced with ?tab=. */
export default function PlatformHub() {
  const param = useSearchParams().get("tab");
  const [platform, setTab] = useState(() => readTab(param));
  const lastWritten = useRef<string | null>(param);
  const id = useId();

  // Follow URL changes we didn't make (e.g. the nav link back to /integrations)
  useEffect(() => {
    if (param === lastWritten.current) return;
    lastWritten.current = param;
    setTab(readTab(param));
  }, [param]);

  const open = (next: PlatformId) => {
    setTab(next);
    if (param !== next) {
      lastWritten.current = next;
      window.history.replaceState(null, "", `?tab=${next}`);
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
          <Guide platform={t} />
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
