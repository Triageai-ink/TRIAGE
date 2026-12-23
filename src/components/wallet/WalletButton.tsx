"use client";

import { shortAddress } from "@/lib/wallet";
import { useWalletDialog } from "./WalletProvider";
import { useWalletSession } from "./WalletSession";
import WalletMenu from "./WalletMenu";
import { useWallet } from "./useWallet";

/** Top-nav wallet button: Connect Wallet, or the signed-in wallet and its menu. */
export default function WalletButton() {
  const { openWallet } = useWalletDialog();
  const session = useWalletSession();
  const w = useWallet();

  if (session.address) return <WalletMenu address={session.address} />;
  if (w.isDemo && w.address) return <WalletMenu address={w.address} demo />;

  return (
    <button
      type="button"
      className={`wl-btn${session.loading ? " is-loading" : ""}`}
      onClick={openWallet}
      aria-haspopup="dialog"
      title={w.address && `${shortAddress(w.address)} is connected but not verified yet`}
    >
      <span className="wl-btn__full">{w.connected ? "Verify Wallet" : "Connect Wallet"}</span>
      <span className="wl-btn__short" aria-hidden="true">
        {w.connected ? "Verify" : "Connect"}
      </span>
    </button>
  );
}
