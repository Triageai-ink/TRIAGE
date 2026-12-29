/**
 * Integrations Hub: endpoints, code snippets and API-key helpers.
 * Change a host here and every snippet follows.
 */
import { z } from "zod";
import { JOBS, type JobId, type KeyStack } from "@/lib/smart-router";

/** The site's public address. https://triage-two-eta.vercel.app serves the same app and API. */
export const SITE_URL = "https://www.triageai.ink";
export const API_BASE_URL = `${SITE_URL}/api/v1`;
/** Router model id: lets TRIAGE pick the model per request. */
export const ROUTER_MODEL = "triage/auto";
/** Shown wherever a specific model is used as the example. */
export const EXAMPLE_MODEL = "openai/gpt-4o-mini";

/* ------------------------------------------------------------------ */
/* Quickstart                                                          */
/* ------------------------------------------------------------------ */

export type QuickstartLang = "typescript" | "python" | "curl";

export const QUICKSTART_LANGS: { id: QuickstartLang; label: string; file: string }[] = [
  { id: "typescript", label: "TypeScript", file: "triage.ts" },
  { id: "python", label: "Python", file: "triage.py" },
  { id: "curl", label: "cURL", file: "terminal" },
];

/** Values accepted by the X-Triage-Policy header. */
export const POLICY_HEADER_VALUES = [
  { value: "lowest-cost", label: "Lowest Cost" },
  { value: "balanced", label: "Balanced" },
  { value: "max-security", label: "Max Security" },
] as const;
export type PolicyHeaderValue = (typeof POLICY_HEADER_VALUES)[number]["value"];

const SAMPLE_PROMPT = "Is it safe to approve this token for the presale?";

/** One Triage key, used first with the router and then with a model picked by name. */
export function quickstartSnippet(lang: QuickstartLang, policy: PolicyHeaderValue | null): string {
  switch (lang) {
    case "typescript":
      return `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.TRIAGE_API_KEY, // your trg_sk_... key
  baseURL: "${API_BASE_URL}",${policy ? `\n  defaultHeaders: { "X-Triage-Policy": "${policy}" },` : ""}
});

// Your key's saved models: Triage picks the best one for you
const auto = await client.chat.completions.create({
  model: "${ROUTER_MODEL}",
  messages: [{ role: "user", content: "${SAMPLE_PROMPT}" }],
});
console.log(auto.model, auto.choices[0].message.content);

// Same key, any specific model
const direct = await client.chat.completions.create({
  model: "${EXAMPLE_MODEL}",
  messages: [{ role: "user", content: "${SAMPLE_PROMPT}" }],
});
console.log(direct.choices[0].message.content);
`;
    case "python":
      return `import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["TRIAGE_API_KEY"],  # your trg_sk_... key
    base_url="${API_BASE_URL}",${policy ? `\n    default_headers={"X-Triage-Policy": "${policy}"},` : ""}
)

# Your key's saved models: Triage picks the best one for you
auto = client.chat.completions.create(
    model="${ROUTER_MODEL}",
    messages=[{"role": "user", "content": "${SAMPLE_PROMPT}"}],
)
print(auto.model, auto.choices[0].message.content)

# Same key, any specific model
direct = client.chat.completions.create(
    model="${EXAMPLE_MODEL}",
    messages=[{"role": "user", "content": "${SAMPLE_PROMPT}"}],
)
print(direct.choices[0].message.content)
`;
    case "curl":
      return `# Your key's saved models: Triage picks the best one for you
curl ${API_BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $TRIAGE_API_KEY" \\
  -H "Content-Type: application/json" \\${policy ? `\n  -H "X-Triage-Policy: ${policy}" \\` : ""}
  -d '{
    "model": "${ROUTER_MODEL}",
    "messages": [{"role": "user", "content": "${SAMPLE_PROMPT}"}]
  }'

# Same key, any specific model
curl ${API_BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $TRIAGE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${EXAMPLE_MODEL}",
    "messages": [{"role": "user", "content": "${SAMPLE_PROMPT}"}]
  }'
`;
  }
}

/** Strict mode as a curl flag: only the model asked for is tried. */
export const STRICT_CURL_FLAG = '-H "X-Triage-Fallback: false"';

/** A ready-to-run request with a new key filled in, to check that it works. */
export function testCurl(secret: string): string {
  return `curl ${API_BASE_URL}/chat/completions \\
  -H "Authorization: Bearer ${secret}" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "auto", "messages": [{"role": "user", "content": "Say hello in one sentence."}]}'`;
}

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

export const KEY_PREFIX = "trg_sk_";
/** A whole key: the prefix and 32 hex characters. */
export const API_KEY_RE = /^trg_sk_[0-9a-f]{32}$/;
export const MAX_ACTIVE_KEYS = 5;

export interface ApiKeyRecord extends KeyStack {
  id: string;
  name: string;
  /** Visible start of the key, e.g. "trg_sk_a1b2...". */
  prefix: string;
  /** Total the key may spend: its models' prices added up when it was paid for. It doesn't reset. 0 is a free key: it only runs free models. */
  spendCapUsd: number;
  spentUsd: number;
  requestCount: number;
  revoked: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Body of GET /api/v1/keys. */
export interface ListKeysResponse {
  keys: ApiKeyRecord[];
  activeCount: number;
  maxActiveKeys: number;
  /** False while keys are only kept in server memory (no database set up). */
  persistent: boolean;
}

/** Body of POST /api/v1/keys. `secret` is shown this once and never again. */
export interface CreateKeyResponse {
  key: ApiKeyRecord;
  secret: string;
}

/** What a key is called when its maker leaves the name blank, e.g. "Coding Free Stack". Never one of `taken`. */
export function defaultKeyName(job: JobId | null, free: boolean, taken: string[]): string {
  const label = JOBS.find((j) => j.id === job)?.label.replace("&", "and");
  const base = label ? `${label} ${free ? "Free Stack" : "Stack"}` : free ? "My Free Key" : "My Key";
  const used = new Set(taken.map((n) => n.toLowerCase()));
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}

export const createKeySchema = z.object({
  name: z
    .string({ error: "Give the key a name." })
    .trim()
    .min(1, "Give the key a name.")
    .max(40, "Keep the name to 40 characters or fewer.")
    .regex(/^[\w .\-]+$/, "Use letters, numbers, spaces, dots, dashes or underscores."),
});
