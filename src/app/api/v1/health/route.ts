/**
 * GET /api/v1/health
 *
 * Returns { ok, liveAiConfigured, databaseConfigured }: whether the server has
 * an OpenRouter key and Supabase settings. Never return any part of the values.
 */
import { NextResponse } from "next/server";
import { supabaseConfig } from "@/server/supabase";

/** Read the setting on every request, not once at build time. */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    // Trimmed like the other routes do, so a blank value counts as not set.
    {
      ok: true,
      liveAiConfigured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      databaseConfigured: Boolean(supabaseConfig()),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
