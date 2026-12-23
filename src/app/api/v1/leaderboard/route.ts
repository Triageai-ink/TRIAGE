/**
 * GET /api/v1/leaderboard
 *
 * Returns the Crypto Trap Leaderboard: dataset details plus every model.
 * Data comes from getLeaderboard() (src/server/leaderboard.ts), which the
 * /leaderboard page uses too. dataset.isSample says if it's sample data.
 *
 * Answers 404 unless NEXT_PUBLIC_ENABLE_LEADERBOARD is "true".
 */
import { NextResponse } from "next/server";
import { whenEnabled } from "@/lib/api";
import { LEADERBOARD_ENABLED } from "@/lib/features";
import { getLeaderboard } from "@/server/leaderboard";

async function get() {
  return NextResponse.json(await getLeaderboard(), {
    headers: {
      // Let browsers and Vercel's edge reuse the response for a minute.
      "Cache-Control": "public, max-age=60, s-maxage=60",
      // Public, read-only data: other sites and agents may fetch it.
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export const GET = whenEnabled(LEADERBOARD_ENABLED, get);
