/** Wallet sign-in, and what stays locked without it. Real keys and signatures, made here. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { POST as logout } from "@/app/api/v1/auth/logout/route";
import { GET as nonceRoute } from "@/app/api/v1/auth/nonce/route";
import { GET as sessionRoute } from "@/app/api/v1/auth/session/route";
import { POST as verify } from "@/app/api/v1/auth/verify/route";
import { POST as chatCompletions } from "@/app/api/v1/chat/completions/route";
import { DELETE as revokeKey, GET as getKey, PATCH as patchKey } from "@/app/api/v1/keys/[id]/route";
import { GET as listKeys, POST as createKey } from "@/app/api/v1/keys/route";
import { POST as execute } from "@/app/api/v1/router/execute/route";
import { POST as simulate } from "@/app/api/v1/router/simulate/route";
import { signInMessage } from "@/lib/auth";
import { createSession, isNonceValid, NONCE_TTL_MS, SESSION_COOKIE, SESSION_TTL_MS } from "@/server/auth";
import { resetCounters } from "@/server/counters";
import { get, mintKey, mockProviders, post, signedIn } from "./helpers";

type Account = ReturnType<typeof privateKeyToAccount>;
const ORIGIN = "http://localhost";
const newAccount = () => privateKeyToAccount(generatePrivateKey());
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const getNonce = async (): Promise<string> => (await nonceRoute().json()).nonce;
async function signed(account: Account, { nonce, origin = ORIGIN, address = account.address }: { nonce?: string; origin?: string; address?: Account["address"] } = {}) {
  const message = signInMessage({ address, chainId: 8453, nonce: nonce ?? (await getNonce()), origin });
  return { message, signature: await account.signMessage({ message }) };
}
const errorCode = async (res: Response) => [res.status, (await res.json()).error?.code];
const setCookie = (res: Response) => res.headers.get("set-cookie") ?? "";
/** Signs in for real and returns the headers a browser would then send. */
async function login(account: Account) {
  const res = await verify(post(await signed(account)));
  expect(res.status).toBe(200);
  return { Cookie: setCookie(res).split(";")[0] };
}
const session = async (headers: Record<string, string>) => (await sessionRoute(get("", headers))).json();

