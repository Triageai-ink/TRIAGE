/**
 * Supabase implementation of the API-key, usage-log and payment stores.
 *
 * Every key belongs to the wallet in its owner_wallet column (lowercase), or to
 * a browser ("anon_…") if it was made without one, and every query made for an
 * owner filters on it. The column is added by
 * supabase/migrations/20261223000000_api_key_owner_wallet.sql, and the ones for
 * a key's model stack by 20261223120000_api_key_model_stack.sql.
 */
import { z } from "zod";
import type { ApiKeyRecord } from "@/lib/integrations";
import type { PaymentRecord } from "@/lib/payments";
import { filtersSchema, jobSchema, routingModeSchema, type KeyStack } from "@/lib/smart-router";
import { StorageError, supabaseRequest } from "@/server/supabase";
import type { ApiKeyStore, NewApiKey, PaymentStore, UsageLog, UsageLogStore } from "./types";

const KEYS = "triage_api_keys";
const LOGS = "triage_usage_logs";
const PAYMENTS = "triage_payments";
/** Everything except key_hash, which never needs to be read back. */
const COLUMNS = "id,name,key_prefix,spend_cap_usd,spent_usd,request_count,revoked,created_at,last_used_at,job,filters,routing_mode,selected_models";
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
  // Empty on keys made before these existed. An odd value mustn't lock the user out of their key.
  job: z.string().nullish().catch(null),
  filters: filtersSchema.catch([]),
  routing_mode: routingModeSchema.catch("auto"),
  selected_models: z.array(z.string()).catch([]),
});

/** A described job is kept in the same column, as "custom:making video edits". */
const CUSTOM = "custom:";

function stackColumns({ job, customPrompt, filters, routingMode, selectedModels }: KeyStack) {
  return {
    job: job === "custom" ? `${CUSTOM}${customPrompt ?? ""}` : job,
    filters,
    routing_mode: routingMode,
    selected_models: selectedModels,
  };
}

function readJob(column: string | null | undefined): Pick<KeyStack, "job" | "customPrompt"> {
  if (column?.startsWith(CUSTOM)) return { job: "custom", customPrompt: column.slice(CUSTOM.length) || null };
  return { job: jobSchema.safeParse(column).data ?? null, customPrompt: null };
}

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
    ...readJob(r.job),
    filters: r.filters,
    routingMode: r.routing_mode,
    selectedModels: r.selected_models,
  };
}

/** Anything else would make Postgres refuse the query. */
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const supabaseApiKeys: ApiKeyStore = {
  async list(wallet) {
    const rows = await supabaseRequest(KEYS, {
      query: [
        ["select", COLUMNS],
        ["owner_wallet", `eq.${wallet}`],
        ["order", "created_at.desc"],
      ],
    });
    return rows.map(toRecord);
  },

  async create(wallet, key: NewApiKey) {
    const rows = await supabaseRequest(KEYS, {
      method: "POST",
      query: [["select", COLUMNS]],
      body: {
        id: key.id,
        owner_wallet: wallet,
        name: key.name,
        key_prefix: key.prefix,
        key_hash: key.hash,
        spend_cap_usd: key.spendCapUsd,
        spent_usd: 0,
        request_count: 0,
        revoked: false,
        ...stackColumns(key),
      },
      returnRows: true,
    });
    return toRecord(rows[0]);
  },

  async get(wallet, keyId) {
    if (!UUID_RE.test(keyId)) return null;
    const rows = await supabaseRequest(KEYS, { query: [["select", COLUMNS], ["id", `eq.${keyId}`], ["owner_wallet", `eq.${wallet}`]] });
    return rows.length ? toRecord(rows[0]) : null;
  },

  async updateStack(wallet, keyId, stack) {
    if (!UUID_RE.test(keyId)) return null;
    const rows = await supabaseRequest(KEYS, {
      method: "PATCH",
      query: [["select", COLUMNS], ["id", `eq.${keyId}`], ["owner_wallet", `eq.${wallet}`]],
      body: stackColumns(stack),
      returnRows: true,
    });
    return rows.length ? toRecord(rows[0]) : null;
  },

  async revoke(wallet, keyId) {
    if (!UUID_RE.test(keyId)) return null;
    const rows = await supabaseRequest(KEYS, {
      method: "PATCH",
      query: [["select", COLUMNS], ["id", `eq.${keyId}`], ["owner_wallet", `eq.${wallet}`]],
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

const PAYMENT_COLUMNS = "owner_wallet,api_key_id,credit_usd,fee_usd,total_usdc,tx_hash,chain,status";
const paymentRow = z.object({
  owner_wallet: z.string(),
  api_key_id: z.string(),
  credit_usd: z.coerce.number(),
  fee_usd: z.coerce.number(),
  total_usdc: z.coerce.number(),
  tx_hash: z.string(),
  chain: z.string(),
  status: z.string(),
});

function toPayment(row: unknown): PaymentRecord {
  const parsed = paymentRow.safeParse(row);
  if (!parsed.success) throw new StorageError(`${PAYMENTS} row has an unexpected shape`);
  const r = parsed.data;
  return {
    ownerWallet: r.owner_wallet,
    apiKeyId: r.api_key_id,
    creditUsd: r.credit_usd,
    feeUsd: r.fee_usd,
    totalUsdc: r.total_usdc,
    txHash: r.tx_hash,
    chain: r.chain,
    status: r.status,
  };
}

export const supabasePayments: PaymentStore = {
  async findByTx(txHash) {
    const rows = await supabaseRequest(PAYMENTS, { query: [["select", PAYMENT_COLUMNS], ["tx_hash", `eq.${txHash}`], ["limit", "1"]] });
    return rows.length ? toPayment(rows[0]) : null;
  },

  async create(p) {
    const rows = await supabaseRequest(PAYMENTS, {
      method: "POST",
      query: [["select", PAYMENT_COLUMNS]],
      body: {
        owner_wallet: p.ownerWallet,
        api_key_id: p.apiKeyId,
        credit_usd: p.creditUsd,
        fee_usd: p.feeUsd,
        total_usdc: p.totalUsdc,
        tx_hash: p.txHash,
        chain: p.chain,
        status: p.status,
      },
      returnRows: true,
    });
    return toPayment(rows[0]);
  },
};
