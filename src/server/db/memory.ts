/**
 * In-memory implementation of the storage contract in ./types.ts.
 *
 * SANDBOX: data lives in the server's memory, so it resets whenever the
 * server restarts or redeploys, and separate server instances don't share
 * it. Good for building and testing; swap in a real database before launch.
 *
 * Every value is copied on the way in and out, so callers can't change
 * stored data by accident (a real database behaves the same way).
 */
import type { ScamTestSubmission } from "@/types/triage";
import type { ApiKeyRecord } from "@/lib/integrations";
import { sampleApiKeys, scamSubmissions } from "@/lib/mock-data";
import type {
  ApiKeyStore,
  ClaimResult,
  Database,
  NewApiKey,
  NewSubmission,
  RewardStore,
  SubmissionFilter,
  SubmissionStore,
} from "./types";

const copy = <T>(v: T): T => structuredClone(v);
const lower = (s: string) => s.toLowerCase();
const newestFirst = <T extends { createdAt?: string; submittedAt?: string }>(a: T, b: T) =>
  (b.createdAt ?? b.submittedAt ?? "").localeCompare(a.createdAt ?? a.submittedAt ?? "");

/* ------------------------------------------------------------------ */

class MemoryApiKeyStore implements ApiKeyStore {
  /** ownerId → keyId → stored key */
  private byOwner = new Map<string, Map<string, NewApiKey>>();

  /** A new owner starts with the two sample keys (no secret, so unusable). */
  private keysOf(ownerId: string) {
    let m = this.byOwner.get(ownerId);
    if (!m) {
      // Stored in reverse so list() (newest stored first) shows them in their sample order.
      const seeds = sampleApiKeys(Date.now()).reverse();
      m = new Map(seeds.map((record) => [record.id, { record, secretHash: "" }]));
      this.byOwner.set(ownerId, m);
    }
    return m;
  }

  /** Newest created first; the sample keys keep their own order at the end. */
  async list(ownerId: string): Promise<ApiKeyRecord[]> {
    return [...this.keysOf(ownerId).values()].reverse().map((k) => copy(k.record));
  }

  async create(ownerId: string, key: NewApiKey): Promise<ApiKeyRecord> {
    this.keysOf(ownerId).set(key.record.id, copy(key));
    return copy(key.record);
  }

  async get(ownerId: string, keyId: string): Promise<ApiKeyRecord | null> {
    const k = this.keysOf(ownerId).get(keyId);
    return k ? copy(k.record) : null;
  }

  async revoke(ownerId: string, keyId: string, at: string): Promise<ApiKeyRecord | null> {
    const k = this.keysOf(ownerId).get(keyId);
    if (!k) return null;
    k.record.revokedAt ??= at;
    return copy(k.record);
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
    submissions: new MemorySubmissionStore(scamSubmissions),
    rewards: new MemoryRewardStore(),
  };
}
