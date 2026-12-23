/**
 * Supabase implementation of the API-key and usage-log stores.
 *
 * triage_api_keys has no owner column, so a key's owner is part of its id: the
 * first 60 free bits of the UUID come from a hash of the owner id, the rest are
 * random. That lets a browser list and revoke its own keys and nobody else's.
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { ApiKeyRecord } from "@/lib/integrations";
import { StorageError, supabaseRequest } from "@/server/supabase";
import type { ApiKeyStore, NewApiKey, UsageLog, UsageLogStore } from "./types";

const KEYS = "triage_api_keys";
const LOGS = "triage_usage_logs";
/** Everything except key_hash, which never needs to be read back. */
const COLUMNS = "id,name,key_prefix,spend_cap_usd,spent_usd,request_count,revoked,created_at,last_used_at";
/** Tries at adding usage when other requests update the same key at once. */
const USAGE_ATTEMPTS = 8;

const keyRow = z.object({
  id: z.string(),
  name: z.string(),
  key_prefix: z.string(),
  // numeric columns can arrive as strings
  spend_cap_usd: z.coerce.number(),
  spent_usd: z.coerce.number(),
  request_count: z.coerce.number(),
  revoked: z.boolean(),
  created_at: z.string(),
  last_used_at: z.string().nullable(),
});

function toRecord(row: unknown): ApiKeyRecord {
  const parsed = keyRow.safeParse(row);
  if (!parsed.success) throw new StorageError(`${KEYS} row has an unexpected shape`);
  const r = parsed.data;
  return {
    id: r.id,
    name: r.name,
    prefix: r.key_prefix,
    spendCapUsd: r.spend_cap_usd,
    spentUsd: r.spent_usd,
    requestCount: r.request_count,
    revoked: r.revoked,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
  };
}

/** The owner's part of the id: "xxxxxxxx-xxxx-8xxx-" (UUID version 8, "custom"). */
function ownerPart(ownerId: string): string {
  const h = createHash("sha256").update(ownerId).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(12, 15)}-`;
}

function newKeyId(ownerId: string): string {
  const bytes = randomBytes(8);
  bytes[0] = (bytes[0] & 0x3f) | 0x80; // UUID variant
  const r = bytes.toString("hex");
  return `${ownerPart(ownerId)}${r.slice(0, 4)}-${r.slice(4)}`;
}

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const owns = (ownerId: string, keyId: string) => UUID_RE.test(keyId) && keyId.startsWith(ownerPart(ownerId));

export const supabaseApiKeys: ApiKeyStore = {
  async list(ownerId) {
    const part = ownerPart(ownerId);
    const rows = await supabaseRequest(KEYS, {
      query: [
        ["select", COLUMNS],
        ["id", `gte.${part}0000-000000000000`],
        ["id", `lte.${part}ffff-ffffffffffff`],
        ["order", "created_at.desc"],
      ],
    });
    return rows.map(toRecord);
  },

  async create(ownerId, key: NewApiKey) {
    const rows = await supabaseRequest(KEYS, {
      method: "POST",
      query: [["select", COLUMNS]],
      body: {
        id: newKeyId(ownerId),
        name: key.name,
        key_prefix: key.prefix,
        key_hash: key.hash,
        spend_cap_usd: key.spendCapUsd,
        spent_usd: 0,
        request_count: 0,
        revoked: false,
      },
      returnRows: true,
    });
    return toRecord(rows[0]);
  },

  async get(ownerId, keyId) {
    if (!owns(ownerId, keyId)) return null;
    const rows = await supabaseRequest(KEYS, { query: [["select", COLUMNS], ["id", `eq.${keyId}`]] });
    return rows.length ? toRecord(rows[0]) : null;
  },

  async revoke(ownerId, keyId) {
    if (!owns(ownerId, keyId)) return null;
    const rows = await supabaseRequest(KEYS, {
      method: "PATCH",
      query: [["select", COLUMNS], ["id", `eq.${keyId}`]],
      body: { revoked: true },
      returnRows: true,
    });
    return rows.length ? toRecord(rows[0]) : null;
  },

  async findByHash(hash) {
    const rows = await supabaseRequest(KEYS, { query: [["select", COLUMNS], ["key_hash", `eq.${hash}`], ["limit", "1"]] });
    return rows.length ? toRecord(rows[0]) : null;
  },

  /**
   * REST can't do "spent = spent + x", so this writes only if request_count
   * hasn't changed since it was read, and otherwise reads again. No usage is
   * lost when requests on one key finish together.
   */
  async addUsage(keyId, costUsd, at) {
    for (let i = 0; i < USAGE_ATTEMPTS; i++) {
      if (i) await new Promise((r) => setTimeout(r, Math.random() * 50 * i));
      const [row] = await supabaseRequest(KEYS, { query: [["select", COLUMNS], ["id", `eq.${keyId}`]] });
      if (!row) return;
      const now = toRecord(row);
      const updated = await supabaseRequest(KEYS, {
        method: "PATCH",
        query: [["select", "id"], ["id", `eq.${keyId}`], ["request_count", `eq.${now.requestCount}`]],
        body: { request_count: now.requestCount + 1, spent_usd: now.spentUsd + costUsd, last_used_at: at },
        returnRows: true,
      });
      if (updated.length) return;
    }
    throw new StorageError(`${KEYS} usage update kept colliding`);
  },
};

export const supabaseUsageLogs: UsageLogStore = {
  async add(log: UsageLog) {
    await supabaseRequest(LOGS, {
      method: "POST",
      body: {
        api_key_id: log.apiKeyId,
        requested_model: log.requestedModel,
        routed_model: log.routedModel,
        tier: log.tier,
        prompt_tokens: log.promptTokens,
        completion_tokens: log.completionTokens,
        estimated_cost_usd: log.estimatedCostUsd,
        status: log.status,
      },
    });
  },
};
