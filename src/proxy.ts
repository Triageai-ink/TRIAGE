/**
 * Runs before every /api/v1 route and limits how often each IP address can
 * call it. Every answer says where the caller stands in X-RateLimit-Limit and
 * X-RateLimit-Remaining. Pages are not affected.
 */
import { NextResponse, type NextRequest } from "next/server";
import { apiError } from "@/lib/api";
import { openAiError } from "@/server/openai-errors";
import { countInMemory, countShared, type Count } from "@/server/counters";

export const config = { matcher: "/api/v1/:path*" };

const MINUTE_MS = 60_000;
/** Requests per minute per IP. The routes that run models are counted on their own. */
export const EXECUTE_LIMIT = 10;
export const DEFAULT_LIMIT = 60;
const CHAT_PATH = "/api/v1/chat/completions";
const ROUTER_LIMITS: Record<string, { name: string; limit: number }> = {
  "/api/v1/router/execute": { name: "execute", limit: EXECUTE_LIMIT },
  "/api/v1/router/simulate": { name: "simulate", limit: DEFAULT_LIMIT },
  "/api/v1/router/recommend": { name: "recommend", limit: DEFAULT_LIMIT },
  [CHAT_PATH]: { name: "chat", limit: DEFAULT_LIMIT },
};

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
  const own = req.method === "POST" ? ROUTER_LIMITS[routePath(req)] : undefined;
  const { name, limit } = own ?? { name: "api", limit: DEFAULT_LIMIT };
  const key = `rate:${name}:${clientIp(req)}`;

  let used: Count;
  try {
    used = await countShared(key, MINUTE_MS);
  } catch {
    // Keep the site up on this instance's own count; the daily cap still guards the credit.
    used = countInMemory(key, MINUTE_MS);
  }
  const headers = {
    "X-RateLimit-Limit": String(limit),
    "X-RateLimit-Remaining": String(Math.max(0, limit - used.count)),
  };
  if (used.count <= limit) return NextResponse.next({ headers });

  const seconds = Math.max(1, Math.ceil(used.resetMs / 1000));
  const message = `Too many requests: the limit is ${limit} per minute. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
  // OpenAI SDKs and browser apps need the gateway's own error format.
  const res = name === "chat" ? openAiError(429, "rate_limited", message) : apiError(429, "rate_limited", message);
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
  res.headers.set("Retry-After", String(seconds));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
