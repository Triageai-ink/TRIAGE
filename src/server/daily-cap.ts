/**
 * Site-wide daily limit on requests answered with the server's OpenRouter key,
 * so nobody can drain its credit. Requests on a user's own key never count.
 */
import { countShared, type Count } from "@/server/counters";

export const DEFAULT_DAILY_CAP = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

/** DAILY_LIVE_REQUEST_CAP, or the default if it's missing or not a whole number. 0 turns hosted calls off. */
export function dailyCap(): number {
  const raw = process.env.DAILY_LIVE_REQUEST_CAP?.trim();
  return raw && /^\d+$/.test(raw) ? Number(raw) : DEFAULT_DAILY_CAP;
}

export class DailyCapError extends Error {
  constructor(
    /** "reached": today's limit is used up. "unavailable": it couldn't be checked. */
    readonly kind: "reached" | "unavailable",
    readonly retryAfterSeconds: number,
  ) {
    super(kind);
    this.name = "DailyCapError";
  }
}

/** Counts one hosted request, or throws DailyCapError if it mustn't run. Days change at midnight UTC. */
export async function countHostedRequest(): Promise<void> {
  const now = Date.now();
  const msLeftToday = DAY_MS - (now % DAY_MS);
  const today = new Date(now).toISOString().slice(0, 10);

  let used: Count;
  try {
    used = await countShared(`hosted-requests:${today}`, msLeftToday);
  } catch (err) {
    // Refuse rather than spend credit without a working limit.
    console.error("Hosted request refused:", err instanceof Error ? err.message : "unknown error");
    throw new DailyCapError("unavailable", 60);
  }
  if (used.count > dailyCap()) throw new DailyCapError("reached", Math.ceil(msLeftToday / 1000));
}
