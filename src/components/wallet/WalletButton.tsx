"use client";

import { shortAddress } from "@/lib/wallet";
import { useWalletDialog } from "./WalletProvider";
import { useWallet } from "./useWallet";

/** Top-nav wallet button: Connect Wallet, or the connected account. */
export default function WalletButton() {
  const { openWallet } = useWalletDialog();
  const w = useWallet();

  if (!w.connected || !w.address) {
    return (
      <button type="button" className="wl-btn" onClick={openWallet} aria-haspopup="dialog">
        <span className="wl-btn__full">Connect Wallet</span>
        <span className="wl-btn__short" aria-hidden="true">
          Connect
        </span>
      </button>
    );
  }

  const label = !w.supported
    ? `Wallet ${shortAddress(w.address)}, wrong network`
    : `Wallet ${shortAddress(w.address)}${w.isDemo ? ", demo" : ""} on ${w.chainName}`;

  return (
    <button
      type="button"
      className={`wl-btn is-connected${w.supported ? "" : " is-wrong"}`}
      onClick={openWallet}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
    >
      <span className="wl-btn__dot" aria-hidden="true" />
      {w.supported ? (
        <span className="wl-btn__addr">{shortAddress(w.address)}</span>
      ) : (
        <span>Wrong network</span>
      )}
      {w.isDemo && w.supported && <span className="wl-btn__tag">Demo</span>}
    </button>
  );
}
