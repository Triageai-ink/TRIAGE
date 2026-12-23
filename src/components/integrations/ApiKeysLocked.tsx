"use client";

import { useId } from "react";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";

/** Stands in for the key manager until a wallet is signed in. */
export default function ApiKeysLocked({ loading }: { loading: boolean }) {
  const id = useId();
  const { openWallet } = useWalletDialog();
  const { connected, isDemo } = useWallet();
  const verify = connected && !isDemo;

  if (loading) return <div className="lb-panel lb-loading">Checking your wallet…</div>;
  return (
    <section className="lb-panel rt-panel ig-locked" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="ig-locked__title">
        {verify ? "Verify" : "Connect"} Wallet to Create &amp; Manage Keys
      </h2>
      <p className="ig-locked__text">
        Each API key belongs to the wallet that made it. Only you can see, create or revoke yours. Signing in is
        free: no gas and no transaction.
      </p>
      <button type="button" className="btn-enter" onClick={openWallet}>
        {verify ? "Verify Wallet" : "Connect Wallet"}
      </button>
    </section>
  );
}
