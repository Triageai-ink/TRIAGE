"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useSwitchChain } from "wagmi";
import { DEFAULT_CHAIN, shortAddress, walletErrorMessage } from "@/lib/wallet";
import CopyButton from "@/components/integrations/CopyButton";
import { useWalletSession } from "./WalletSession";
import { useWallet } from "./useWallet";

/** The signed-in wallet's address in the nav, with a small menu under it. */
export default function WalletMenu({ address, demo = false }: { address: string; demo?: boolean }) {
  const id = useId();
  const w = useWallet();
  const { signOut } = useWalletSession();
  const switchChain = useSwitchChain();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const leave = async () => {
    setError(null);
    setLeaving(true);
    try {
      await signOut();
    } catch {
      setError("Couldn’t sign out. Check your connection and try again.");
      setLeaving(false);
    }
  };

  return (
    <div className="wl-menu" ref={root}>
      <button
        ref={button}
        type="button"
        className="wl-btn is-connected"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-label={`Wallet ${shortAddress(address)}${demo ? ", demo" : ""}`}
        onClick={() => {
          setError(null);
          setOpen((o) => !o);
        }}
      >
        <span className="wl-btn__dot" aria-hidden="true" />
        <span className="wl-btn__addr">{shortAddress(address)}</span>
        {demo && <span className="wl-btn__tag">Demo</span>}
      </button>

      <div id={`${id}-panel`} className="wl-menu__panel" hidden={!open}>
        <div className="wl-menu__head">
          <code title={address}>{shortAddress(address)}</code>
          <CopyButton text={address} label="address" />
        </div>
        {demo ? (
          <p className="wl-menu__text">A simulated wallet. It can’t sign in, so keys and prompts need a real one.</p>
        ) : (
          <ul className="wl-menu__list">
            <li>
              <strong>Private Storage Active</strong>
              <span>Keys and usage are tied to this wallet.</span>
            </li>
            <li>
              <strong>Payment Ready (USDC)</strong>
              <span>
                Pays for model credits on Base. You approve every payment in your wallet.
                {w.connected && w.chainId !== DEFAULT_CHAIN.id && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="ig-link"
                      disabled={switchChain.isPending}
                      onClick={() => {
                        setError(null);
                        switchChain.mutate(
                          { chainId: DEFAULT_CHAIN.id },
                          { onError: (e) => setError(walletErrorMessage(e, "switch")) },
                        );
                      }}
                    >
                      {switchChain.isPending ? "Confirm in wallet…" : "Switch to Base"}
                    </button>
                  </>
                )}
              </span>
            </li>
          </ul>
        )}
        {error && (
          <p className="ig-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="lb-btn-ghost wl-menu__leave" onClick={leave} disabled={leaving}>
          {leaving ? "Disconnecting…" : "Disconnect"}
        </button>
      </div>
    </div>
  );
}
