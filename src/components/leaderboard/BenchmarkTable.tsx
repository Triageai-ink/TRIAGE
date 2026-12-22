"use client";

import {
  CATEGORY_FILTERS,
  DEFAULT_DIR,
  SORT_COLUMNS,
  formatCost,
  formatLatency,
  formatPercent,
  type CategoryFilter,
  type RankedRow,
  type SortDir,
  type SortKey,
} from "@/lib/leaderboard";

interface BenchmarkTableProps {
  rows: RankedRow[];
  category: CategoryFilter;
  sort: SortKey;
  dir: SortDir;
  selectedId: string | null;
  onSort: (key: SortKey) => void;
  onSortChange: (key: SortKey, dir: SortDir) => void;
  onSelect: (id: string) => void;
  onReset: () => void;
}

const NUMERIC: SortKey[] = ["rank", "trapScore", "falsePositiveRate", "cost", "latency"];

export default function BenchmarkTable({
  rows,
  category,
  sort,
  dir,
  selectedId,
  onSort,
  onSortChange,
  onSelect,
  onReset,
}: BenchmarkTableProps) {
  const categoryLabel = CATEGORY_FILTERS.find((c) => c.id === category)?.label ?? "All Traps";

  return (
    <div className="lb-panel">
      {/* Phones: the column headers are hidden, so sorting moves here */}
      <div className="lb-mobile-sort">
        <label className="lb-mobile-sort__label" htmlFor="lb-sort-select">
          Sort by
        </label>
        <select
          id="lb-sort-select"
          className="lb-select"
          value={sort}
          onChange={(e) => {
            const key = e.target.value as SortKey;
            onSortChange(key, DEFAULT_DIR[key]);
          }}
        >
          {SORT_COLUMNS.map((c) => (
            <option key={c.key} value={c.key}>
              {c.key === "model" ? "Model name" : c.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="lb-dir-toggle"
          onClick={() => onSortChange(sort, dir === "asc" ? "desc" : "asc")}
          aria-label={`Sort ${dir === "asc" ? "descending" : "ascending"}`}
        >
          {dir === "asc" ? "↑ Asc" : "↓ Desc"}
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="lb-empty">
          <p className="lb-empty__title">No models match your search</p>
          <p className="lb-muted">Try a different name or provider, or clear the filters.</p>
          <button type="button" className="lb-btn-ghost" onClick={onReset}>
            Reset Filters
          </button>
        </div>
      ) : (
        <table className="lb-table">
          <caption className="sr-only">
            Crypto trap benchmark results, {categoryLabel}. Select a row for details.
          </caption>
          <thead>
            <tr>
              {SORT_COLUMNS.map((c) => {
                const active = sort === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={`lb-th lb-col--${c.key}${NUMERIC.includes(c.key) ? " is-num" : ""}`}
                    aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
                  >
                    <button type="button" className={`lb-sort${active ? " is-active" : ""}`} onClick={() => onSort(c.key)}>
                      <span>
                        {c.label}
                        {c.key === "trapScore" && category !== "all" && (
                          <span className="lb-th__sub">{categoryLabel}</span>
                        )}
                      </span>
                      <span className="lb-sort__icon" aria-hidden="true">
                        {active ? (dir === "asc" ? "▲" : "▼") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ model, rank, score }) => (
              <tr
                key={model.id}
                className={`lb-row${selectedId === model.id ? " is-selected" : ""}`}
                onClick={() => onSelect(model.id)}
              >
                <td className="lb-col--rank is-num" data-label="Rank">
                  <span className={`lb-rank${rank <= 3 ? " is-top" : ""}`}>{rank}</span>
                </td>
                <td className="lb-col--model" data-label="Model">
                  <button
                    type="button"
                    className="lb-model"
                    aria-haspopup="dialog"
                    aria-label={`${model.name} by ${model.provider}, rank ${rank}. View details`}
                  >
                    <span className="lb-model__name">{model.name}</span>
                    <span className="lb-model__provider">{model.provider}</span>
                  </button>
                </td>
                <td className="lb-col--trapScore is-num" data-label="Trap Score">
                  <span className="lb-score">
                    <span className="lb-score__value">{formatPercent(score)}</span>
                    <span className="lb-bar" aria-hidden="true">
                      <span className="lb-bar__fill" style={{ width: `${score}%` }} />
                    </span>
                  </span>
                </td>
                <td className="lb-col--falsePositiveRate is-num" data-label="False Pos.">
                  {formatPercent(model.falsePositiveRate)}
                </td>
                <td className="lb-col--cost is-num" data-label="Cost / 1M">
                  {formatCost(model.costPer1MTokens)}
                </td>
                <td className="lb-col--latency is-num" data-label="Latency">
                  {formatLatency(model.medianLatencyMs)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
