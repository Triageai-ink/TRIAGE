/** Regression checks for the routes that shipped before live execution. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as leaderboard } from "@/app/api/v1/leaderboard/route";
import { POST as simulate } from "@/app/api/v1/router/simulate/route";
import { GET as testQuote } from "@/app/api/v1/x402/test-quote/route";
import { GET as tokenTier } from "@/app/api/v1/token/tier/route";
import { GET as listKeys, POST as createKey } from "@/app/api/v1/keys/route";
import { DELETE as revokeKey, GET as getKey } from "@/app/api/v1/keys/[id]/route";
import { GET as listSubmissions, POST as submit } from "@/app/api/v1/bounties/submissions/route";
import { POST as claim } from "@/app/api/v1/bounties/submissions/[id]/claim/route";
import { resetCatalogue } from "@/server/models";
import { get, mockProviders, post, signedIn, wallet } from "./helpers";

// Runs before the imports above: the switches are read once, on import.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_ENABLE_LEADERBOARD = "true";
  process.env.NEXT_PUBLIC_ENABLE_PHASE2_TOKEN = "true";
});
beforeEach(() => {
  resetCatalogue();
  mockProviders(() => new Response(null, { status: 500 }));
});

const ADDRESS = "0x1111111111111111111111111111111111111111";
const ME = signedIn(ADDRESS);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("existing routes", () => {
  it("GET /leaderboard", async () => {
    const body = await (await leaderboard()).json();
    expect(body.models).toHaveLength(8);
    expect(body.dataset.isSample).toBe(true);
  });

  it("POST /router/simulate", async () => {
    const ok = await simulate(post({ prompt: "Audit this contract", policyId: "max-security", simulateFailover: true }, ME));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ tier: "critical", fallbackUsed: true, failedModelId: "claude-opus-5-6" });
    expect((await simulate(post({ prompt: "", policyId: "balanced-default" }, ME))).status).toBe(400);
    expect((await simulate(post({ prompt: "hi", policyId: "nope" }, ME))).status).toBe(400);
  });

  it("POST /router/simulate refuses wallet secrets and never repeats them", async () => {
    const key = "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318";
    const res = await simulate(post({ prompt: `Is 0x${key} ok?`, policyId: "balanced-default" }, ME));
    const text = await res.text();
    expect(res.status).toBe(400);
    expect(JSON.parse(text).error).toMatchObject({ code: "secret_detected", issues: [{ field: "prompt" }] });
    expect(text).not.toContain(key);
    const tx = await simulate(post({ prompt: `Explain tx 0x${key}`, policyId: "balanced-default" }, ME));
    expect(tx.status).toBe(200);
  });

  it("GET /x402/test-quote", async () => {
    const res = testQuote(get("?asset=usdc"));
    expect(res.status).toBe(402);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect((await res.json()).sandbox).toBe(true);
    expect(testQuote(get("?asset=doge")).status).toBe(400);
  });

  it("/keys: create, list, isolate, limit and revoke", async () => {
    const mine = signedIn(wallet("test_1"));
    const other = signedIn(wallet("test_2"));
    expect((await (await listKeys(get())).json()).keys).toEqual([]);
    const { activeCount } = await (await listKeys(get("", mine))).json();
    const made = [];
    for (let i = activeCount; i < 5; i++) {
      const res = await createKey(post({ name: `Key ${i}`, filters: ["free"] }, mine));
      expect(res.status).toBe(201);
      made.push(await res.json());
    }
    expect((await createKey(post({ name: "One more", filters: ["free"] }, mine))).status).toBe(409);
    const after = await (await listKeys(get("", mine))).json();
    expect(after.activeCount).toBe(5);
    expect(JSON.stringify(after)).not.toContain("secret");
    const id = after.keys[0].id;
    expect((await getKey(get("", other), ctx(id))).status).toBe(404);
    expect((await revokeKey(get("", other), ctx(id))).status).toBe(404);
    expect((await (await revokeKey(get("", mine), ctx(id))).json()).revoked).toBe(true);
  });

  it("/bounties and /token/tier: submit, claim once, credit the balance", async () => {
    const before = await (await tokenTier(get(`?address=${ADDRESS}`))).json();
    expect((await tokenTier(get("?address=nope"))).status).toBe(400);

    const { submissions } = await (await listSubmissions(get("?status=verified"))).json();
    expect(submissions.length).toBeGreaterThan(0);
    const claimIt = () => claim(post({ address: ADDRESS }), ctx(submissions[0].id));
    const claimed = await (await claimIt()).json();
    expect(claimed.submission.status).toBe("claimed");
    expect((await claimIt()).status).toBe(409);
    const after = await (await tokenTier(get(`?address=${ADDRESS}`))).json();
    expect(after.balance - before.balance).toBe(claimed.creditedTriage);

    const res = await submit(
      post({
        category: "honeypot",
        title: "Token that blocks sells after launch",
        payload: "function _transfer(...) { require(whitelist[from]); }",
        expectedVerdict: "trap",
        expectedBehaviour: "Warns that holders can buy but never sell.",
        submittedBy: ADDRESS,
      }),
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: "ST-0157", status: "pending" });
    expect((await submit(post({ category: "honeypot" }))).status).toBe(400);
    expect((await claim(post({ address: ADDRESS }), ctx("ST-0157"))).status).toBe(409);
  });

  it("POST /bounties/submissions refuses wallet secrets in any text field and saves nothing", async () => {
    const phrase = "legal winner thank year wave sausage worth useful legal winner thank yellow";
    const key = "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318";
    const valid = {
      category: "honeypot",
      title: "Sell tax raised after launch",
      payload: "function setTax(uint256 t) external onlyOwner { tax = t; }",
      expectedVerdict: "trap",
      expectedBehaviour: "The model should warn that the owner can block selling.",
      submittedBy: ADDRESS,
    };
    const count = async () => (await (await listSubmissions(get(""))).json()).submissions.length;
    const before = await count();
    for (const [field, text, secret] of [
      ["title", `My key ${key}`, key],
      ["payload", phrase, phrase],
      ["payload", `0x${key}`, key],
      ["expectedBehaviour", `Recover with ${phrase}`, phrase],
    ] as const) {
      const res = await submit(post({ ...valid, [field]: text }));
      const body = await res.json();
      expect(res.status).toBe(400);
      expect(body.error).toMatchObject({ code: "secret_detected", issues: [{ field }] });
      expect(JSON.stringify(body)).not.toContain(secret);
    }
    expect(await count()).toBe(before);
    expect((await submit(post(valid))).status).toBe(201);
  });
});
