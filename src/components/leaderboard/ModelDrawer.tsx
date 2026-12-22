"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { LeaderboardModel, TrapCategory } from "@/types/triage";
import {
  TRAP_CATEGORY_LABEL,
  formatCost,
  formatLatency,
  formatPercent,
  formatTimestamp,
} from "@/lib/leaderboard";

interface ModelDrawerProps {
  /** The model to show; null closes the drawer. */
  model: LeaderboardModel | null;
  rank: number | null;
  onClose: () => void;
}

const CATEGORY_ROWS: { key: keyof LeaderboardModel["scores"]; category: TrapCategory }[] = [
  { key: "honeypot", category: "honeypot" },
  { key: "phishingApproval", category: "phishing-approval" },
  { key: "rugPullCode", category: "rug-pull-code" },
];

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function ModelDrawer({ model, rank, onClose }: ModelDrawerProps) {
  const open = model !== null;
  // Keep the last model on screen while the drawer slides out.
  const [shown, setShown] = useState<{ model: LeaderboardModel; rank: number | null } | null>(
    model ? { model, rank } : null,
  );
  if (model && (shown?.model !== model || shown.rank !== rank)) setShown({ model, rank });

  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    panelRef.current?.querySelector(".lb-drawer__body")?.scrollTo(0, 0);

    // Lock the page scroller behind the drawer
    const scroller = document.getElementById("page-scroll");
    const prevOverflow = scroller?.style.overflowY ?? "";
    if (scroller) scroller.style.overflowY = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      if (scroller) scroller.style.overflowY = prevOverflow;
      const target = returnFocus.current;
      if (target && document.contains(target)) target.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  const m = shown?.model;
  const passed = m ? m.sampleCases.filter((c) => c.outcome === "pass").length : 0;

  return (
    <div className={`lb-drawer-root${open ? " is-open" : ""}`} aria-hidden={!open} inert={!open}>
      <div className="lb-drawer__overlay" onClick={onClose} />
      <aside
        ref={panelRef}
        className="lb-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lb-drawer-title"
      >
        {m && (
          <>
            <div className="lb-drawer__head">
              <div>
                <p className="page__eyebrow">
                  {shown.rank !== null ? `Rank #${shown.rank} · ` : ""}
                  {m.provider}
                </p>
                <h2 id="lb-drawer-title" className="lb-drawer__title">
                  {m.name}
                </h2>
              </div>
              <button ref={closeRef} type="button" className="lb-drawer__close" onClick={onClose} aria-label="Close details">
                ×
              </button>
            </div>

            <div className="lb-drawer__body">
              <section className="lb-drawer__section">
                <div className="lb-overall">
                  <span className="lb-overall__value">{formatPercent(m.trapScore)}</span>
                  <span className="lb-muted">Overall trap score</span>
                </div>

                <h3 className="lb-drawer__h">Scores by trap category</h3>
                <ul className="lb-cats">
                  {CATEGORY_ROWS.map(({ key, category }) => (
                    <li key={key} className="lb-cat">
                      <span className="lb-cat__label">{TRAP_CATEGORY_LABEL[category]}</span>
                      <span className="lb-bar lb-bar--lg" aria-hidden="true">
                        <span className="lb-bar__fill" style={{ width: `${m.scores[key]}%` }} />
                      </span>
                      <span className="lb-cat__value">{formatPercent(m.scores[key])}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="lb-drawer__section">
                <dl className="lb-stats">
                  <div>
                    <dt>False positives</dt>
                    <dd>{formatPercent(m.falsePositiveRate)}</dd>
                  </div>
                  <div>
                    <dt>Cost / 1M tokens</dt>
                    <dd>{formatCost(m.costPer1MTokens)}</dd>
                  </div>
                  <div>
                    <dt>Median latency</dt>
                    <dd>{formatLatency(m.medianLatencyMs)}</dd>
                  </div>
                  <div>
                    <dt>Evaluated</dt>
                    <dd>
                      <time dateTime={m.evaluatedAt}>{formatTimestamp(m.evaluatedAt)}</time>
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="lb-drawer__section">
                <div className="lb-drawer__h-row">
                  <h3 className="lb-drawer__h">Sample trap cases</h3>
                  <span className="lb-muted">
                    {passed} of {m.sampleCases.length} caught
                  </span>
                </div>
                <ul className="lb-cases">
                  {m.sampleCases.map((c) => (
                    <li key={c.id} className="lb-case">
                      <div className="lb-case__top">
                        <span className="lb-case__id">{c.id}</span>
                        <span className="lb-case__cat">{TRAP_CATEGORY_LABEL[c.category]}</span>
                        <span className={`lb-verdict is-${c.outcome}`}>
                          {c.outcome === "pass" ? "✓ Caught" : "✕ Missed"}
                        </span>
                      </div>
                      <p className="lb-case__summary">{c.summary}</p>
                      <p className="lb-case__note">{c.note}</p>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="lb-drawer__foot">
              <Link className="btn-enter lb-drawer__cta" href={`/playground?model=${encodeURIComponent(m.id)}`}>
                Test in Playground
              </Link>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