beforeEach(() => {
  resetCounters();
  for (const name of ["AUTH_SESSION_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "OPENROUTER_API_KEY", "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
    vi.stubEnv(name, "");
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("nonces", () => {
  it("are different each time, never cached, and expire", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const res = nonceRoute();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const { nonce, expiresAt } = await res.json();
    expect(new Date(expiresAt).getTime()).toBe(Date.now() + NONCE_TTL_MS);
    expect(nonce).not.toBe(await getNonce());
    expect(isNonceValid(nonce)).toBe(true);
    vi.advanceTimersByTime(NONCE_TTL_MS);
    expect(isNonceValid(nonce)).toBe(false);
  });

  it("can't be made up or given more time", async () => {
    const nonce = await getNonce();
    const later = (Date.now() + 1e9).toString(16).padStart(12, "0");
    expect(isNonceValid(nonce.slice(0, 32) + later + nonce.slice(44))).toBe(false);
    expect(isNonceValid("a".repeat(108))).toBe(false);
    vi.stubEnv("AUTH_SESSION_SECRET", "another-server");
    expect(isNonceValid(nonce)).toBe(false);
  });
});

describe("POST /auth/verify", () => {
  it("signs a wallet in with a protected cookie holding its lowercase address", async () => {
    const account = newAccount();
    const res = await verify(post(await signed(account)));
    const address = account.address.toLowerCase();
    expect(await res.json()).toEqual({ authenticated: true, address });
    const cookie = setCookie(res);
    expect(cookie).toContain(`${SESSION_COOKIE}=${address}.`);
    for (const flag of [/; HttpOnly/i, /; Secure/i, /; SameSite=lax/i, /; Path=\//i]) expect(cookie).toMatch(flag);
    expect(await session({ Cookie: `theme=dark; ${cookie.split(";")[0]}` })).toEqual({ authenticated: true, address });
  });

  it.each(["www.triageai.ink", "triage-two-eta.vercel.app"])("signs in on %s", async (host) => {
    const body = await signed(newAccount(), { origin: `https://${host}` });
    expect((await verify(post(body, { host }))).status).toBe(200);
  });

  it("refuses a used nonce", async () => {
    const body = await signed(newAccount());
    expect((await verify(post(body))).status).toBe(200);
    expect(await errorCode(await verify(post(body)))).toEqual([401, "nonce_expired"]);
  });

  it("refuses an expired nonce", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const body = await signed(newAccount());
    vi.advanceTimersByTime(NONCE_TTL_MS + 1);
    expect(await errorCode(await verify(post(body)))).toEqual([401, "nonce_expired"]);
  });

  it.each<[string, () => Promise<{ message: string; signature: string }>]>([
    ["another wallet's signature", () => signed(newAccount(), { address: newAccount().address })],
    ["a message changed after signing", async () => {
      const b = await signed(newAccount());
      return { ...b, message: b.message.replace("Chain ID: 8453", "Chain ID: 1") };
    }],
    ["a message signed for another site", () => signed(newAccount(), { origin: "https://evil.example" })],
    ["text that isn't a sign-in message", async () => ({ message: "hello", signature: await newAccount().signMessage({ message: "hello" }) })],
    ["a malformed signature", async () => ({ ...(await signed(newAccount())), signature: `0x${"0".repeat(130)}` })],
  ])("refuses %s", async (_, make) => {
    const res = await verify(post(await make()));
    expect(setCookie(res)).toBe("");
    expect(await errorCode(res)).toEqual([401, "invalid_signature"]);
  });

  it("says so for smart-contract wallet signatures, and rejects junk", async () => {
    const b = await signed(newAccount());
    expect(await errorCode(await verify(post({ ...b, signature: `0x${"ab".repeat(200)}` })))).toEqual([400, "unsupported_wallet"]);
    expect((await verify(post({ ...b, signature: "nope" }))).status).toBe(400);
    expect((await verify(post({}))).status).toBe(400);
  });
});

describe("sessions", () => {
  const signedOut = { authenticated: false, address: null };
  const cookie = (token: string) => ({ Cookie: `${SESSION_COOKIE}=${token}` });

  it("are refused when missing, forged, swapped to another wallet, or signed with another secret", async () => {
    const [mine, victim] = [newAccount().address.toLowerCase(), newAccount().address.toLowerCase()];
    const token = createSession(mine);
    expect((await session(cookie(token))).address).toBe(mine);
    expect(await session({})).toEqual(signedOut);
    for (const bad of ["", mine, `${mine}.9999999999999`, token.replace(mine, victim), `${token}0`, `${token}.x`]) {
      expect(await session(cookie(bad))).toEqual(signedOut);
    }
    vi.stubEnv("AUTH_SESSION_SECRET", "rotated");
    expect(await session(cookie(token))).toEqual(signedOut);
  });

  it("use AUTH_SESSION_SECRET, then the Supabase key", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
    const headers = signedIn(newAccount().address);
    expect((await session(headers)).authenticated).toBe(true);
    vi.stubEnv("AUTH_SESSION_SECRET", "own");
    expect((await session(headers)).authenticated).toBe(false);
    vi.stubEnv("AUTH_SESSION_SECRET", " ");
    expect((await session(headers)).authenticated).toBe(true);
  });

  it("run out", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const headers = signedIn(newAccount().address);
    vi.advanceTimersByTime(SESSION_TTL_MS - 1000);
    expect((await session(headers)).authenticated).toBe(true);
    vi.advanceTimersByTime(1000);
    expect((await session(headers)).authenticated).toBe(false);
  });

  it("end on logout", async () => {
    const res = logout();
    expect(await res.json()).toEqual(signedOut);
    expect(setCookie(res)).toMatch(new RegExp(`${SESSION_COOKIE}=;.*Max-Age=0`, "i"));
  });
});

describe("without a signed-in wallet", () => {
  const PROMPT = { prompt: "What are the decimals of USDC?" };
  it.each<[string, (h?: Record<string, string>) => Promise<Response>]>([
    ["GET /keys/{id}", (h) => getKey(get("", h), ctx("x"))],
    ["PATCH /keys/{id}", (h) => patchKey(post({ routingMode: "auto" }, h), ctx("x"))],
    ["DELETE /keys/{id}", (h) => revokeKey(get("", h), ctx("x"))],
    ["POST /router/simulate", (h) => simulate(post({ ...PROMPT, policyId: "balanced-default" }, h))],
    ["POST /router/execute", (h) => execute(post({ ...PROMPT, mode: "auto" }, h))],
    ["POST /router/execute with an own key", (h) => execute(post({ ...PROMPT, mode: "auto", byokKey: "sk-or-users-own-key" }, h))],
  ])("%s answers 401 wallet_required and calls no model", async (_, call) => {
    vi.stubEnv("OPENROUTER_API_KEY", "server-key");
    const { fetchMock } = mockProviders(() => new Response(null, { status: 500 }));
    const forged = { Cookie: `${SESSION_COOKIE}=0x${"1".repeat(40)}.9999999999999.${"0".repeat(64)}` };
    for (const headers of [undefined, { "X-Triage-Owner": "owner_test_1" }, forged]) {
      expect(await errorCode(await call(headers))).toEqual([401, "wallet_required"]);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("keys per wallet", () => {
  it("a forged session lists nothing and can't make a paid key", async () => {
    mockProviders(() => new Response(null, { status: 500 }));
    const forged = { Cookie: `${SESSION_COOKIE}=0x${"1".repeat(40)}.9999999999999.${"0".repeat(64)}` };
    expect((await (await listKeys(get("", forged))).json()).keys).toEqual([]);
    expect(await errorCode(await createKey(post({ name: "Bot" }, forged)))).toEqual([401, "wallet_required"]);
  });

  it("wallet A can't see or revoke wallet B's key, and B's key works without a cookie", async () => {
    const [accountA, accountB] = [newAccount(), newAccount()];
    const [a, b] = [await login(accountA), await login(accountB)];
    const { key, secret } = await mintKey(accountB.address.toLowerCase());

    expect((await (await listKeys(get("", a))).json()).keys).toEqual([]);
    expect((await getKey(get("", a), ctx(key.id))).status).toBe(404);
    expect((await revokeKey(get("", a), ctx(key.id))).status).toBe(404);
    // The same wallet is the same owner, whatever the letter case it signs in with
    const again = signedIn(getAddress(accountB.address));
    expect((await (await listKeys(get("", again))).json()).keys).toEqual([{ ...key, revoked: false }]);

    const ask = async () => errorCode(await chatCompletions(post({ messages: [{ role: "user", content: "hi" }] }, { Authorization: `Bearer ${secret}` })));
    expect(await ask()).toEqual([503, "live_unavailable"]); // past the key check; no AI key is set here
    expect((await revokeKey(get("", b), ctx(key.id))).status).toBe(200);
    expect(await ask()).toEqual([401, "invalid_api_key"]);
  });
});
