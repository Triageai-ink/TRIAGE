/** The values to copy for Cursor, Cline and Continue, and that a new key stays in memory. */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import CodingTools from "@/components/integrations/CodingTools";
import WalletProvider from "@/components/wallet/WalletProvider";
import { KEY_PLACEHOLDER, codingTools, continueConfig, continueModel, maskKey } from "@/lib/coding-tools";
import type { ApiKeyRecord } from "@/lib/integrations";
import { forgetKey, onKeyChange, readKey, rememberKey, syncKey, visibleTo } from "@/lib/session-key";

const SECRET = `trg_sk_${"a1b2c3d4".repeat(4)}`;
const URL_ = "https://www.triageai.ink/api/v1";
const record = (over: Partial<ApiKeyRecord> = {}) => ({ id: "k1", name: "My key", selectedModels: ["a/one:free"], revoked: false, ...over }) as ApiKeyRecord;

/** Label → value for one tool. */
function values(id: string, key = SECRET, model = "auto") {
  const tool = codingTools(key, model).find((t) => t.id === id)!;
  return Object.fromEntries(tool.steps.flatMap((s) => s.copy ?? []).map((c) => [c.label, c.code]));
}

describe("values to copy", () => {
  it("are exact for Cursor and Cline", () => {
    expect(values("cursor")).toEqual({ "API key": SECRET, "Base URL": URL_, "Model ID": "triage/auto" });
    expect(values("cline")).toEqual({ "Base URL": URL_, "API key": SECRET, "Model ID": "auto" });
  });

  it("use a model from the stack in every tool", () => {
    expect(values("cursor", SECRET, "a/one:free")["Model ID"]).toBe("a/one:free");
    expect(values("cline", SECRET, "a/one:free")["Model ID"]).toBe("a/one:free");
    expect(values("continue", SECRET, "a/one:free")["config.yaml"]).toContain('model: "a/one:free"');
  });

  it("are a whole config.yaml for Continue, and its model block alone", () => {
    expect(continueConfig(SECRET, "auto")).toBe(`name: Triage
version: 1.0.0
schema: v1
models:
  - name: Triage
    provider: openai
    model: "auto"
    apiBase: ${URL_}
    apiKey: "${SECRET}"
    roles:
      - chat
      - edit
      - apply
`);
    expect(values("continue")).toEqual({ "config.yaml": continueConfig(SECRET, "auto"), "Model block only": continueModel(SECRET, "auto") });
    expect(continueConfig(SECRET, "auto").endsWith(`models:\n${continueModel(SECRET, "auto")}`)).toBe(true);
  });

  it("name the settings each tool uses", () => {
    const words = (id: string) => JSON.stringify(codingTools(SECRET, "auto").find((t) => t.id === id)!.steps);
    for (const t of ["Cursor Settings → Models", "OpenAI API Key", "Override OpenAI Base URL"]) expect(words("cursor")).toContain(t);
    for (const t of ["API Provider", "OpenAI Compatible", "Base URL", "API Key", "Model ID"]) expect(words("cline")).toContain(t);
  });

  it("hide all but the start of a masked key", () => {
    expect(maskKey(SECRET)).toBe("trg_sk_a1b2••••••••••••");
    expect(JSON.stringify(codingTools(maskKey(SECRET), "auto"))).not.toContain(SECRET.slice(0, 12));
  });
});

describe("the section, as first served", () => {
  it("has a placeholder, a link to make a key, and links to the docs", () => {
    const out = renderToStaticMarkup(createElement(WalletProvider, null, createElement(CodingTools)));
    expect(out).toContain("Use Triage in your coding tool");
    expect(out).toContain(KEY_PLACEHOLDER);
    expect(out).toMatch(/href="\/router"[^>]*>Create a free key/);
    expect(out).toContain("Free models work at $0 with a free key.");
    expect(out).toContain('href="/docs#api"');
    expect(out).toContain('href="/docs#strict-mode"');
    expect(out).toContain("X-Triage-Fallback: false");
  });

  it("never holds a key, even if server memory had one", () => {
    rememberKey({ key: record(), secret: SECRET, owner: null });
    const out = renderToStaticMarkup(createElement(WalletProvider, null, createElement(CodingTools)));
    forgetKey();
    expect(out).not.toContain("trg_sk_");
    expect(out).not.toContain("You just made");
  });
});

describe("a key made in this tab", () => {
  afterEach(() => {
    forgetKey();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is never stored, sent, logged or put in the address", () => {
    const touched = vi.fn();
    const trap = new Proxy({}, { get: (_, p) => touched(p), set: (_, p) => !touched(p) });
    for (const name of ["localStorage", "sessionStorage", "indexedDB", "document", "history", "location", "navigator", "window"]) vi.stubGlobal(name, trap);
    vi.stubGlobal("fetch", touched);
    for (const m of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, m).mockImplementation(touched);

    rememberKey({ key: record(), secret: SECRET, owner: null });
    codingTools(readKey()!.secret, "auto");
    syncKey(record({ name: "Renamed" }));
    forgetKey();
    expect(touched).not.toHaveBeenCalled();
  });

  it("is handled by code that never mentions storage, requests or logs", () => {
    for (const f of ["src/lib/session-key.ts", "src/lib/coding-tools.ts", "src/components/integrations/CodingTools.tsx", "src/components/integrations/KeyManager.tsx"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|console\.|fetch\(|sendBeacon|replaceState|pushState/);
    }
  });

  it("follows changes to its stack, and is forgotten when dismissed or revoked", () => {
    const changed = vi.fn();
    const stop = onKeyChange(changed);
    rememberKey({ key: record(), secret: SECRET, owner: null });
    syncKey(record({ id: "other", revoked: true }));
    expect(readKey()?.secret).toBe(SECRET);
    syncKey(record({ selectedModels: ["b/two"] }));
    expect(readKey()?.key.selectedModels).toEqual(["b/two"]);
    syncKey(record({ revoked: true }));
    expect(readKey()).toBeNull();
    expect(changed).toHaveBeenCalledTimes(3);
    stop();
  });

  it("is only offered to the wallet that made it", () => {
    const made = { key: record(), secret: SECRET, owner: "0xa" };
    expect(visibleTo(made, "0xa")).toBe(made);
    expect(visibleTo(made, "0xb")).toBeNull();
    expect(visibleTo(made, null)).toBeNull();
    expect(visibleTo({ ...made, owner: null }, "0xb")).not.toBeNull();
  });
});
