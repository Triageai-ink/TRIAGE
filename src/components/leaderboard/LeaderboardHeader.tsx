import type { LeaderboardDataset } from "@/types/triage";
import FreshnessBadge from "./FreshnessBadge";

export default function LeaderboardHeader({ dataset }: { dataset: LeaderboardDataset }) {
  return (
    <header className="lb-header">
      <p className="page__eyebrow">Benchmark</p>
      <h1 className="page__title">Crypto Trap Leaderboard</h1>
      <p className="page__lede">
        How well AI models catch the traps that drain wallets: honeypot tokens, malicious
        approval requests and rug-pull contract code. Each model is scored on{" "}
        {dataset.totalCases.toLocaleString("en-US")} anonymised cases.
      </p>
      <FreshnessBadge
        version={dataset.version}
        lastEvaluatedAt={dataset.lastEvaluatedAt}
        isSample={dataset.isSample}
      />
    </header>
  );
}
