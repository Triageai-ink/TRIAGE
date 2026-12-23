import { vi } from "vitest";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { CreateKeyResponse } from "@/lib/integrations";
import type { KeyStack } from "@/lib/smart-router";
import { createSession, SESSION_COOKIE } from "@/server/auth";
import { db } from "@/server/db";

export const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body), headers });
export const get = (query = "", headers: Record<string, string> = {}) =>
  new Request(`http://localhost/api${query}`, { headers });

/** A lowercase 0x address made from any short name, so each test can have its own wallet. */
export const wallet = (name: string) => `0x${Buffer.from(name).toString("hex").padEnd(40, "0").slice(0, 40)}`;
/** Request headers of a browser signed in with that wallet. */
export const signedIn = (address: string) => ({ Cookie: `${SESSION_COOKIE}=${createSession(address)}` });

/** Puts a key straight into storage, as if it had been paid for. For tests about using keys, not buying them. */
export async function mintKey(owner: string, { name = "Bot", spendCapUsd = 5, ...stack }: Partial<KeyStack> & { name?: string; spendCapUsd?: number } = {}): Promise<CreateKeyResponse> {
  const secret = `trg_sk_${randomBytes(16).toString("hex")}`;
  const key = await db.apiKeys.create(owner, {
    id: randomUUID(),
    name,
    prefix: `${secret.slice(0, 11)}...`,
    hash: createHash("sha256").update(secret).digest("hex"),
    spendCapUsd,
    job: null,
    customPrompt: null,
    filters: [],
    routingMode: "auto",
    selectedModels: [],
    ...stack,
  });
  return { key, secret };
}

export interface SentRequest {
  url: string;
  headers: Record<string, string>;
  body: { model: string; messages: { content: string }[] } & Record<string, unknown>;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
export const chat = (content: string, model = "served/model") => json({ model, choices: [{ message: { content } }] });
export { json };

/** OpenRouter's list format: 8 known providers x 30 models = 240, plus special cases. */
export const openRouterList = {
  data: [
    ...["openai", "anthropic", "google", "x-ai", "deepseek", "meta-llama", "mistralai", "qwen"].flatMap((p) =>
      Array.from({ length: 30 }, (_, i) => ({
        id: `${p}/model-${i}${i % 2 ? "-mini" : ""}`,
        name: `${p}: Model ${i}`,
        context_length: 128000,
        pricing: { prompt: "0.000001", completion: "0.000003" },
        supported_parameters: ["reasoning"],
      })),
    ),
    { id: "cohere/command-r", name: "Cohere: Command R", context_length: 4096, pricing: { prompt: "0", completion: "0" } },
    { id: "google/gemma-4-31b-it:free", name: "Google: Gemma 4 31B (free)", context_length: 262144, pricing: { prompt: "0", completion: "0" } },
    { id: "acme/small:free", name: "Acme: Small (free)", context_length: 8000, pricing: { prompt: "0", completion: "0" } },
    { id: "acme/big:free", name: "Acme: Big (free)", context_length: 500000, pricing: { prompt: "0", completion: "0" } },
    { id: "acme/guard:free", name: "Acme: Guard (free)", context_length: 900000, pricing: { prompt: "0", completion: "0" } },
    { id: "openrouter/auto", name: "Auto Router", pricing: { prompt: "-1", completion: "-1" } },
    { broken: true },
  ],
};

/**
 * Replaces fetch. The model list always loads; `answer` handles every model
 * call. Any other host fails the test, so nothing real is ever contacted.
 */
export function mockProviders(answer: (sent: SentRequest) => Response | Promise<Response>) {
  const sent: SentRequest[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://openrouter.ai/api/v1/models") return json(openRouterList);
    if (init?.method !== "POST") throw new Error(`Unexpected request: ${url}`);
    const req = { url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) };
    sent.push(req);
    return answer(req);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { sent, fetchMock };
}
