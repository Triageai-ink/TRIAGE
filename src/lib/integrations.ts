/**
 * Integrations Hub: endpoints, code snippets, MCP config and API-key helpers.
 * Change a host here and every snippet and config follows.
 */
import { z } from "zod";
import { LEADERBOARD_ENABLED } from "@/lib/features";
import type { KeyStack } from "@/lib/smart-router";

export const API_BASE_URL = "https://triage-two-eta.vercel.app/api/v1";
/** SANDBOX: there is no MCP server yet, so this uses the reserved .example domain. */
export const MCP_SERVER_URL = "https://mcp.triage.example/mcp";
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

/* ------------------------------------------------------------------ */
/* MCP                                                                 */
/* ------------------------------------------------------------------ */

export type McpClient = "cursor" | "claude-desktop" | "custom";
export type McpAuth = "api-key" | "x402";

export const MCP_CLIENTS: { id: McpClient; label: string; file: string; hint: string }[] = [
  {
    id: "cursor",
    label: "Cursor",
    file: "~/.cursor/mcp.json",
    hint: "Global config, or .cursor/mcp.json inside a project. Cursor reads ${env:…} from your shell.",
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    file: "claude_desktop_config.json",
    hint: "In Claude Desktop's settings, choose Edit Config. Connects through mcp-remote, so Node.js must be installed.",
  },
  {
    id: "custom",
    label: "Custom Agent",
    file: "mcp.json",
    hint: "Any MCP client that supports the Streamable HTTP transport.",
  },
];

export const MCP_AUTH_MODES: { id: McpAuth; label: string }[] = [
  { id: "api-key", label: "API Key" },
  { id: "x402", label: "x402 Wallet" },
];

/** Public address the sandbox uses for an agent wallet. Never a private key. */
export const SANDBOX_AGENT_WALLET = "0x2b7e4c91d05a6f38e1c9b4a7d26e0f5c83a19d47";

/** Builds the MCP config object for a client and auth mode; always valid JSON. */
export function mcpConfig(client: McpClient, auth: McpAuth): Record<string, unknown> {
  const authHeaders: Record<string, string> =
    auth === "api-key"
      ? { Authorization: client === "cursor" ? "Bearer ${env:TRIAGE_API_KEY}" : "Bearer ${TRIAGE_API_KEY}" }
      : { "X-Triage-Payment": "x402", "X-Triage-Wallet": SANDBOX_AGENT_WALLET };

  let server: Record<string, unknown>;
  switch (client) {
    case "cursor":
      server = { url: MCP_SERVER_URL, headers: authHeaders };
      break;
    case "claude-desktop": {
      // mcp-remote bridges stdio to the remote server; headers go in as
      // --header "Name:${VAR}" with the value in env, which avoids quoting issues.
      const args = ["-y", "mcp-remote", MCP_SERVER_URL];
      const env: Record<string, string> = {};
      if (auth === "api-key") {
        args.push("--header", "Authorization:${TRIAGE_AUTH_HEADER}");
        env.TRIAGE_AUTH_HEADER = "Bearer YOUR_TRIAGE_API_KEY";
      } else {
        args.push("--header", "X-Triage-Payment:x402", "--header", "X-Triage-Wallet:${TRIAGE_WALLET}");
        env.TRIAGE_WALLET = SANDBOX_AGENT_WALLET;
      }
      server = { command: "npx", args, env };
      break;
    }
    case "custom":
      server = { type: "http", url: MCP_SERVER_URL, headers: authHeaders };
      break;
  }
  return { mcpServers: { triage: server } };
}

export const MCP_TOOLS: { name: string; args: string; description: string }[] = [
  {
    name: "route_prompt",
    args: "prompt, policy?",
    description: "Classifies a prompt and answers it with the best model for your policy.",
  },
  {
    name: "check_crypto_trap",
    args: "input, kind?",
    description: "Checks a token, contract, approval or signature request for honeypot, phishing and rug-pull patterns.",
  },
  ...(LEADERBOARD_ENABLED
    ? [
        {
          name: "get_leaderboard_top",
          args: "category?, limit?",
          description: "Returns the top models from the Crypto Trap Leaderboard, overall or by trap category.",
        },
      ]
    : []),
];

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

export const KEY_PREFIX = "trg_sk_";
/** A whole key: the prefix and 32 hex characters. */
export const API_KEY_RE = /^trg_sk_[0-9a-f]{32}$/;
export const MAX_ACTIVE_KEYS = 5;
export const DEFAULT_SPEND_CAP = 5;
export const MAX_SPEND_CAP = 10_000;

export interface ApiKeyRecord extends KeyStack {
  id: string;
  name: string;
  /** Visible start of the key, e.g. "trg_sk_a1b2...". */
  prefix: string;
  /** Total the key may spend. It doesn't reset. */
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

export const createKeySchema = z.object({
  name: z
    .string({ error: "Give the key a name." })
    .trim()
    .min(1, "Give the key a name.")
    .max(40, "Keep the name to 40 characters or fewer.")
    .regex(/^[\w .\-]+$/, "Use letters, numbers, spaces, dots, dashes or underscores."),
  spendCapUsd: z
    .string()
    .trim()
    .min(1, "Set a spend cap.")
    .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount in dollars, like 5 or 99.50.")
    .transform(Number)
    .pipe(
      z
        .number()
        .min(1, "The cap must be at least $1.")
        .max(MAX_SPEND_CAP, `The cap can be at most $${MAX_SPEND_CAP.toLocaleString("en-US")}.`),
    ),
});

export function formatCap(usd: number): string {
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: usd % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
