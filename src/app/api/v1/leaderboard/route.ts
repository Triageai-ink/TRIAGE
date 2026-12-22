/**
 * GET /api/v1/leaderboard
 *
 * Returns the Crypto Trap Leaderboard: dataset details plus every model.
 * SAMPLE DATA: served from src/lib/mock-data.ts until real evaluation
 * results replace it; dataset.isSample says which one you're getting.
 */
import { NextResponse } from "next/server";
import type { LeaderboardResponse } from "@/types/triage";
import { leaderboardDataset, leaderboardModels } from "@/lib/mock-data";

export function GET() {
  const body: LeaderboardResponse = {
    dataset: leaderboardDataset,
    models: leaderboardModels,
  };
  return NextResponse.json(body, {
    headers: {
      // Let browsers and Vercel's edge reuse the response for a minute.
      "Cache-Control": "public, max-age=60, s-maxage=60",
      // Public, read-only data: other sites and agents may fetch it.
      "Access-Control-Allow-Origin": "*",
    },
  });
}
