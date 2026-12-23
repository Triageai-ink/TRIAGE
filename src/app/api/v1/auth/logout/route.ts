/** POST /api/v1/auth/logout: clears the session cookie. Harmless when signed out. */
import { NextResponse } from "next/server";
import type { SessionResponse } from "@/lib/auth";
import { setSessionCookie } from "@/server/auth";

export function POST() {
  const body: SessionResponse = { authenticated: false, address: null };
  const res = NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  setSessionCookie(res, null);
  return res;
}
