"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LeaderboardModel } from "@/types/triage";
import {
  DEFAULT_DIR,
  DEFAULT_STATE,
  paramsFromState,
  rankModels,
  sortRows,
  stateFromParams,
  type CategoryFilter,
  type LeaderboardState,
  type SortDir,
  type SortKey,
} from "@/lib/leaderboard";
import FilterBar from "./FilterBar";
import BenchmarkTable from "./BenchmarkTable";
import ModelDrawer from "./ModelDrawer";

const URL_WRITE_DELAY_MS = 150;

/**
 * Interactive leaderboard. Filters, search, sort and the open model are kept
 * in the query string (?category=&q=&sort=&dir=&model=) so any view can be
 * shared by copying the URL.
 */
export default function Leaderboard({ models }: { models: LeaderboardModel[] }) {
  const searchParams = useSearchParams();

  // Reads the URL, dropping a ?model= id that doesn't match any model.
  const readParams = useCallback(
    (params: { get(name: string): string | null }): LeaderboardState => {
      const parsed = stateFromParams(params);
      return parsed.modelId && !models.some((m) => m.id === parsed.modelId)
        ? { ...parsed, modelId: null }
        : parsed;
    },
    [models],
  );
  const [state, setState] = useState<LeaderboardState>(() => readParams(searchParams));

  // The query string we last wrote. A change to searchParams that doesn't
  // match it came from outside (e.g. the nav link), so the view follows it.
  const lastWritten = useRef<string>(paramsFromState(state).toString());

  useEffect(() => {
    const incoming = searchParams.toString();
    if (incoming === lastWritten.current) return;
    lastWritten.current = incoming;
    setState(readParams(searchParams));
  }, [searchParams, readParams]);

  useEffect(() => {
    const qs = paramsFromState(state).toString();
    const t = setTimeout(() => {
      lastWritten.current = qs;
      if (window.location.search.replace(/^\?/, "") !== qs) {
        window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
      }
    }, URL_WRITE_DELAY_MS);
    return () => clearTimeout(t);
  }, [state]);

  const ranked = useMemo(
    () => rankModels(models, state.category, state.query),
    [models, state.category, state.query],
  );
  const rows = useMemo(() => sortRows(ranked, state.sort, state.dir), [ranked, state.sort, state.dir]);

  // Rank shown in the drawer ignores the search, so look it up unfiltered.
  const allRanked = useMemo(() => rankModels(models, state.category, ""), [models, state.category]);
  const selected = state.modelId ? (models.find((m) => m.id === state.modelId) ?? null) : null;
  const selectedRank = selected ? (allRanked.find((r) => r.model.id === selected.id)?.rank ?? null) : null;

  const setCategory = useCallback((category: CategoryFilter) => setState((s) => ({ ...s, category })), []);
  const setQuery = useCallback((query: string) => setState((s) => ({ ...s, query })), []);
  const toggleSort = useCallback(
    (key: SortKey) =>
      setState((s) =>
        s.sort === key
          ? { ...s, dir: s.dir === "asc" ? "desc" : "asc" }
          : { ...s, sort: key, dir: DEFAULT_DIR[key] },
      ),
    [],
  );
  const setSort = useCallback((sort: SortKey, dir: SortDir) => setState((s) => ({ ...s, sort, dir })), []);
  const resetFilters = useCallback(
    () => setState((s) => ({ ...s, category: DEFAULT_STATE.category, query: DEFAULT_STATE.query })),
    [],
  );
  const openModel = useCallback((modelId: string) => setState((s) => ({ ...s, modelId })), []);
  const closeModel = useCallback(() => setState((s) => ({ ...s, modelId: null })), []);

  return (
    <>
      <FilterBar
        category={state.category}
        query={state.query}
        shown={rows.length}
        total={models.length}
        onCategory={setCategory}
        onQuery={setQuery}
      />
      <BenchmarkTable
        rows={rows}
        category={state.category}
        sort={state.sort}
        dir={state.dir}
        selectedId={selected?.id ?? null}
        onSort={toggleSort}
        onSortChange={setSort}
        onSelect={openModel}
        onReset={resetFilters}
      />
      <ModelDrawer model={selected} rank={selectedRank} onClose={closeModel} />
    </>
  );
}
