/**
 * The one place routes get storage from: `import { db } from "@/server/db"`.
 *
 * API keys, usage logs and payments live in Supabase when SUPABASE_URL and
 * SUPABASE_SERVICE_ROLE_KEY are set, and in server memory otherwise (tests and
 * local development). Everything else is still in memory.
 */
import { supabaseConfig } from "@/server/supabase";
import type { Database } from "./types";
import { createMemoryDatabase } from "./memory";
import { supabaseApiKeys, supabasePayments, supabaseUsageLogs } from "./supabase";

// Kept on globalThis so the data survives the dev server reloading files.
const g = globalThis as typeof globalThis & { __triageDb?: Database };
const memory = (g.__triageDb ??= createMemoryDatabase());

/** True when API keys survive a restart. */
export const isPersistent = () => supabaseConfig() !== null;

export const db: Database = {
  submissions: memory.submissions,
  rewards: memory.rewards,
  // Checked on every use, so settings are read at request time and not at build time.
  get apiKeys() {
    return isPersistent() ? supabaseApiKeys : memory.apiKeys;
  },
  get usageLogs() {
    return isPersistent() ? supabaseUsageLogs : memory.usageLogs;
  },
  get payments() {
    return isPersistent() ? supabasePayments : memory.payments;
  },
};

export type * from "./types";
