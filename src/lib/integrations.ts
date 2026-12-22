/**
 * Integrations Hub: endpoints, code snippets, MCP config and API-key helpers.
 *
 * SANDBOX: the hosts below use the reserved .example domain until TRIAGE is
 * deployed. Change them here and every snippet and config follows.
 */
import { z } from "zod";
import { LEADERBOARD_ENABLED } from "@/lib/features";

export const API_BASE_URL = "https://api.triage.example/v1";
export const MCP_SERVER_URL = "https://mcp.triage.example/mcp";
/** Router model id: lets TRIAGE pick the model per request. */
export const ROUTER_MODEL = "triage/auto";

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

/** OpenAI-compatible POST /v1/chat/completions call, optionally with X-Triage-Policy. */
export function quickstartSnippet(lang: QuickstartLang, policy: PolicyHeaderValue | null): string {
  switch (lang) {
    case "typescript":
      return `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.TRIAGE_API_KEY,
  baseURL: "${API_BASE_URL}",${policy ? `\n  defaultHeaders: { "X-Triage-Policy": "${policy}" },` : ""}
});

const completion = await client.chat.completions.create({
  model: "${ROUTER_MODEL}",
  messages: [{ role: "user", content: "${SAMPLE_PROMPT}" }],
});

console.log(completion.choices[0].message.content);
`;
    case "python":
      return `import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["TRIAGE_API_KEY"],
    base_url="${API_BASE_URL}",${policy ? `\n    default_headers={"X-Triage-Policy": "${policy}"},` : ""}
)

completion = client.chat.completions.create(
    model="${ROUTER_MODEL}",
    messages=[{"role": "user", "content": "${SAMPLE_PROMPT}"}],
)

print(completion.choices[0].message.content)
`;
    case "curl":
      return `curl ${API_BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $TRIAGE_API_KEY" \\
  -H "Content-Type: application/json" \\${policy ? `\n  -H "X-Triage-Policy: ${policy}" \\` : ""}
  -d '{
    "model": "${ROUTER_MODEL}",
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
    hint: "Settings → Developer → Edit Config. Connects through mcp-remote, so Node.js must be installed.",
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
/* API keys (simulated)                                                */
/* ------------------------------------------------------------------ */

export const KEY_PREFIX = "trg_sk_test_";
export const MAX_ACTIVE_KEYS = 5;
export const MAX_SPEND_CAP = 10_000;

export interface ApiKeyRecord {
  id: string;
  label: string;
  /** Visible start of the key, e.g. "trg_sk_test_9fQe". */
  prefix: string;
  /** Last four characters, for telling keys apart. */
  last4: string;
  monthlySpendCapUsd: number;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** Body of GET /api/v1/keys. */
export interface ListKeysResponse {
  keys: ApiKeyRecord[];
  activeCount: number;
  maxActiveKeys: number;
}

/** Body of POST /api/v1/keys. `secret` is shown this once and never again. */
export interface CreateKeyResponse {
  key: ApiKeyRecord;
  secret: string;
}

export const createKeySchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Give the key a label.")
    .max(40, "Keep the label to 40 characters or fewer.")
    .regex(/^[\w .\-]+$/, "Use letters, numbers, spaces, dots, dashes or underscores."),
  monthlySpendCapUsd: z
    .string()
    .trim()
    .min(1, "Set a monthly spend cap.")
    .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount in dollars, like 250 or 99.50.")
    .transform(Number)
    .pipe(
      z
        .number()
        .min(1, "The cap must be at least $1.")
        .max(MAX_SPEND_CAP, `The cap can be at most $${MAX_SPEND_CAP.toLocaleString("en-US")}.`),
    ),
});
export type CreateKeyInput = z.input<typeof createKeySchema>;

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** A random sandbox secret; generated in the browser and never sent anywhere. */
export function generateSecret(length = 32): string {
  // 248 is the largest multiple of 62 that fits in a byte: bytes at or above
  // it are discarded so every character is equally likely.
  let out = "";
  const bytes = new Uint8Array(length * 2);
  while (out.length < length) {
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < 248) out += BASE62[b % 62];
      if (out.length === length) break;
    }
  }
  return KEY_PREFIX + out;
}

export function maskKey(k: Pick<ApiKeyRecord, "prefix" | "last4">): string {
  return `${k.prefix}••••••••${k.last4}`;
}

export function formatCap(usd: number): string {
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: usd % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
