"use client";

import { useId } from "react";
import { CATEGORY_FILTERS, type CategoryFilter } from "@/lib/leaderboard";

interface FilterBarProps {
  category: CategoryFilter;
  query: string;
  shown: number;
  total: number;
  onCategory: (c: CategoryFilter) => void;
  onQuery: (q: string) => void;
}

export default function FilterBar({ category, query, shown, total, onCategory, onQuery }: FilterBarProps) {
  const searchId = useId();

  return (
    <div className="lb-filters">
      <div className="lb-pills" role="group" aria-label="Trap category">
        {CATEGORY_FILTERS.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`lb-pill${category === c.id ? " is-active" : ""}`}
            aria-pressed={category === c.id}
            onClick={() => onCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="lb-search">
        <label htmlFor={searchId} className="sr-only">
          Search models
        </label>
        <svg className="lb-search__icon" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" />
          <path d="M13 13l4 4" />
        </svg>
        <input
          id={searchId}
          type="search"
          className="lb-search__input"
          placeholder="Search models or providers"
          value={query}
          maxLength={100}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              onQuery("");
            }
          }}
        />
        {query && (
          <button type="button" className="lb-search__clear" onClick={() => onQuery("")} aria-label="Clear search">
            ×
          </button>
        )}
      </div>

      <p className="lb-count" aria-live="polite">
        Showing <strong>{shown}</strong> of {total} models
      </p>
    </div>
  );
}
