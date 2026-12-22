"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useConnect, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import {
  DEFAULT_CHAIN,
  DEMO_CONNECTOR_ID,
  SUGGESTED_WALLETS,
  shortAddress,
  walletErrorMessage,
} from "@/lib/wallet";
import CopyButton from "@/components/integrations/CopyButton";
import { useWallet } from "./useWallet";

interface WalletDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function WalletDialog({ open, onClose }: WalletDialogProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const w = useWallet();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Open/close the native modal (focus trap, Esc and inert page for free)
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setError(null);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  // Close once a connection goes through
  const wasConnected = useRef(w.connected);
  useEffect(() => {
    if (open && w.connected && !wasConnected.current && w.supported) onClose();
    wasConnected.current = w.connected;
  }, [open, w.connected, w.supported, onClose]);

  // EIP-6963 wallets first; the generic injected one only when nothing announced itself
  const browserWallets = useMemo(() => {
    const announced = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
    if (announced.length) return announced;
    const hasInjected = typeof window !== "undefined" && "ethereum" in window && Boolean(window.ethereum);
    return hasInjected ? connectors.filter((c) => c.id === "injected") : [];
  }, [connectors]);
  const demo = connectors.find((c) => c.id === DEMO_CONNECTOR_ID);

  const doConnect = (connectorId: string) => {
    const connector = connectors.find((c) => c.id === connectorId);
    if (!connector) return;
    setError(null);
    setPendingId(connectorId);
    connect.mutate(
      { connector },
      {
        onError: (e) => setError(walletErrorMessage(e, "connect")),
        onSettled: () => setPendingId(null),
      },
    );
  };

  const toBase = () => {
    setError(null);
    switchChain.mutate(
      { chainId: DEFAULT_CHAIN.id },
      { onError: (e) => setError(walletErrorMessage(e, "switch")) },
    );
  };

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
      <div className="wl-dialog__panel">
        <div className="wl-dialog__head">
          <h2 id={`${id}-title`} className="wl-dialog__title">
            {w.connected ? "Your wallet" : "Connect a wallet"}
          </h2>
          <button type="button" className="lb-drawer__close wl-dialog__close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {w.connected && w.address ? (
          <div className="wl-account">
            <div className="wl-account__row">
              <span className="wl-account__label">Address</span>
              <span className="wl-account__value">
                <code title={w.address}>{shortAddress(w.address)}</code>
                <CopyButton text={w.address} label="address" />
              </span>
            </div>
            <div className="wl-account__row">
              <span className="wl-account__label">Wallet</span>
              <span className="wl-account__value">
                {w.connectorName}
                {w.isDemo && <span className="rt-tag rt-tag--sim">Simulated</span>}
              </span>
            </div>
            <div className="wl-account__row">
              <span className="wl-account__label">Network</span>
              <span className="wl-account__value">
                <span className={`wl-net${w.supported ? "" : " is-wrong"}`}>
                  {w.supported ? w.chainName : "Unsupported network"}
                </span>
              </span>
            </div>

            {!w.supported && (
              <div className="wl-alert" role="alert">
                <p>TRIAGE works on Base and Ethereum. Switch your wallet to Base to continue.</p>
                <button
                  type="button"
                  className="btn-enter wl-alert__btn"
                  onClick={toBase}
                  disabled={switchChain.isPending}
                >
                  {switchChain.isPending ? "Confirm in wallet…" : "Switch to Base"}
                </button>
              </div>
            )}
            {w.supported && w.chainId !== DEFAULT_CHAIN.id && (
              <p className="wl-hint">
                x402 payments settle on Base.{" "}
                <button type="button" className="ig-link" onClick={toBase} disabled={switchChain.isPending}>
                  {switchChain.isPending ? "Confirm in wallet…" : "Switch to Base"}
                </button>
              </p>
            )}

            {error && (
              <p className="ig-error" role="alert">
                {error}
              </p>
            )}

            <button
              type="button"
              className="lb-btn-ghost wl-disconnect"
              onClick={() => disconnect.mutate(undefined, { onSuccess: onClose })}
            >
              Disconnect
            </button>
          </div>
        ) : (
          <>
            <p className="wl-dialog__lede">Connect a browser wallet on Base or Ethereum, or try the demo wallet.</p>

            {browserWallets.length > 0 ? (
              <ul className="wl-list" aria-label="Browser wallets">
                {browserWallets.map((c) => (
                  <li key={c.uid}>
                    <button
                      type="button"
                      className="wl-option"
                      onClick={() => doConnect(c.id)}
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
            ) : (
              <div className="wl-empty">
                <p>
                  No browser wallet found. Install one, or on a phone open this page in your wallet app’s
                  built-in browser.
                </p>
                <p className="wl-empty__links">
                  {SUGGESTED_WALLETS.map((s) => (
                    <a key={s.name} className="link-quiet" href={s.href} target="_blank" rel="noopener noreferrer">
                      {s.name}
                    </a>
                  ))}
                </p>
              </div>
            )}

            <div className="wl-or" aria-hidden="true">
              <span>or</span>
            </div>

            {demo && (
              <button
                type="button"
                className="wl-option wl-option--demo"
                onClick={() => doConnect(demo.id)}
                disabled={connect.isPending}
              >
                <span className="wl-option__icon wl-option__icon--demo" aria-hidden="true">
                  ◆
                </span>
                <span className="wl-option__name">
                  Use Demo Wallet
                  <span className="wl-option__desc">A simulated address. No extension, keys or funds.</span>
                </span>
                <span className="rt-tag rt-tag--sim">Sandbox</span>
              </button>
            )}

            {error && (
              <p className="ig-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}

        <p className="wl-safety">
          TRIAGE only reads your public address and network. We will never ask for your seed phrase or
          private key.
        </p>
      </div>
    </dialog>
  );
}
