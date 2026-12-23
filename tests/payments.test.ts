/** Key prices, the 10% fee, paying from the wallet, and paid keys in POST /api/v1/keys. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, erc20Abi, pad, toHex } from "viem";
import { DELETE as revokeKey } from "@/app/api/v1/keys/[id]/route";
import { GET as listKeys, POST as createKey } from "@/app/api/v1/keys/route";
import CheckoutSummary from "@/components/integrations/CheckoutSummary";
import { createLabel } from "@/components/integrations/KeyBuilder";
import { USDC_ADDRESS, formatDollars, paymentQuote, stackSubtotal, treasuryWallet } from "@/lib/payments";
import { pendingPayments, savePending, sendUsdc, waitForPayment } from "@/lib/usdc-checkout";
import { db } from "@/server/db";
import { resetCatalogue } from "@/server/models";
import { get, json, post, signedIn, wallet } from "./helpers";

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
  const price = (pricePerMillion: number | null, pricePerRequest: number | null = null) => ({ pricePerMillion, pricePerRequest });
  const models = { three: price(3), five: price(5), tenth: price(0.1), fifth: price(0.2), free: price(0), alsoFree: price(0), song: price(null, 0.04), varies: price(null) };

  it.each<[string[], number, number, number, string]>([
    [["three", "five"], 8, 0.8, 8.8, "8800000"],
    [["three"], 3, 0.3, 3.3, "3300000"],
    [["three", "five", "free"], 8, 0.8, 8.8, "8800000"],
    [["tenth", "fifth"], 0.3, 0.03, 0.33, "330000"], // no 0.30000000000000004
    [["song"], 2, 0.2, 2.2, "2200000"], // 50 requests
    [["free", "alsoFree"], 0, 0, 0, "0"],
  ])("adds up %j to $%d, plus a 10%% fee of $%d: $%d", (ids, creditUsd, feeUsd, totalUsd, atomic) => {
    const subtotal = stackSubtotal(ids, models)!;
    expect(subtotal).toBe(creditUsd);
    expect(paymentQuote(subtotal)).toEqual({ creditUsd, feeUsd, totalUsd, atomic: BigInt(atomic) });
  });

  it("has no price for an empty stack, or one with an unknown price", () => {
    for (const ids of [[], ["varies"], ["free", "varies"], ["free", "missing"]]) expect(stackSubtotal(ids, models)).toBeNull();
  });

  it("keeps cheap stacks exact, so they are never mistaken for free", () => {
    expect(paymentQuote(0.0375)).toMatchObject({ creditUsd: 0.0375, feeUsd: 0.00375, totalUsd: 0.04125, atomic: BigInt(41_250) });
    expect([0, 8, 5.5, 1.375, 0.04125, 0.000001].map(formatDollars)).toEqual(["$0.00", "$8.00", "$5.50", "$1.375", "$0.04125", "$0.000001"]);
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
    renderToStaticMarkup(createElement(CheckoutSummary, { subtotal: 8, modelCount: 2, perRequest: false, canPay: true, disabled: false, onUseFree: () => {}, ...props }))
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");

  it("shows the models' sum, the fee and the total, with nothing to choose", () => {
    const out = summary({});
    expect(out).toContain("2 models, price per 1M tokens added up $8.00 Triage routing fee (10%) $0.80 Total due (USDC on Base) $8.80");
    expect(out).not.toMatch(/\$(5|10|25)\b|USDC checkout activates/);
    expect(summary({ subtotal: 3, modelCount: 1 })).toContain("1 model, price per 1M tokens $3.00 Triage routing fee (10%) $0.30 Total due (USDC on Base) $3.30");
    expect(summary({ perRequest: true })).toContain("priced as 50 requests");
  });

  it("shows $0.00 for free models, and a notice while there is no treasury", () => {
    expect(summary({ subtotal: 0 })).toContain("$0.00 — Free key");
    expect(summary({ canPay: false })).toContain("USDC checkout activates as soon as the treasury wallet is configured — you can still create a free-tier key or use BYOK");
  });

  it("says whether a payment already sent covers the stack", () => {
    const sent = (totalUsd: number) => summary({ paid: { txHash: tx(1), totalUsd } });
    expect(sent(8.8)).toContain("Create your key to use it.");
    expect(sent(5.5)).toContain("This stack costs more than that");
    expect(sent(11)).toContain("costs less than you sent");
  });

  it("names the button after what it will do", () => {
    const label = (p: object) => createLabel({ signedIn: true, totalUsd: 8.8, canPay: true, paid: false, ...p });
    expect(label({ signedIn: false })).toBe("Connect Wallet & Pay $8.80 USDC");
    expect(label({})).toBe("Pay $8.80 USDC & Create Key");
    expect(label({ paid: true })).toBe("Create Paid Key");
    expect(label({ canPay: false })).toBe("Paid Keys Not Available Yet");
    expect(label({ totalUsd: 0, canPay: false })).toBe("Create Free Unified Key");
    expect(label({ totalUsd: 0, signedIn: false })).toBe("Connect Wallet & Create Key");
    expect(label({ totalUsd: null })).toBe("Create Unified Key");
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
    ["there isn't enough USDC", { eth_call: () => pad(toHex(5_499_999), { size: 32 }) }, /need \$5\.50.*has \$5\.499999/],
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
    savePending(ME, tx(1), { txHash: tx(1), totalUsd: 5.5 });
    expect(pendingPayments(ME)).toEqual([{ txHash: tx(1), totalUsd: 5.5 }]);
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
const receipt = ({ from = ME, to = TREASURY, value = 8_800_000, token = USDC_ADDRESS, status = "0x1" }: Transfer = {}) => ({
  status,
  logs: [
    {
      address: token,
      topics: encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from: from as `0x${string}`, to: to as `0x${string}` } }),
      data: encodeAbiParameters([{ type: "uint256" }], [BigInt(value)]),
    },
  ],
});

const listed = (id: string, perMillion: number, extra: object = {}) => ({ id, name: id, context_length: 200_000, pricing: { prompt: String(perMillion / 1e6), completion: String(perMillion / 1e6), ...extra } });
const MODELS = [listed("lab-a/three", 3), listed("lab-b/five", 5), listed("lab-c/gift:free", 0), listed("lab-d/song", 0, { request: "0.04" }), listed("lab-e/varies", -1e6)];

interface Fake {
  receipt?: object | null | Error;
  /** Null while OpenRouter is down. */
  models?: object[] | null;
  /** Answers an insert into a Supabase table, or null to let it through. */
  insert?: (table: string, row: Record<string, unknown>) => Response | null;
}
/** Fakes OpenRouter's list, the Base node and Supabase. */
function network({ receipt: result = receipt(), models = MODELS, insert }: Fake = {}) {
  const tables: Record<string, Record<string, unknown>[]> = { triage_api_keys: [], triage_payments: [] };
  const rpc: { method: string; params: unknown[] }[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (input === "https://openrouter.ai/api/v1/models") return models ? json({ data: models }) : json({}, 500);
    if (input === "https://mainnet.base.org") {
      rpc.push(JSON.parse(String(init!.body)));
      if (result instanceof Error) throw result;
      return json({ jsonrpc: "2.0", id: 1, result });
    }
    if (!input.startsWith("https://db.test/rest/v1/")) throw new Error(`Unexpected request: ${input}`);
    const url = new URL(input);
    const table = url.pathname.split("/").pop()!;
    if (init?.method === "POST") {
      const row = { created_at: "2026-12-23T00:00:00Z", last_used_at: null, ...JSON.parse(String(init.body)) };
      const refused = insert?.(table, row);
      if (refused) return refused;
      tables[table].push(row);
      return json([row], 201);
    }
    return json(tables[table].filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3))));
  });
  return { rpc, tables };
}

