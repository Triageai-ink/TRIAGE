/** Key usage amounts, the 10% fee, paying from the wallet, and POST /api/v1/payments/record. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, erc20Abi, pad, toHex } from "viem";
import { POST as createKey } from "@/app/api/v1/keys/route";
import { POST as record } from "@/app/api/v1/payments/record/route";
import CheckoutSummary from "@/components/integrations/CheckoutSummary";
import { createLabel } from "@/components/integrations/KeyBuilder";
import { USDC_ADDRESS, keySpendCap, paymentQuote, stackCost, treasuryWallet } from "@/lib/payments";
import { pendingPayments, savePending, sendUsdc, waitForPayment } from "@/lib/usdc-checkout";
import { json, post, signedIn, wallet } from "./helpers";

const TREASURY = "0x52908400098527886E0F7030069857D2E4169EE7";
const ME = wallet("payer");
const tx = (n: number) => pad(toHex(n), { size: 32 });
let nextTx = 1;

beforeEach(() => {
  for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "AUTH_SESSION_SECRET", "BASE_RPC_URL"]) vi.stubEnv(name, "");
  vi.stubEnv("NEXT_PUBLIC_TREASURY_WALLET", TREASURY);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("amounts", () => {
  it.each([
    [5, 0.5, 5.5, "5500000"],
    [10, 1, 11, "11000000"],
    [25, 2.5, 27.5, "27500000"],
  ])("$%d of usage has a 10%% fee of $%d and comes to $%d", (creditUsd, feeUsd, totalUsd, atomic) => {
    expect(paymentQuote(creditUsd)).toEqual({ creditUsd, feeUsd, totalUsd, atomic: BigInt(atomic) });
  });

  it("calls a stack free only when every model is known to cost $0", () => {
    const models = {
      free: { pricePerMillion: 0, pricePerRequest: null },
      paid: { pricePerMillion: 2, pricePerRequest: null },
      perRequest: { pricePerMillion: 0, pricePerRequest: 0.1 },
      varies: { pricePerMillion: null, pricePerRequest: null },
    };
    expect(stackCost(["free"], models)).toBe("free");
    for (const id of ["paid", "perRequest", "varies", "unknown"]) expect(stackCost(["free", id], models)).toBe("paid");
    expect(stackCost([], models)).toBeNull();
  });

  it("caps a key at $0 for free models, and at the chosen amount for paid ones", () => {
    expect(keySpendCap("free", 25, false)).toBe(0);
    for (const usd of [5, 10, 25]) expect(keySpendCap("paid", usd, false)).toBe(usd);
    // Paid for, then switched to free models before the key was made: they keep what they paid for.
    expect(keySpendCap("free", 10, true)).toBe(10);
  });

  it("ignores a missing or unusable treasury address", () => {
    expect(treasuryWallet()).toBe(TREASURY);
    for (const bad of ["", "  ", "treasury.eth", `0x${"0".repeat(40)}`]) {
      vi.stubEnv("NEXT_PUBLIC_TREASURY_WALLET", bad);
      expect(treasuryWallet()).toBeNull();
    }
  });
});

describe("the checkout summary", () => {
  const summary = (props: object) =>
    renderToStaticMarkup(createElement(CheckoutSummary, { cost: "paid", credit: 5, canPay: true, disabled: false, onCredit: () => {}, onUseFree: () => {}, ...props }));

  it("shows the allowance, fee and total for paid models", () => {
    const out = summary({}).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(out).toContain("Key usage allowance $5.00 Triage routing fee (10%) $0.50 Total due (USDC on Base) $5.50");
    expect(out).toContain("Pay for this key");
    expect(out).toContain("“$0.00 / $5.00 used”");
    expect(out).not.toMatch(/credits/i);
    expect(out).not.toContain("USDC checkout activates");
    expect(summary({ credit: 25 })).toContain("$27.50");
  });

  it("shows $0 for free models, and a notice while there is no treasury", () => {
    expect(summary({ cost: "free" })).toContain("Free key — $0 due");
    expect(summary({ canPay: false })).toContain("USDC checkout activates as soon as the treasury wallet is configured — you can still create a free-tier key or use BYOK");
  });

  it("names the button after what it will do", () => {
    const label = (p: object) => createLabel({ signedIn: false, cost: "paid", checkout: true, paid: false, total: "$5.50", ...p });
    expect(label({})).toBe("Connect Wallet & Pay $5.50 USDC");
    expect(label({ signedIn: true })).toBe("Pay $5.50 USDC & Create Key");
    expect(label({ cost: "free", checkout: false })).toBe("Connect Wallet & Create Key");
    expect(label({ cost: "free", checkout: false, signedIn: true })).toBe("Create Free Unified Key");
    expect(label({ checkout: false, signedIn: true })).toBe("Create Unified Key");
  });
});

/* ------------------------------------------------------------------ */

