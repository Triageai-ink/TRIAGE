/**
 * The one place routes get storage from: `import { db } from "@/server/db"`.
 *
 * To move to a real database later, write e.g. ./postgres.ts implementing
 * `Database` from ./types.ts and return it here. No route needs to change.
 */
import type { Database } from "./types";
import { createMemoryDatabase } from "./memory";

// Kept on globalThis so the data survives the dev server reloading files.
const g = globalThis as typeof globalThis & { __triageDb?: Database };

export const db: Database = (g.__triageDb ??= createMemoryDatabase());

export type * from "./types";