describe("paid keys in POST /keys", () => {
  const PAID = ["lab-a/three", "lab-b/five"];
  let me = "";
  let wallets = 0;
  const make = (body: object = {}, owner = me) => createKey(post({ name: "Bot", routingMode: "preselected", selectedModels: PAID, ...body }, signedIn(owner)));
  const buy = (body: object = {}, owner = me) => make({ txHash: tx(nextTx), ...body }, owner);
  const paidBy = (over: Transfer = {}) => ({ receipt: receipt({ from: me, ...over }) });
  const code = async (res: Response) => [res.status, (await res.json()).error?.code];
  const keyCount = async (owner = me) => (await (await listKeys(get("", signedIn(owner)))).json()).keys.length;

  beforeEach(() => {
    resetCatalogue();
    me = wallet(`buyer ${++wallets}`);
    nextTx++;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("asks for the live price of the stack, and makes no key without a payment", async () => {
    const { rpc } = network();
    const res = await make();
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ error: { code: "payment_required" }, quote: { creditUsd: 8, feeUsd: 0.8, totalUsd: 8.8 } });
    expect((await (await make({ selectedModels: ["lab-a/three", "lab-d/song"] })).json()).quote.totalUsd).toBe(5.5);
    // Auto Route: Smart Router's picks, or the prompt-by-prompt router's
    for (const body of [{ job: "writing" }, {}]) expect(await code(await make({ routingMode: "auto", selectedModels: undefined, ...body }))).toEqual([402, "payment_required"]);
    expect(await keyCount()).toBe(0);
    expect(rpc).toHaveLength(0);
  });

  it("makes the key once the transfer is confirmed, with the models' sum as its cap", async () => {
    const { rpc } = network(paidBy());
    const res = await buy();
    expect(res.status).toBe(201);
    const { key, secret } = await res.json();
    expect(secret).toMatch(/^trg_sk_/);
    expect(key).toMatchObject({ spendCapUsd: 8, selectedModels: PAID });
    expect(await db.payments.findByTx(tx(nextTx))).toEqual({ ownerWallet: me, apiKeyId: key.id, creditUsd: 8, feeUsd: 0.8, totalUsdc: 8.8, txHash: tx(nextTx), chain: "base", status: "confirmed" });
    expect(rpc).toEqual([expect.objectContaining({ method: "eth_getTransactionReceipt", params: [tx(nextTx)] })]);
  });

  it("takes a payment above the total, and still caps the key at the models' sum", async () => {
    network(paidBy({ value: 20_000_000 }));
    expect((await (await buy()).json()).key.spendCapUsd).toBe(8);
  });

  it("makes only one key from a transaction, even after that key is revoked", async () => {
    network(paidBy());
    const { key } = await (await buy()).json();
    expect(await code(await buy({ name: "Second" }))).toEqual([409, "payment_already_used"]);
    expect(await code(await buy({ name: "Second", txHash: `0x${tx(nextTx).slice(2).toUpperCase()}` }))).toEqual([409, "payment_already_used"]);
    await revokeKey(get("", signedIn(me)), { params: Promise.resolve({ id: key.id }) });
    expect(await code(await buy({ name: "Second" }))).toEqual([409, "payment_already_used"]);
    expect(await code(await buy({}, wallet("a thief")))).toEqual([409, "payment_already_used"]);
    expect(await keyCount()).toBe(1);
  });

  it("makes one key when the same payment arrives twice at once", async () => {
    network(paidBy());
    const both = await Promise.all([buy({ name: "One" }), buy({ name: "Two" })]);
    expect(both.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await keyCount()).toBe(1);
  });

  it.each<[string, Transfer]>([
    ["came from another wallet", { from: wallet("someone") }],
    ["went to another wallet", { to: wallet("someone") }],
    ["was a little short", { value: 8_799_999 }],
    ["left out the fee", { value: 8_000_000 }],
    ["used another token", { token: wallet("fake usdc") }],
  ])("refuses a transfer that %s", async (_, transfer) => {
    network(paidBy(transfer));
    expect(await code(await buy())).toEqual([400, "payment_mismatch"]);
    expect(await db.payments.findByTx(tx(nextTx))).toBeNull();
    expect(await keyCount()).toBe(0);
  });

  it("refuses failed transactions, and asks to come back for unconfirmed ones", async () => {
    network(paidBy({ status: "0x0" }));
    expect(await code(await buy())).toEqual([400, "payment_failed"]);
    network({ receipt: null });
    const res = await buy();
    expect(res.headers.get("Retry-After")).toBe("3");
    expect(await code(res)).toEqual([409, "payment_pending"]);
    expect(await keyCount()).toBe(0);
  });

  it("says when Base can't be reached, without quoting the node's address", async () => {
    network({ receipt: new Error("https://rpc.test/secret-token") });
    expect(await code(await buy())).toEqual([503, "chain_unavailable"]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret-token");
  });

  it("only makes free keys until the treasury wallet is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_TREASURY_WALLET", "");
    const { rpc } = network(paidBy());
    expect(await code(await make())).toEqual([503, "payments_not_configured"]);
    expect(await code(await buy())).toEqual([503, "payments_not_configured"]);
    expect(await code(await make({ selectedModels: ["lab-c/gift:free", "lab-a/three"] }))).toEqual([503, "payments_not_configured"]);
    expect(rpc).toHaveLength(0);
    const free = await make({ selectedModels: ["lab-c/gift:free"] });
    expect(free.status).toBe(201);
    expect((await free.json()).key.spendCapUsd).toBe(0);
    expect((await make({ name: "Auto", routingMode: "auto", selectedModels: [], job: "writing", filters: ["free"] })).status).toBe(201);
  });

  it("refuses bad hashes, and models without a fixed price", async () => {
    network(paidBy());
    expect(await code(await buy({ txHash: "0x12" }))).toEqual([400, "invalid_request"]);
    expect(await code(await make({ selectedModels: ["lab-c/gift:free", "lab-e/varies"] }))).toEqual([400, "invalid_request"]);
  });

  it("never sells by the built-in sample prices", async () => {
    network({ ...paidBy(), models: null });
    expect(await code(await buy({ selectedModels: ["openai/gpt-5"] }))).toEqual([503, "pricing_unavailable"]);
  });

  it("checks the key's name before asking for money", async () => {
    network();
    expect((await make({ selectedModels: ["lab-c/gift:free"] })).status).toBe(201);
    expect(await code(await make())).toEqual([409, "duplicate_name"]);
  });

  describe("in Supabase", () => {
    beforeEach(() => {
      vi.stubEnv("SUPABASE_URL", "https://db.test");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_x");
    });

    it("saves the payment, then the key it names", async () => {
      const order: string[] = [];
      const { tables } = network({ ...paidBy(), insert: (table) => (order.push(table), null) });
      expect((await buy()).status).toBe(201);
      expect(order).toEqual(["triage_payments", "triage_api_keys"]);
      expect(tables.triage_payments[0]).toMatchObject({ owner_wallet: me, api_key_id: tables.triage_api_keys[0].id, credit_usd: 8, fee_usd: 0.8, total_usdc: 8.8, tx_hash: tx(nextTx), chain: "base", status: "confirmed" });
      expect(tables.triage_api_keys[0].spend_cap_usd).toBe(8);
    });

    it("finishes a key that failed after its payment was saved, but not a dearer one", async () => {
      let broken = true;
      const { tables, rpc } = network({ ...paidBy(), insert: (table) => (broken && table === "triage_api_keys" ? json({}, 500) : null) });
      expect(await code(await buy())).toEqual([503, "storage_unavailable"]);
      expect([tables.triage_payments.length, tables.triage_api_keys.length]).toEqual([1, 0]);
      broken = false;
      expect(await code(await buy({ selectedModels: [...PAID, "lab-d/song"] }))).toEqual([400, "payment_mismatch"]);
      expect(await code(await buy({}, wallet("a thief")))).toEqual([409, "payment_already_used"]);
      const { key } = await (await buy()).json();
      expect(key).toMatchObject({ id: tables.triage_payments[0].api_key_id, spendCapUsd: 8 });
      expect(tables.triage_payments).toHaveLength(1);
      expect(rpc).toHaveLength(1);
      expect(await code(await buy({ name: "Again" }))).toEqual([409, "payment_already_used"]);
    });

    it("makes no key when another request saved the payment first, or when nothing was saved", async () => {
      const first = network({
        ...paidBy(),
        insert: (table, row) => (first.tables[table].push({ ...row, api_key_id: "00000000-0000-4000-8000-000000000001" }), json({ code: "23505" }, 409)),
      });
      expect(await code(await buy())).toEqual([409, "payment_already_used"]);
      expect(first.tables.triage_api_keys).toHaveLength(0);

      nextTx++;
      const { tables } = network({ ...paidBy(), insert: () => json({}, 500) });
      expect(await code(await buy())).toEqual([503, "storage_unavailable"]);
      expect(tables.triage_api_keys).toHaveLength(0);
    });
  });
});
