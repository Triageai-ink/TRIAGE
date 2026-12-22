"use client";

import { useState } from "react";
import type { ScamTestSubmission } from "@/types/triage";
import { scamSubmissions } from "@/lib/mock-data";
import { simulatedBalance, tierForBalance } from "@/lib/token";
import { useWallet } from "@/components/wallet/useWallet";
import WalletStatusCard from "./WalletStatusCard";
import DiscountCalculator from "./DiscountCalculator";
import ScamTestForm from "./ScamTestForm";
import SubmissionsTable from "./SubmissionsTable";

export default function TokenHub() {
  const wallet = useWallet();
  const [submissions, setSubmissions] = useState<ScamTestSubmission[]>(scamSubmissions);
  // Claimed rewards, credited to the wallet that claimed them (sandbox only)
  const [credited, setCredited] = useState<Record<string, number>>({});
  const [justAdded, setJustAdded] = useState<string | null>(null);

  const key = wallet.address?.toLowerCase();
  const balance = wallet.address
    ? simulatedBalance(wallet.address, wallet.isDemo) + (key ? credited[key] ?? 0 : 0)
    : null;
  const tier = balance === null ? null : tierForBalance(balance);

  const addSubmission = (s: ScamTestSubmission) => {
    setSubmissions((list) => [s, ...list]);
    setJustAdded(s.id);
  };

  const claim = (id: string) => {
    const row = submissions.find((s) => s.id === id);
    if (!row || row.status !== "verified" || !key) return;
    setSubmissions((list) => list.map((s) => (s.id === id ? { ...s, status: "claimed" } : s)));
    setCredited((c) => ({ ...c, [key]: (c[key] ?? 0) + row.rewardTriage }));
  };

  return (
    <div className="tk">
      <div className="tk-grid">
        <WalletStatusCard balance={balance} tier={tier} />
        <DiscountCalculator walletTier={tier} />
      </div>
      <ScamTestForm submissions={submissions} onSubmit={addSubmission} />
      <SubmissionsTable submissions={submissions} onClaim={claim} highlightId={justAdded} />
      <p className="rt-footnote">
        Sandbox: $TRIAGE isn’t live yet. Balances, tiers, submissions and claims are simulated in your
        browser and reset when you reload. Step 6 connects them to <code>/api/v1/token/tier</code> and{" "}
        <code>/api/v1/bounties/submissions</code>.
      </p>
    </div>
  );
}
