"use client";

import { useCallback, useEffect, useState } from "react";
import type { ScamTestSubmission } from "@/types/triage";
import { scamSubmissions } from "@/lib/mock-data";
import { simulatedBalance, tierForBalance } from "@/lib/token";
import {
  claimSubmission,
  createSubmission,
  getTokenTier,
  listSubmissions,
  type NewSubmissionBody,
} from "@/lib/api-client";
import { useWallet } from "@/components/wallet/useWallet";
import WalletStatusCard from "./WalletStatusCard";
import DiscountCalculator from "./DiscountCalculator";
import ScamTestForm from "./ScamTestForm";
import SubmissionsTable from "./SubmissionsTable";

export default function TokenHub() {
  const wallet = useWallet();
  // The sample rows show at once; the server's list replaces them on load.
  const [submissions, setSubmissions] = useState<ScamTestSubmission[]>(scamSubmissions);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  /** Balance from GET /api/v1/token/tier (includes claimed rewards), per wallet. */
  const [serverBalance, setServerBalance] = useState<{ address: string; balance: number } | null>(null);

  const key = wallet.address?.toLowerCase();

  const refreshSubmissions = useCallback(() => {
    listSubmissions()
      .then((r) => setSubmissions(r.submissions))
      .catch((err) => console.warn("Couldn't load submissions from the server.", err));
  }, []);
  useEffect(refreshSubmissions, [refreshSubmissions]);

  const refreshBalance = useCallback((address: string) => {
    getTokenTier(address)
      .then((r) => setServerBalance({ address: r.address.toLowerCase(), balance: r.balance }))
      .catch((err) => console.warn("Couldn't load the wallet's tier from the server.", err));
  }, []);
  useEffect(() => {
    if (wallet.address) refreshBalance(wallet.address);
  }, [wallet.address, refreshBalance]);

  // Until the server answers, show the same sandbox balance it will start from.
  const balance = wallet.address
    ? serverBalance && serverBalance.address === key
      ? serverBalance.balance
      : simulatedBalance(wallet.address, wallet.isDemo)
    : null;
  const tier = balance === null ? null : tierForBalance(balance);

  const addSubmission = async (body: NewSubmissionBody) => {
    const s = await createSubmission(body);
    setSubmissions((list) => [s, ...list.filter((x) => x.id !== s.id)]);
    setJustAdded(s.id);
    return s;
  };

  const claim = async (id: string) => {
    if (!wallet.address) return;
    try {
      const r = await claimSubmission(id, wallet.address);
      setSubmissions((list) => list.map((s) => (s.id === id ? r.submission : s)));
    } catch (err) {
      refreshSubmissions(); // e.g. it was already claimed: show the row as it is now
      throw err;
    } finally {
      refreshBalance(wallet.address);
    }
  };

  return (
    <div className="tk">
      <div className="tk-grid">
        <WalletStatusCard balance={balance} tier={tier} />
        <DiscountCalculator walletTier={tier} />
      </div>
      <ScamTestForm onSubmit={addSubmission} />
      <SubmissionsTable submissions={submissions} onClaim={claim} highlightId={justAdded} />
      <p className="rt-footnote">
        Sandbox: $TRIAGE isn’t live yet. Balances and tiers come from <code>/api/v1/token/tier</code>, and
        submissions and claims from <code>/api/v1/bounties/submissions</code>. They’re simulated and kept in
        server memory, so they reset when the server restarts.
      </p>
    </div>
  );
}
