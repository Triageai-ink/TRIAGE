/**
 * GET /api/v1/health
 *
 * Returns { ok, liveAiConfigured }. liveAiConfigured only says whether the
 * server has an OpenRouter key; never return the key or any part of it.
 */
import { NextResponse } from "next/server";

/** Read the setting on every request, not once at build time. */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    // Trimmed like the execute route does, so a blank value counts as not set.
    { ok: true, liveAiConfigured: Boolean(process.env.OPENROUTER_API_KEY?.trim()) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
