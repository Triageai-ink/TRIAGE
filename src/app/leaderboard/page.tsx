import type { Metadata } from "next";
import { Suspense } from "react";
import PageShell from "@/components/PageShell";
import LeaderboardHeader from "@/components/leaderboard/LeaderboardHeader";
import Leaderboard from "@/components/leaderboard/Leaderboard";
import { leaderboardDataset, leaderboardModels } from "@/lib/mock-data";

export const metadata: Metadata = {
  title: "Crypto Trap Leaderboard",
  description:
    "How well AI models catch honeypots, phishing approvals and rug-pull code, with false positives, cost and latency.",
};

export default function LeaderboardPage() {
  return (
    <PageShell label="Crypto Trap Leaderboard">
      <LeaderboardHeader dataset={leaderboardDataset} />
      {/* Reading the query string opts this part into client rendering */}
      <Suspense fallback={<div className="lb-panel lb-loading">Loading leaderboard…</div>}>
        <Leaderboard models={leaderboardModels} />
      </Suspense>
    </PageShell>
  );
}
