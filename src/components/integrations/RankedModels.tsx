"use client";

import { MAX_STACK, formatContext, formatModelPrice, type RankedModel, type RoutingMode } from "@/lib/smart-router";

/** Rows shown before "Show all". */
const FIRST_ROWS = 8;

interface RankedModelsProps {
  models: RankedModel[];
  /** Smart Router's own picks, tagged in both modes. */
  smartPicks: string[];
  mode: RoutingMode;
  selected: string[];
  onToggle: (id: string) => void;
  showAll: boolean;
  onShowAll: (all: boolean) => void;
  busy: boolean;
}

export default function RankedModels({ models, smartPicks, mode, selected, onToggle, showAll, onShowAll, busy }: RankedModelsProps) {
  const rows = showAll ? models : models.slice(0, FIRST_ROWS);
  const choosing = mode === "preselected";
  const full = selected.length >= MAX_STACK;

  return (
    <div className={`ig-ranked${busy ? " is-busy" : ""}`} aria-busy={busy}>
      <ol className="ig-ranked__list" aria-label="Ranked models">
        {rows.map((m) => {
          const smart = smartPicks.includes(m.id);
          const on = choosing ? selected.includes(m.id) : smart;
          const context = formatContext(m.contextLength);
          const body = (
            <>
              <span className="ig-model__rank">#{m.rank}</span>
              {choosing && (
                <input
                  type="checkbox"
                  className="ig-model__check"
                  checked={on}
                  disabled={!on && full}
                  onChange={() => onToggle(m.id)}
                />
              )}
              <span className="ig-model__main">
                <span className="ig-model__name">
                  {m.name}
                  <span className="ig-model__provider">{m.provider}</span>
                  {smart && <span className="rt-tag">Smart pick</span>}
                </span>
                <span className="ig-model__why">{m.why}</span>
                <span className="ig-model__badges">
                  <span className="ig-badge">{m.speedBadge}</span>
                  <span className={`ig-badge${m.qualityBadge === "Flagship" ? " ig-badge--top" : ""}`}>{m.qualityBadge}</span>
                  {context && <span className="ig-badge">{context}</span>}
                </span>
              </span>
              <span className="ig-model__side">
                <span className="ig-model__price">{formatModelPrice(m)}</span>
                <span className="ig-model__match">
                  <span className="lb-bar" aria-hidden="true">
                    <span className="lb-bar__fill" style={{ width: `${m.matchScore}%` }} />
                  </span>
                  {m.matchScore}% match
                </span>
              </span>
            </>
          );
          return (
            <li key={m.id} className={`ig-model${choosing ? " ig-model--pick" : ""}${on ? " is-on" : ""}${choosing && !on && full ? " is-full" : ""}`}>
              {choosing ? <label className="ig-model__row">{body}</label> : <div className="ig-model__row">{body}</div>}
              {/* Outside the label, so opening it never picks the model */}
              <details className="ig-why">
                <summary className="ig-why__summary">
                  Why this model?<span className="sr-only"> {m.name}</span>
                </summary>
                <ul className="ig-why__list">
                  {m.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ol>
      {models.length > FIRST_ROWS && (
        <button type="button" className="lb-btn-ghost ig-ranked__more" aria-expanded={showAll} onClick={() => onShowAll(!showAll)}>
          {showAll ? "Show fewer" : `Show all ${models.length} matches`}
        </button>
      )}
    </div>
  );
}
