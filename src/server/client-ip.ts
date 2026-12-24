/**
 * The caller's IP address, for rate limits. Vercel sets these headers itself,
 * so callers can't fake them there. On any other host, put a reverse proxy in
 * front that does the same.
 */
export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
}
