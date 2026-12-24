/** The one-click free key: which models it asks for. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFreeKey } from "@/lib/api-client";
import { PREFERRED_FREE } from "@/lib/smart-router";

/** Answers /router/recommend with each list in turn, then /keys with `made`. Returns the bodies sent to /keys. */
function server(lists: string[][], made: { status: number; body: unknown }, source = "triage-router") {
  const keys: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/v1/router/recommend") return Response.json({ source, preselectedModelIds: lists.shift() ?? [] });
    expect(url).toBe("/api/v1/keys");
    keys.push(JSON.parse(String(init.body)));
    return Response.json(made.body, { status: made.status });
  });
  return keys;
}
const MADE = { status: 201, body: { key: { id: "k" }, secret: "trg_sk_x" } };
afterEach(() => vi.unstubAllGlobals());

describe("createFreeKey", () => {
  it("saves the job's top :free models as a preselected stack", async () => {
    const keys = server([["a/one:free", "b/zero-price", "c/two:free"]], MADE);
    expect(await createFreeKey("coding", "")).toEqual(MADE.body);
    expect(keys).toEqual([{ job: "coding", customPrompt: null, filters: ["free"], routingMode: "preselected", selectedModels: ["a/one:free", "c/two:free"] }]);
  });

  it("offers the best free models overall when none does the job", async () => {
    const keys = server([[], ["a/one:free"]], MADE);
    await createFreeKey("video", "");
    expect(keys[0]).toMatchObject({ job: null, selectedModels: ["a/one:free"] });
  });

  it("names the usual free models while the live list is down", async () => {
    const keys = server([[]], MADE, "built-in");
    await createFreeKey("coding", "");
    expect(keys[0]).toMatchObject({ job: "coding", selectedModels: PREFERRED_FREE });
  });

  it("makes nothing, and says why, when there is no free model or it now has a price", async () => {
    const keys = server([[], []], MADE);
    await expect(createFreeKey("coding", "")).rejects.toThrow("No free models are available");
    expect(keys).toEqual([]);
    server([["a/one:free"]], { status: 402, body: { error: { code: "payment_required" }, quote: { totalUsd: 1 } } });
    await expect(createFreeKey("coding", "")).rejects.toThrow("Nothing was charged");
  });
});
