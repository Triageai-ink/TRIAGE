/**
 * Runs before every /api/v1 route and limits how often each IP address can
 * call it. Pages are not affected.
 */
import { NextResponse, type NextRequest } from "next/server";
import { apiError } from "@/lib/api";
import { countInMemory, countShared, type Count } from "@/server/counters";

export const config = { matcher: "/api/v1/:path*" };

const MINUTE_MS = 60_000;
const EXECUTE_PATH = "/api/v1/router/execute";
/** Requests per minute per IP. */
export const EXECUTE_LIMIT = 10;
export const DEFAULT_LIMIT = 60;

/**
 * Vercel sets these headers itself, so callers can't fake them there. On any
 * other host, put a reverse proxy in front that does the same.
 */
function clientIp(req: NextRequest): string {
  return req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
}

/** The path as the router sees it, so "/router/%65xecute" can't dodge the stricter limit. */
function routePath(req: NextRequest): string {
  const path = req.nextUrl.pathname;
  try {
    return decodeURIComponent(path).replace(/\/+$/, "");
  } catch {
    return path;
  }
}

export async function proxy(req: NextRequest) {
  const isExecute = req.method === "POST" && routePath(req) === EXECUTE_PATH;
  const limit = isExecute ? EXECUTE_LIMIT : DEFAULT_LIMIT;
  const key = `rate:${isExecute ? "execute" : "api"}:${clientIp(req)}`;

  let used: Count;
  try {
    used = await countShared(key, MINUTE_MS);
  } catch {
    // Keep the site up on this instance's own count; the daily cap still guards the credit.
    used = countInMemory(key, MINUTE_MS);
  }
  if (used.count <= limit) return NextResponse.next();

  const seconds = Math.max(1, Math.ceil(used.resetMs / 1000));
  const res = apiError(
    429,
    "rate_limited",
    `Too many requests: the limit is ${limit} per minute. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
  );
  res.headers.set("Retry-After", String(seconds));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
