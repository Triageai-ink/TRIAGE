/**
 * GET /api/v1/auth/nonce → { nonce, expiresAt }
 *
 * The one-time value a wallet signs to sign in. Good for five minutes.
 */
import { NextResponse } from "next/server";
import type { NonceResponse } from "@/lib/auth";
import { issueNonce } from "@/server/auth";

/** A new nonce every time, never one made at build time. */
export const dynamic = "force-dynamic";

export function GET() {
  const body: NonceResponse = issueNonce();
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
