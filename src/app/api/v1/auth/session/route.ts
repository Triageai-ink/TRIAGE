/** GET /api/v1/auth/session → { authenticated, address }: the wallet that is signed in, if any. */
import { NextResponse } from "next/server";
import type { SessionResponse } from "@/lib/auth";
import { sessionWallet } from "@/server/auth";

export function GET(req: Request) {
  const address = sessionWallet(req);
  const body: SessionResponse = { authenticated: address !== null, address };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
