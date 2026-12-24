"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useConnect, useConnectors, useDisconnect, type Connector } from "wagmi";
import type { Address } from "viem";
import { ApiClientError } from "@/lib/api-client";
import { shortAddress, walletErrorMessage } from "@/lib/wallet";
import { walletOptions } from "@/lib/wallet-list";
import WalletList from "./WalletList";
import { useWalletSession } from "./WalletSession";
import { useWallet } from "./useWallet";

interface WalletDialogProps {
  open: boolean;
  onClose: () => void;
}

/** Two steps: connect a wallet, then sign a free message to prove it's yours. */
export default function WalletDialog({ open, onClose }: WalletDialogProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const w = useWallet();
  const { signIn } = useWalletSession();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const [error, setError] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);

  // Open/close the native modal (focus trap, Esc and inert page for free)
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setError(null);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  // Installed ones come from EIP-6963, or window.ethereum when nothing announced itself
  const options = useMemo(
    () => walletOptions(connectors, typeof window === "undefined" ? undefined : (window as { ethereum?: unknown }).ethereum),
    // Looked up again on opening, as some wallets add themselves late
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [connectors, open],
  );
  const installed = options.some((o) => o.connector);

  const verify = async (address: Address, chainId: number) => {
    setError(null);
    setSigning(true);
    try {
      await signIn({ address, chainId });
      onClose();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : walletErrorMessage(e, "sign"));
    } finally {
      setSigning(false);
    }
  };

  const doConnect = async (connector: Connector, key: string) => {
    setError(null);
    setPendingKey(key);
    try {
      const { accounts, chainId } = await connect.mutateAsync({ connector });
      await verify(accounts[0], chainId);
    } catch (e) {
      setError(walletErrorMessage(e, "connect"));
    } finally {
      setPendingKey(null);
    }
  };

  const needsSignature = w.connected;

  return (
    <dialog
      ref={ref}
      className="wl-dialog"
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // backdrop click
      }}
    >
      {/* Only while open: the server can't know which wallets there are */}
      {open && (
        <div className="wl-dialog__panel">
          <div className="wl-dialog__head">
            <h2 id={`${id}-title`} className="wl-dialog__title">
              {needsSignature ? "Verify your wallet" : "Connect a wallet"}
            </h2>
            <button type="button" className="lb-drawer__close wl-dialog__close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>

          {needsSignature && w.address ? (
            <>
              <p className="wl-dialog__lede">
                Sign a message to prove <code title={w.address}>{shortAddress(w.address)}</code> is yours. It’s free:
                no gas and no transaction.
              </p>
              <div className="wl-verify">
                <button
                  type="button"
                  className="btn-enter"
                  disabled={signing}
                  onClick={() => w.address && w.chainId && verify(w.address, w.chainId)}
                >
                  {signing ? "Confirm in wallet…" : "Sign to verify"}
                </button>
                <button
                  type="button"
                  className="ig-link"
                  disabled={signing}
                  onClick={() => {
                    setError(null);
                    disconnect.mutate();
                  }}
                >
                  Use another wallet
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="wl-dialog__lede">
                {installed
                  ? "Connect, then sign one free message. Your API keys and usage stay private to your wallet."
                  : "No wallet found in this browser. Install one, then reload this page. On a phone, open Triage in your wallet app’s built-in browser."}
              </p>
              <WalletList options={options} pendingKey={pendingKey} disabled={connect.isPending} onConnect={(o) => doConnect(o.connector, o.key)} />
            </>
          )}

          {error && (
            <p className="ig-error" role="alert">
              {error}
            </p>
          )}

          <p className="wl-safety">
            Triage only sees your public address. We will never ask for your seed phrase or private key.
          </p>
        </div>
      )}
    </dialog>
  );
}
