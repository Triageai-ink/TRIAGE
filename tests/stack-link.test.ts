/** Share links: what goes into them, what is read back, and which models survive the check. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, checkSharedModels } from "@/lib/api-client";
import { FILTER_IDS, JOB_IDS, MAX_STACK } from "@/lib/smart-router";
import { STACK_LINK_MAX, decodeStack, encodeStack, readStackLink, skippedNote, stackLink, type ShareableStack } from "@/lib/stack-link";

const STACK: ShareableStack = {
  job: "agents",
  filters: ["cheaper", "long_context"],
  routingMode: "preselected",
  selectedModels: ["z-ai/glm-5.3:free", "openai/gpt-5", "~google/gemini-pro-latest"],
};
const encodeText = (text: string) => Buffer.from(text, "latin1").toString("base64url");
const plain = (link: string) => Buffer.from(new URL(link).searchParams.get("stack")!, "base64url").toString();
const ids = (n: number) => Array.from({ length: n }, (_, i) => `lab/model-${i}`);

describe("encoding", () => {
  it("round-trips models in order, job, priorities and routing mode", () => {
    const { selectedModels, ...settings } = STACK;
    expect(decodeStack(encodeStack(STACK))).toEqual({ ...settings, modelIds: selectedModels, malformed: 0 });
  });

  it("round-trips every job, priority and mode", () => {
    for (const job of JOB_IDS)
      for (const routingMode of ["auto", "preselected"] as const)
        expect(decodeStack(encodeStack({ job, filters: FILTER_IDS, routingMode, selectedModels: [] }))).toEqual({ job, filters: FILTER_IDS, routingMode, modelIds: [], malformed: 0 });
  });

  it("makes a www.triageai.ink/router link that needs no escaping", () => {
    expect(stackLink(STACK)).toMatch(/^https:\/\/www\.triageai\.ink\/router\?stack=[A-Za-z0-9_-]+$/);
  });

  it("fits the longest possible stack in the size it accepts", () => {
    const longest = Array.from({ length: MAX_STACK }, (_, i) => `lab/${i}${"m".repeat(115)}`);
    const value = encodeStack({ job: "trading", filters: FILTER_IDS, routingMode: "preselected", selectedModels: longest });
    expect(value.length).toBeLessThanOrEqual(STACK_LINK_MAX);
    expect(decodeStack(value)?.modelIds).toEqual(longest);
  });
});

describe("no secrets in the link", () => {
  const SECRETS = {
    secret: "trg_sk_0123456789abcdef0123456789abcdef",
    id: "key_9f8e7d6c",
    prefix: "trg_sk_0123…cdef",
    ownerWallet: "0x52908400098527886E0F7030069857D2E4169EE7",
    name: "My private key name",
    txHash: `0x${"ab".repeat(32)}`,
    customPrompt: "legal winner thank year wave sausage worth useful legal winner thank yellow",
    email: "someone@example.com",
  };

  it("ignores everything but the four settings, even when handed a whole key", () => {
    const link = stackLink({ ...SECRETS, ...STACK } as ShareableStack);
    expect(link).toBe(stackLink(STACK));
    expect(plain(link)).toBe("1|p|agents|cheaper,long_context|z-ai/glm-5.3:free,openai/gpt-5,~google/gemini-pro-latest");
  });

  it("drops secrets put in place of a setting or model", () => {
    for (const s of Object.values(SECRETS)) {
      const link = stackLink({ job: s, filters: [s], routingMode: "preselected", selectedModels: [s, "openai/gpt-5"] } as unknown as ShareableStack);
      expect(plain(link)).toBe("1|p|custom||openai/gpt-5");
    }
  });
});

describe("decoding bad input", () => {
  it("returns null, and never throws, for anything that isn't a stack link", () => {
    const bad = ["", " ", "%", "%E0%A4%A", "a", "abcde", "💜", "<script>", "../..", "null", "{}", encodeText(""), encodeText("||||"), encodeText('{"job":"coding"}'),
      encodeText("2|p|coding||openai/gpt-5"), encodeText("1|x|coding||openai/gpt-5"), encodeText("1|p|hacking||openai/gpt-5"), encodeText("1|p|__proto__||"),
      encodeText("1|p|coding|"), encodeText("1|p|coding|||"), encodeText("\u0000\u00ff\u0001")];
    for (const value of bad) expect(decodeStack(value), JSON.stringify(value)).toBeNull();
  });

  it("refuses oversized values", () => {
    expect(decodeStack(encodeText(`1|p|coding||${ids(1000).join(",")}`))).toBeNull();
    expect(decodeStack("A".repeat(5_000_000))).toBeNull();
  });

  it("drops unknown priorities and duplicates, and counts entries that aren't model ids", () => {
    const value = encodeText("1|p|coding|free,bogus,free|a/one,<img src=x>,trg_sk_abc,a/one,b/two");
    expect(decodeStack(value)).toEqual({ job: "coding", filters: ["free"], routingMode: "preselected", modelIds: ["a/one", "b/two"], malformed: 2 });
  });

  it("tells no link from a broken one", () => {
    expect(readStackLink("")).toBeUndefined();
    expect(readStackLink("?tab=python")).toBeUndefined();
    expect(readStackLink("?stack=")).toBeNull();
    expect(readStackLink("?stack=%E0%A4%A")).toBeNull();
    expect(readStackLink(new URL(stackLink(STACK)).search)?.job).toBe("agents");
  });
});

describe("checkSharedModels", () => {
  afterEach(() => vi.unstubAllGlobals());
  const listed = (id: string, blendedPer1M: number | null = 1, job_tags = ["coding"]) => ({ id, name: `Name of ${id}`, pricing: { blendedPer1M }, job_tags });
  /** Answers the model list, and records every request made. */
  function server(models: unknown[], source = "triage-router") {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? "GET"} ${url}`);
      if (url === "/api/v1/models") return Response.json({ source, models });
      if (url === "/api/v1/router/recommend") return Response.json({ rankedModels: [{ id: "a/per-request", name: "R", pricePerMillion: null, pricePerRequest: 0.04 }] });
      throw new Error(`unexpected request to ${url}`);
    });
    return calls;
  }

  it("keeps the order, skips unknown and retired models, and only reads the list", async () => {
    const calls = server([listed("a/one"), listed("b/two", 0), listed("c/retiring", 1, [])]);
    const out = await checkSharedModels(["b/two", "x/unknown", "c/retiring", "a/one"]);
    expect(out).toEqual({
      models: [
        { id: "b/two", name: "Name of b/two", pricePerMillion: 0, pricePerRequest: null },
        { id: "a/one", name: "Name of a/one", pricePerMillion: 1, pricePerRequest: null },
      ],
      skipped: 2,
      overLimit: 0,
    });
    expect(calls).toEqual(["GET /api/v1/models"]);
  });

  it("caps at the per-key limit, counting only models that exist", async () => {
    server(ids(MAX_STACK + 3).map((id) => listed(id)));
    const out = await checkSharedModels(["x/gone", ...ids(MAX_STACK + 3)]);
    expect(out.models.map((m) => m.id)).toEqual(ids(MAX_STACK));
    expect(out).toMatchObject({ skipped: 1, overLimit: 3 });
  });

  it("finds the price of models that charge per request", async () => {
    server([listed("a/per-request", null, ["image"])]);
    expect((await checkSharedModels(["a/per-request"])).models[0]).toMatchObject({ pricePerRequest: 0.04 });
  });

  it("loads nothing while the live list is down", async () => {
    server([listed("a/one")], "built-in");
    await expect(checkSharedModels(["a/one"])).rejects.toThrow(ApiClientError);
  });
});

it("says how many models were left out", () => {
  expect(skippedNote(0, 0)).toBeNull();
  expect(skippedNote(1, 0)).toBe("1 model was skipped: unknown or no longer available.");
  expect(skippedNote(2, 3)).toBe("2 models were skipped: unknown or no longer available. 3 models were left out: a key can combine up to 10.");
});
