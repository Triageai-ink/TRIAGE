"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useConnect, useConnectors, useDisconnect, type Connector } from "wagmi";
import type { Address } from "viem";
import { ApiClientError } from "@/lib/api-client";
import { DEMO_CONNECTOR_ID, SUGGESTED_WALLETS, shortAddress, walletErrorMessage } from "@/lib/wallet";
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
  const [pendingId, setPendingId] = useState<string | null>(null);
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

  // EIP-6963 wallets first; the generic injected one only when nothing announced itself
  const browserWallets = useMemo(() => {
    const announced = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
    if (announced.length) return announced;
    const hasInjected = typeof window !== "undefined" && "ethereum" in window && Boolean(window.ethereum);
    return hasInjected ? connectors.filter((c) => c.id === "injected") : [];
    // Looked up again on opening, as some wallets add themselves late
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectors, open]);
  /** Only registered with Phase 2 on; see src/lib/wallet.ts. */
  const demo = connectors.find((c) => c.id === DEMO_CONNECTOR_ID);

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

  const doConnect = async (connector: Connector) => {
    setError(null);
    setPendingId(connector.id);
    try {
      const { accounts, chainId } = await connect.mutateAsync({ connector });
      if (connector.id === DEMO_CONNECTOR_ID) onClose();
      else await verify(accounts[0], chainId);
    } catch (e) {
      setError(walletErrorMessage(e, "connect"));
    } finally {
      setPendingId(null);
    }
  };

  const needsSignature = w.connected && !w.isDemo;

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
              {needsSignature ? "Verify your wallet" : browserWallets.length ? "Connect a wallet" : "Get a wallet"}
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
              {browserWallets.length > 0 ? (
                <>
                  <p className="wl-dialog__lede">
                    Connect, then sign one free message. Your API keys and usage stay private to your wallet.
                  </p>
                  <ul className="wl-list" aria-label="Browser wallets">
                    {browserWallets.map((c) => (
                      <li key={c.uid}>
                        <button
                          type="button"
                          className="wl-option"
                          onClick={() => doConnect(c)}
                          disabled={connect.isPending}
                        >
                          {"icon" in c && typeof c.icon === "string" ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img className="wl-option__icon" src={c.icon} alt="" />
                          ) : (
                            <span className="wl-option__icon wl-option__icon--blank" aria-hidden="true" />
                          )}
                          <span className="wl-option__name">{c.id === "injected" ? "Browser wallet" : c.name}</span>
                          <span className="wl-option__meta">
                            {pendingId === c.id ? "Confirm in wallet…" : "Detected"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <p className="wl-dialog__lede">
                    We couldn’t find a crypto wallet in this browser. Install one of these, then reload this page. On
                    a phone, open Triage in your wallet app’s built-in browser.
                  </p>
                  <ul className="wl-list" aria-label="Wallets to install">
                    {SUGGESTED_WALLETS.map((s) => (
                      <li key={s.name}>
                        <a className="wl-option" href={s.href} target="_blank" rel="noopener noreferrer">
                          <span className="wl-option__name">
                            {s.name}
                            <span className="wl-option__desc">{s.about}</span>
                          </span>
                          <span className="wl-option__meta">
                            Install <span aria-hidden="true">↗</span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {demo && !w.isDemo && (
                <>
                  <div className="wl-or" aria-hidden="true">
                    <span>or</span>
                  </div>
                  <button
                    type="button"
                    className="wl-option wl-option--demo"
                    onClick={() => doConnect(demo)}
                    disabled={connect.isPending}
                  >
                    <span className="wl-option__icon wl-option__icon--demo" aria-hidden="true">
                      ◆
                    </span>
                    <span className="wl-option__name">
                      Use Demo Wallet
                      <span className="wl-option__desc">A simulated address for the token page. It can’t sign in.</span>
                    </span>
                    <span className="rt-tag rt-tag--sim">Sandbox</span>
                  </button>
                </>
              )}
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