describe("paying from the wallet", () => {
  const quote = paymentQuote(5);
  /** A wallet on Ethereum with some USDC on Base. */
  function fakeWallet(over: Record<string, (params?: unknown[]) => unknown> = {}) {
    let chain = "0x1";
    const calls: { method: string; params?: unknown[] }[] = [];
    const handlers: Record<string, (params?: unknown[]) => unknown> = {
      eth_requestAccounts: () => [ME],
      eth_chainId: () => chain,
      wallet_switchEthereumChain: () => ((chain = "0x2105"), null),
      eth_call: () => pad(toHex(6_000_000), { size: 32 }),
      eth_sendTransaction: () => tx(1),
      ...over,
    };
    return { calls, request: async (a: { method: string; params?: unknown[] }) => (calls.push(a), handlers[a.method](a.params)) };
  }
  const send = (w: ReturnType<typeof fakeWallet>) => sendUsdc(w, { from: ME, treasury: TREASURY, quote });
  const sentTx = (w: ReturnType<typeof fakeWallet>) => w.calls.find((c) => c.method === "eth_sendTransaction");

  it("switches to Base and sends exactly the total to the treasury", async () => {
    const w = fakeWallet();
    expect(await send(w)).toBe(tx(1));
    const [{ from, to, value, data }] = sentTx(w)!.params as { from: string; to: string; value: string; data: `0x${string}` }[];
    expect({ from, to, value }).toEqual({ from: ME, to: USDC_ADDRESS, value: "0x0" });
    expect(decodeFunctionData({ abi: erc20Abi, data })).toEqual({ functionName: "transfer", args: [TREASURY, BigInt(5_500_000)] });
    expect(w.calls.findIndex((c) => c.method === "wallet_switchEthereumChain")).toBeLessThan(w.calls.indexOf(sentTx(w)!));
  });

  it.each<[string, Parameters<typeof fakeWallet>[0], RegExp]>([
    ["another account is selected", { eth_requestAccounts: () => [wallet("someone")] }, /different account/],
    ["there isn't enough USDC", { eth_call: () => pad(toHex(5_499_999), { size: 32 }) }, /need \$5\.50.*has \$5\.49/],
    ["the wallet stays on another network", { wallet_switchEthereumChain: () => null }, /Switch your wallet to Base/],
  ])("sends nothing when %s", async (_, over, message) => {
    const w = fakeWallet(over);
    await expect(send(w)).rejects.toThrow(message);
    expect(sentTx(w)).toBeUndefined();
  });

  it("tells a confirmed payment from a failed one", async () => {
    const wait = (status: string) => waitForPayment(fakeWallet({ eth_getTransactionReceipt: () => ({ status }) }), tx(1));
    expect(await wait("0x1")).toBe("confirmed");
    expect(await wait("0x0")).toBe("failed");
  });

  it("remembers unfinished payments per wallet", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
    savePending(ME, tx(1), { txHash: tx(1), creditUsd: 5 });
    savePending(ME, tx(1), { txHash: tx(1), creditUsd: 5, apiKeyId: "k" });
    expect(pendingPayments(ME)).toEqual([{ txHash: tx(1), creditUsd: 5, apiKeyId: "k" }]);
    expect(pendingPayments(wallet("someone"))).toEqual([]);
    expect(savePending(ME, tx(1), null)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */

interface Transfer {
  from?: string;
  to?: string;
  value?: number;
  token?: string;
  status?: string;
}
const receipt = ({ from = ME, to = TREASURY, value = 5_500_000, token = USDC_ADDRESS, status = "0x1" }: Transfer = {}) => ({
  status,
  logs: [
    {
      address: token,
      topics: encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from: from as `0x${string}`, to: to as `0x${string}` } }),
      data: encodeAbiParameters([{ type: "uint256" }], [BigInt(value)]),
    },
  ],
});

/** Fakes the Base node, and optionally Supabase's payments and keys tables. */
function network(result: object | null | Error, db?: { rows: Record<string, unknown>[]; insert?: () => Response | null }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === "https://mainnet.base.org") {
      if (result instanceof Error) throw result;
      return json({ jsonrpc: "2.0", id: 1, result });
    }
    if (db && url.startsWith("https://db.test/rest/v1/triage_payments")) {
      if (init?.method !== "POST") return json(db.rows.filter((r) => url.includes(String(r.tx_hash))));
      const refused = db.insert?.();
      if (refused) return refused;
      db.rows.push(JSON.parse(String(init.body)));
      return json(db.rows.slice(-1), 201);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  return calls;
}

describe("POST /payments/record", () => {
  let apiKeyId: string;
  const pay = (body: object = {}, headers = signedIn(ME)) => record(post({ apiKeyId, creditUsd: 5, txHash: tx(nextTx), ...body }, headers));
  const code = async (res: Response) => [res.status, (await res.json()).error?.code];
  beforeEach(async () => {
    nextTx++;
    // Once the wallet has its five keys, the last one is used again
    const res = await createKey(post({ name: `Pay ${nextTx}` }, signedIn(ME)));
    if (res.status === 201) apiKeyId = (await res.json()).key.id;
    expect(apiKeyId).toBeTruthy();
  });

  it("checks the transfer on Base, then saves the server's own fee and total", async () => {
    const calls = network(receipt());
    const res = await pay();
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const payment = { ownerWallet: ME, apiKeyId, creditUsd: 5, feeUsd: 0.5, totalUsdc: 5.5, txHash: tx(nextTx), chain: "base", status: "confirmed" };
    expect(await res.json()).toEqual({ payment });
    expect(JSON.parse(String(calls[0].init!.body))).toMatchObject({ method: "eth_getTransactionReceipt", params: [tx(nextTx)] });

    const again = await pay();
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ payment });
    expect(calls).toHaveLength(1);
  });

  it("needs a signed-in wallet and one of its own keys", async () => {
    const calls = network(receipt());
    expect(await code(await pay({}, {} as never))).toEqual([401, "wallet_required"]);
    expect(await code(await pay({}, signedIn(wallet("someone"))))).toEqual([404, "not_found"]);
    expect(calls).toHaveLength(0);
  });

  it.each<[string, Transfer]>([
    ["came from another wallet", { from: wallet("someone") }],
    ["went to another wallet", { to: wallet("someone") }],
    ["was for less", { value: 5_499_999 }],
    ["left out the fee", { value: 5_000_000 }],
    ["used another token", { token: wallet("fake usdc") }],
  ])("refuses a transfer that %s", async (_, transfer) => {
    network(receipt(transfer));
    expect(await code(await pay())).toEqual([400, "payment_mismatch"]);
  });

  it("refuses failed transactions, and asks to come back for unconfirmed ones", async () => {
    network(receipt({ status: "0x0" }));
    expect(await code(await pay())).toEqual([400, "payment_failed"]);
    network(null);
    const res = await pay();
    expect(res.headers.get("Retry-After")).toBe("3");
    expect(await code(res)).toEqual([409, "payment_pending"]);
  });

  it("says when Base can't be reached, without quoting the node's address", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    network(new Error("https://rpc.test/secret-token"));
    expect(await code(await pay())).toEqual([503, "chain_unavailable"]);
    expect(JSON.stringify(errors.mock.calls)).not.toContain("secret-token");
  });

  it("rejects amounts that aren't credit packs, bad hashes and made-up totals", async () => {
    const calls = network(receipt());
    for (const bad of [{ creditUsd: 6 }, { creditUsd: "5" }, { txHash: "0x12" }, { totalUsdc: 1 }, { apiKeyId: "" }]) {
      expect(await code(await pay(bad))).toEqual([400, "invalid_request"]);
    }
    expect(calls).toHaveLength(0);
  });

  it("is switched off until the treasury wallet is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_TREASURY_WALLET", "");
    expect(await code(await pay())).toEqual([503, "payments_unavailable"]);
  });

  describe("in Supabase", () => {
    const KEY = "00000000-0000-4000-8000-000000000001";
    const keyRow = { id: KEY, name: "Bot", key_prefix: "trg_sk_a1b2...", spend_cap_usd: 5, spent_usd: 0, request_count: 0, revoked: false, created_at: "2026-12-23T00:00:00Z", last_used_at: null };
    function setUp(insert?: () => Response | null) {
      vi.stubEnv("SUPABASE_URL", "https://db.test");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_x");
      const db = { rows: [] as Record<string, unknown>[], insert };
      const calls = network(receipt(), db);
      const inner = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
      vi.stubGlobal("fetch", async (u: string, i?: RequestInit) => (u.includes("/triage_api_keys") ? json([keyRow]) : inner(u, i)));
      return { db, calls };
    }

    it("writes every column with an sb_secret_ key sent only as apikey", async () => {
      const { db, calls } = setUp();
      expect((await pay({ apiKeyId: KEY })).status).toBe(201);
      expect(db.rows).toEqual([
        { owner_wallet: ME, api_key_id: KEY, credit_usd: 5, fee_usd: 0.5, total_usdc: 5.5, tx_hash: tx(nextTx), chain: "base", status: "confirmed" },
      ]);
      const headers = calls.find((c) => c.url.includes("triage_payments") && c.init?.method === "POST")!.init!.headers as Record<string, string>;
      expect(headers.apikey).toBe("sb_secret_x");
      expect(headers).not.toHaveProperty("Authorization");
      expect((await pay({ apiKeyId: KEY })).status).toBe(200);
      expect(db.rows).toHaveLength(1);
    });

    it("won't let one transaction pay for two keys", async () => {
      const { db } = setUp();
      db.rows.push({ owner_wallet: ME, api_key_id: "another-key", credit_usd: 5, fee_usd: 0.5, total_usdc: 5.5, tx_hash: tx(nextTx), chain: "base", status: "confirmed" });
      expect(await code(await pay({ apiKeyId: KEY }))).toEqual([409, "payment_already_used"]);
    });

    it("answers normally when a second request saved it first, and 503 when nothing was saved", async () => {
      const { db } = setUp(() => {
        db.rows.push({ owner_wallet: ME, api_key_id: KEY, credit_usd: "5", fee_usd: "0.5", total_usdc: "5.5", tx_hash: tx(nextTx), chain: "base", status: "confirmed" });
        return json({ code: "23505" }, 409);
      });
      expect((await pay({ apiKeyId: KEY })).status).toBe(200);

      vi.spyOn(console, "error").mockImplementation(() => {});
      nextTx++;
      setUp(() => json({}, 500));
      expect(await code(await pay({ apiKeyId: KEY }))).toEqual([503, "storage_unavailable"]);
    });
  });
});
