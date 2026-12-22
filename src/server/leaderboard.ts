/**
 * The one source of leaderboard data, used by both the /leaderboard page and
 * GET /api/v1/leaderboard, so the page and the API always agree.
 *
 * SAMPLE DATA today (src/lib/mock-data.ts). When real evaluation results
 * exist, load them here (from a database or a published file) and both the
 * page and the API pick them up.
 */
import type { LeaderboardResponse } from "@/types/triage";
import { leaderboardDataset, leaderboardModels } from "@/lib/mock-data";

export async function getLeaderboard(): Promise<LeaderboardResponse> {
  return { dataset: leaderboardDataset, models: leaderboardModels };
}
