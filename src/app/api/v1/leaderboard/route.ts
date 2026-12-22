/**
 * GET /api/v1/leaderboard
 *
 * Returns the Crypto Trap Leaderboard: dataset details plus every model.
 * Data comes from getLeaderboard() (src/server/leaderboard.ts), which the
 * /leaderboard page uses too. dataset.isSample says if it's sample data.
 */
import { NextResponse } from "next/server";
import { getLeaderboard } from "@/server/leaderboard";

export async function GET() {
  return NextResponse.json(await getLeaderboard(), {
    headers: {
      // Let browsers and Vercel's edge reuse the response for a minute.
      "Cache-Control": "public, max-age=60, s-maxage=60",
      // Public, read-only data: other sites and agents may fetch it.
      "Access-Control-Allow-Origin": "*",
    },
  });
}
