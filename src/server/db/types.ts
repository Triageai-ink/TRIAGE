/**
 * The storage contract every backend store must follow.
 *
 * Routes only talk to these interfaces (through `db` in ./index.ts), never to
 * a particular storage engine. ./memory.ts implements all of them in server
 * memory; ./supabase.ts implements API keys, usage logs and payments in
 * Postgres.
 */
import type { ScamTestSubmission, SubmissionStatus } from "@/types/triage";
import type { ApiKeyRecord } from "@/lib/integrations";
import type { PaymentRecord } from "@/lib/payments";
import type { KeyStack } from "@/lib/smart-router";

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

export interface NewApiKey extends KeyStack {
  /** A UUID, so a payment can name its key before the key exists. */
  id: string;
  name: string;
  /** Visible start of the key, e.g. "trg_sk_a1b2...". */
  prefix: string;
  /** SHA-256 of the full key. The key itself is never stored. */
  hash: string;
  spendCapUsd: number;
}

/**
 * `wallet` is whoever owns the key: the lowercase address of a signed-in wallet,
 * or "anon_…" for a browser that made a free key without one (src/server/auth.ts).
 */
export interface ApiKeyStore {
  /** Every key the wallet has, newest first, revoked ones included. */
  list(wallet: string): Promise<ApiKeyRecord[]>;
  /** Throws if a key with this id exists. */
  create(wallet: string, key: NewApiKey): Promise<ApiKeyRecord>;
  get(wallet: string, keyId: string): Promise<ApiKeyRecord | null>;
  /** Saves how the key picks its models. Returns null if the wallet has no such key. */
  updateStack(wallet: string, keyId: string, stack: KeyStack): Promise<ApiKeyRecord | null>;
  /** Marks the key revoked. Returns null if the wallet has no such key. */
  revoke(wallet: string, keyId: string): Promise<ApiKeyRecord | null>;
  /** For the gateway: whichever wallet's key has this hash, revoked or not. */
  findByHash(hash: string): Promise<ApiKeyRecord | null>;
  /** Counts one request and adds its cost, safely if several finish at once. */
  addUsage(keyId: string, costUsd: number, at: string): Promise<void>;
}

/* ------------------------------------------------------------------ */
/* Gateway usage logs                                                  */
/* ------------------------------------------------------------------ */

/** Metadata only. Never add a field for prompt or response text. */
export interface UsageLog {
  apiKeyId: string;
  requestedModel: string;
  routedModel: string;
  tier: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  status: "success" | "error";
}

export interface UsageLogStore {
  add(log: UsageLog): Promise<void>;
}

/* ------------------------------------------------------------------ */
/* USDC payments                                                       */
/* ------------------------------------------------------------------ */

/** Only for payments already checked on-chain. */
export interface PaymentStore {
  /** `txHash` is lowercase. */
  findByTx(txHash: string): Promise<PaymentRecord | null>;
  /** Throws if the transaction is already saved. */
  create(payment: PaymentRecord): Promise<PaymentRecord>;
}

/* ------------------------------------------------------------------ */
/* Scam-test bounty submissions                                        */
/* ------------------------------------------------------------------ */

/** Everything but the fields the store assigns (id). */
export type NewSubmission = Omit<ScamTestSubmission, "id">;

export interface SubmissionFilter {
  /** Wallet address, compared case-insensitively. */
  submittedBy?: string;
  status?: SubmissionStatus;
}

export type ClaimResult =
  | { ok: true; submission: ScamTestSubmission }
  | { ok: false; reason: "not_found" | "not_verified" | "not_submitter"; submission?: ScamTestSubmission };

export interface SubmissionStore {
  /** Matching submissions, newest first. */
  list(filter?: SubmissionFilter): Promise<ScamTestSubmission[]>;
  get(id: string): Promise<ScamTestSubmission | null>;
  /** Saves a new submission and gives it the next id (ST-0157, ST-0158, …). */
  create(input: NewSubmission): Promise<ScamTestSubmission>;
  /**
   * verified → claimed, in one step, so a reward can't be claimed twice.
   * If the row has a submitter, only that wallet may claim it.
   */
  claim(id: string, claimant: string): Promise<ClaimResult>;
}

/* ------------------------------------------------------------------ */
/* Claimed $TRIAGE rewards                                             */
/* ------------------------------------------------------------------ */

export interface RewardStore {
  /** Total $TRIAGE credited to a wallet from claimed bounties. */
  creditedTo(address: string): Promise<number>;
  credit(address: string, amount: number): Promise<void>;
}

export interface Database {
  apiKeys: ApiKeyStore;
  usageLogs: UsageLogStore;
  payments: PaymentStore;
  submissions: SubmissionStore;
  rewards: RewardStore;
}
