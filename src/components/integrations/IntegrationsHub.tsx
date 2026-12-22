"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import ApiTab from "./ApiTab";
import McpTab from "./McpTab";
import X402Tab from "./X402Tab";

export type HubTab = "api" | "mcp" | "x402";

const TABS: { id: HubTab; label: string }[] = [
  { id: "api", label: "Unified API" },
  { id: "mcp", label: "MCP Server" },
  { id: "x402", label: "x402 Agent Pay" },
];

const isTab = (v: string | null): v is HubTab => TABS.some((t) => t.id === v);

/**
 * Tabs synced with ?tab=api|mcp|x402. Every panel stays mounted (hidden when
 * inactive), so keys you create and your MCP choices survive switching tabs.
 */
export default function IntegrationsHub() {
  const searchParams = useSearchParams();
  const param = searchParams.get("tab");
  const [tab, setTab] = useState<HubTab>(isTab(param) ? param : "api");
  const lastWritten = useRef<string | null>(param);
  const id = useId();

  // Follow URL changes we didn't make (e.g. the nav link back to /integrations)
  useEffect(() => {
    if (param === lastWritten.current) return;
    lastWritten.current = param;
    setTab(isTab(param) ? param : "api");
  }, [param]);

  const select = (next: HubTab) => {
    setTab(next);
    if (param !== next) {
      lastWritten.current = next;
      window.history.replaceState(null, "", `?tab=${next}`);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    select(TABS[next].id);
    document.getElementById(`${id}-tab-${TABS[next].id}`)?.focus();
  };

  return (
    <div className="ig">
      <div className="ig-tabs lb-pills" role="tablist" aria-label="Integration type">
        {TABS.map((t) => {
          const on = t.id === tab;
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
              onClick={() => select(t.id)}
              onKeyDown={onKeyDown}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {TABS.map((t) => (
        <div
          key={t.id}
          id={`${id}-panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${t.id}`}
          hidden={t.id !== tab}
          className="ig-panel"
        >
          {t.id === "api" && <ApiTab />}
          {t.id === "mcp" && <McpTab />}
          {t.id === "x402" && <X402Tab active={tab === "x402"} />}
        </div>
      ))}

      <p className="rt-footnote">
        Sandbox: API keys come from <code>/api/v1/keys</code> and are test keys kept in server memory (only
        a hash of each secret is stored). x402 quotes come from <code>/api/v1/x402/test-quote</code>; the
        traces are simulated, with nothing signed or settled on-chain.
      </p>
    </div>
  );
}
