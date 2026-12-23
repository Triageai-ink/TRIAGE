/**
 * In-memory implementation of the storage contract in ./types.ts.
 *
 * Data lives in the server's memory, so it resets whenever the server
 * restarts or redeploys, and separate server instances don't share it. API
 * keys and usage logs move to Supabase once it is configured.
 *
 * Every value is copied on the way in and out, so callers can't change
 * stored data by accident (a real database behaves the same way).
 */
import type { ScamTestSubmission } from "@/types/triage";
import type { ApiKeyRecord } from "@/lib/integrations";
import type { PaymentRecord } from "@/lib/payments";
import type { KeyStack } from "@/lib/smart-router";
import { scamSubmissions } from "@/lib/mock-data";
import type {
  ApiKeyStore,
  ClaimResult,
  Database,
  NewApiKey,
  NewSubmission,
  PaymentStore,
  RewardStore,
  SubmissionFilter,
  SubmissionStore,
  UsageLogStore,
} from "./types";

const copy = <T>(v: T): T => structuredClone(v);
const lower = (s: string) => s.toLowerCase();
const newestFirst = <T extends { createdAt?: string; submittedAt?: string }>(a: T, b: T) =>
  (b.createdAt ?? b.submittedAt ?? "").localeCompare(a.createdAt ?? a.submittedAt ?? "");

/* ------------------------------------------------------------------ */

class MemoryApiKeyStore implements ApiKeyStore {
  /** keyId → stored key, oldest first */
  private rows = new Map<string, { wallet: string; hash: string; record: ApiKeyRecord }>();

  private owned(wallet: string, keyId: string) {
    const row = this.rows.get(keyId);
    return row?.wallet === wallet ? row : undefined;
  }

  async list(wallet: string): Promise<ApiKeyRecord[]> {
    return [...this.rows.values()].filter((r) => r.wallet === wallet).reverse().map((r) => copy(r.record));
  }

  async create(wallet: string, { hash, ...key }: NewApiKey): Promise<ApiKeyRecord> {
    if (this.rows.has(key.id)) throw new Error("A key with this id exists.");
    const record: ApiKeyRecord = {
      ...copy(key),
      spentUsd: 0,
      requestCount: 0,
      revoked: false,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    this.rows.set(record.id, { wallet, hash, record });
    return copy(record);
  }

  async get(wallet: string, keyId: string): Promise<ApiKeyRecord | null> {
    const row = this.owned(wallet, keyId);
    return row ? copy(row.record) : null;
  }

  async updateStack(wallet: string, keyId: string, stack: KeyStack): Promise<ApiKeyRecord | null> {
    const row = this.owned(wallet, keyId);
    if (!row) return null;
    Object.assign(row.record, copy(stack));
    return copy(row.record);
  }

  async revoke(wallet: string, keyId: string): Promise<ApiKeyRecord | null> {
    const row = this.owned(wallet, keyId);
    if (!row) return null;
    row.record.revoked = true;
    return copy(row.record);
  }

  async findByHash(hash: string): Promise<ApiKeyRecord | null> {
    const row = [...this.rows.values()].find((r) => r.hash === hash);
    return row ? copy(row.record) : null;
  }

  async addUsage(keyId: string, costUsd: number, at: string): Promise<void> {
    const row = this.rows.get(keyId);
    if (!row) return;
    row.record.requestCount++;
    row.record.spentUsd += costUsd;
    row.record.lastUsedAt = at;
  }
}

/** Usage logs are only worth keeping in a real database. */
const noUsageLogs: UsageLogStore = { add: async () => {} };

class MemoryPaymentStore implements PaymentStore {
  private rows = new Map<string, PaymentRecord>();

  async findByTx(txHash: string): Promise<PaymentRecord | null> {
    const row = this.rows.get(txHash);
    return row ? copy(row) : null;
  }

  async create(payment: PaymentRecord): Promise<PaymentRecord> {
    if (this.rows.has(payment.txHash)) throw new Error("This transaction is already saved.");
    this.rows.set(payment.txHash, copy(payment));
    return copy(payment);
  }
}

/* ------------------------------------------------------------------ */

class MemorySubmissionStore implements SubmissionStore {
  private rows = new Map<string, ScamTestSubmission>();

  constructor(seed: ScamTestSubmission[]) {
    for (const s of seed) this.rows.set(s.id, copy(s));
  }

  async list(filter: SubmissionFilter = {}): Promise<ScamTestSubmission[]> {
    const by = filter.submittedBy && lower(filter.submittedBy);
    return [...this.rows.values()]
      .filter((s) => (!by || (s.submittedBy && lower(s.submittedBy) === by)) && (!filter.status || s.status === filter.status))
      .map(copy)
      .sort(newestFirst);
  }

  async get(id: string): Promise<ScamTestSubmission | null> {
    const s = this.rows.get(id.toUpperCase());
    return s ? copy(s) : null;
  }

  async create(input: NewSubmission): Promise<ScamTestSubmission> {
    const max = Math.max(0, ...[...this.rows.keys()].map((id) => Number(id.replace(/\D/g, "")) || 0));
    const row: ScamTestSubmission = { id: `ST-${String(max + 1).padStart(4, "0")}`, ...copy(input) };
    this.rows.set(row.id, row);
    return copy(row);
  }

  async claim(id: string, claimant: string): Promise<ClaimResult> {
    const s = this.rows.get(id.toUpperCase());
    if (!s) return { ok: false, reason: "not_found" };
    if (s.status !== "verified") return { ok: false, reason: "not_verified", submission: copy(s) };
    if (s.submittedBy && lower(s.submittedBy) !== lower(claimant)) {
      return { ok: false, reason: "not_submitter", submission: copy(s) };
    }
    s.status = "claimed";
    return { ok: true, submission: copy(s) };
  }
}

/* ------------------------------------------------------------------ */

class MemoryRewardStore implements RewardStore {
  private credits = new Map<string, number>();

  async creditedTo(address: string): Promise<number> {
    return this.credits.get(lower(address)) ?? 0;
  }

  async credit(address: string, amount: number): Promise<void> {
    this.credits.set(lower(address), (this.credits.get(lower(address)) ?? 0) + amount);
  }
}

/* ------------------------------------------------------------------ */

export function createMemoryDatabase(): Database {
  return {
    apiKeys: new MemoryApiKeyStore(),
    usageLogs: noUsageLogs,
    payments: new MemoryPaymentStore(),
    submissions: new MemorySubmissionStore(scamSubmissions),
    rewards: new MemoryRewardStore(),
  };
}
