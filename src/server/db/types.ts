/**
 * The storage contract every backend store must follow.
 *
 * Routes only talk to these interfaces (through `db` in ./index.ts), never to
 * a particular storage engine. Today ./memory.ts implements them in server
 * memory; a Postgres (or other) version just needs to implement the same
 * methods. Every method is async so a real database fits without changes.
 */
import type { ScamTestSubmission, SubmissionStatus } from "@/types/triage";
import type { ApiKeyRecord } from "@/lib/integrations";

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */

export interface NewApiKey {
  record: ApiKeyRecord;
  /** SHA-256 of the full secret. The secret itself is never stored. */
  secretHash: string;
}

export interface ApiKeyStore {
  /** Every key the owner has, newest first, revoked ones included. */
  list(ownerId: string): Promise<ApiKeyRecord[]>;
  create(ownerId: string, key: NewApiKey): Promise<ApiKeyRecord>;
  get(ownerId: string, keyId: string): Promise<ApiKeyRecord | null>;
  /** Marks the key revoked. Returns null if the owner has no such key. */
  revoke(ownerId: string, keyId: string, at: string): Promise<ApiKeyRecord | null>;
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
  submissions: SubmissionStore;
  rewards: RewardStore;
}
