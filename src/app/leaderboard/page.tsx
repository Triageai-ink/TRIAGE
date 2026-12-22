import type { Metadata } from "next";
import { Suspense } from "react";
import PageShell from "@/components/PageShell";
import LeaderboardHeader from "@/components/leaderboard/LeaderboardHeader";
import Leaderboard from "@/components/leaderboard/Leaderboard";
import { getLeaderboard } from "@/server/leaderboard";

export const metadata: Metadata = {
  title: "Crypto Trap Leaderboard",
  description:
    "How well AI models catch honeypots, phishing approvals and rug-pull code, with false positives, cost and latency.",
};

export default async function LeaderboardPage() {
  // Same data as GET /api/v1/leaderboard
  const { dataset, models } = await getLeaderboard();
  return (
    <PageShell label="Crypto Trap Leaderboard">
      <LeaderboardHeader dataset={dataset} />
      {/* Reading the query string opts this part into client rendering */}
      <Suspense fallback={<div className="lb-panel lb-loading">Loading leaderboard…</div>}>
        <Leaderboard models={models} />
      </Suspense>
    </PageShell>
  );
}
