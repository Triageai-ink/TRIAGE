/**
 * Counts things over a period of time, for the rate limits and the daily cap.
 *
 * With a Redis REST store set up (Upstash; Vercel's marketplace adds the
 * variables for you) the counts are shared by every server instance. Without
 * one they live in this instance's memory: right for a single server, but on
 * Vercel each instance then counts on its own and restarts from zero.
 */
import { z } from "zod";

export interface Count {
  /** How many so far in this period, including this one. */
  count: number;
  /** Milliseconds until the count starts again from zero. */
  resetMs: number;
}

/* ------------------------------------------------------------------ */
/* Memory                                                              */
/* ------------------------------------------------------------------ */

const SWEEP_EVERY_MS = 60_000;
const entries = new Map<string, { count: number; resetAt: number }>();
let nextSweep = 0;

/** Adds one to `key`. The period starts at the first call and lasts `periodMs`. */
export function countInMemory(key: string, periodMs: number): Count {
  const now = Date.now();
  if (now >= nextSweep) {
    for (const [k, e] of entries) if (e.resetAt <= now) entries.delete(k);
    nextSweep = now + SWEEP_EVERY_MS;
  }
  let entry = entries.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + periodMs };
    entries.set(key, entry);
  }
  entry.count++;
  return { count: entry.count, resetMs: entry.resetAt - now };
}

/** For tests. */
export function resetCounters() {
  entries.clear();
  nextSweep = 0;
}

/* ------------------------------------------------------------------ */
/* Redis                                                               */
/* ------------------------------------------------------------------ */

const REDIS_TIMEOUT_MS = 2_000;
/** Replies to SET, INCR and PTTL, in that order. */
const redisReply = z.tuple([z.unknown(), z.object({ result: z.number() }), z.object({ result: z.number() })]);

function redisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

/**
 * Same as countInMemory, but shared between instances when Redis is set up.
 * Throws if Redis is set up and can't be used; the caller decides what's safe.
 */
export async function countShared(key: string, periodMs: number): Promise<Count> {
  const redis = redisConfig();
  if (!redis) return countInMemory(key, periodMs);

  const name = `triage:${key}`;
  try {
    const res = await fetch(`${redis.url}/multi-exec`, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["SET", name, 0, "PX", periodMs, "NX"],
        ["INCR", name],
        ["PTTL", name],
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error();
    const [, incr, ttl] = redisReply.parse(await res.json());
    return { count: incr.result, resetMs: Math.max(0, ttl.result) };
  } catch {
    // The original error is dropped on purpose: it could quote the URL or token.
    throw new Error("The shared counter store is unavailable.");
  }
}
