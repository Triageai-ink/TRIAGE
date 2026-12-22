"use client";

import { useId } from "react";
import { useSwitchChain } from "wagmi";
import {
  DISCOUNT_TIERS,
  TRIAGE_PRICE_USD,
  TRIAGE_TOKEN,
  formatMoney,
  formatTokens,
  nextTier,
  type DiscountTier,
} from "@/lib/token";
import { DEFAULT_CHAIN, shortAddress, walletErrorMessage } from "@/lib/wallet";
import { useWallet } from "@/components/wallet/useWallet";
import { useWalletDialog } from "@/components/wallet/WalletProvider";
import CopyButton from "@/components/integrations/CopyButton";
import { useState } from "react";

interface WalletStatusCardProps {
  balance: number | null;
  tier: DiscountTier | null;
}

export default function WalletStatusCard({ balance, tier }: WalletStatusCardProps) {
  const id = useId();
  const w = useWallet();
  const { openWallet } = useWalletDialog();
  const switchChain = useSwitchChain();
  const [switchError, setSwitchError] = useState<string | null>(null);

  const next = balance === null ? null : nextTier(balance);
  const prevMin = tier?.minBalance ?? 0;
  const progress =
    balance === null ? 0 : next ? Math.min(100, ((balance - prevMin) / (next.minBalance - prevMin)) * 100) : 100;

  return (
    <section className="lb-panel rt-panel tk-wallet" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Wallet &amp; discount tier
        </h2>
        <span className="rt-tag rt-tag--sim">Simulated · /api/v1/token/tier in Step 6</span>
      </div>

      {!w.connected || !w.address || balance === null ? (
        <div className="tk-connect">
          <p className="tk-connect__text">
            Connect a wallet to see your $TRIAGE balance and fee discount. No extension? The demo wallet
            works anywhere.
          </p>
          <button type="button" className="btn-enter tk-connect__btn" onClick={openWallet}>
            Connect Wallet
          </button>
        </div>
      ) : (
        <>
          <div className="tk-acct">
            <span className={`wl-net${w.supported ? "" : " is-wrong"}`}>
              {w.supported ? w.chainName : "Unsupported network"}
            </span>
            <code className="tk-acct__addr" title={w.address}>
              {shortAddress(w.address)}
            </code>
            <CopyButton text={w.address} label="address" />
            {w.isDemo && <span className="rt-tag rt-tag--sim">Demo wallet</span>}
          </div>

          {!w.supported && (
            <div className="wl-alert" role="alert">
              <p>Your wallet is on a network TRIAGE doesn’t support.</p>
              <button
                type="button"
                className="btn-enter wl-alert__btn"
                disabled={switchChain.isPending}
                onClick={() => {
                  setSwitchError(null);
                  switchChain.mutate(
                    { chainId: DEFAULT_CHAIN.id },
                    { onError: (e) => setSwitchError(walletErrorMessage(e, "switch")) },
                  );
                }}
              >
                {switchChain.isPending ? "Confirm in wallet…" : "Switch to Base"}
              </button>
              {switchError && <p className="ig-error">{switchError}</p>}
            </div>
          )}

          <dl className="lb-stats tk-stats">
            <div>
              <dt>
                $TRIAGE balance <span className="tk-flag">Simulated</span>
              </dt>
              <dd className="tk-balance">
                {formatTokens(balance)} <span className="lb-muted">{TRIAGE_TOKEN.symbol}</span>
              </dd>
              <dd className="tk-sub">≈ {formatMoney(balance * TRIAGE_PRICE_USD)} at placeholder price</dd>
            </div>
            <div>
              <dt>Fee discount</dt>
              <dd className="tk-discount">{tier ? `${tier.discountPct}%` : "0%"}</dd>
              <dd className="tk-sub">{tier ? `${tier.name} tier` : "No tier yet"}</dd>
            </div>
          </dl>

          <div className="tk-progress">
            <div className="lb-bar lb-bar--lg" aria-hidden="true">
              <span className="lb-bar__fill" style={{ width: `${progress}%` }} />
            </div>
            <p className="tk-sub">
              {next
                ? `${formatTokens(next.minBalance - balance)} more TRIAGE to reach ${next.name} (${next.discountPct}% off).`
                : "Top tier reached."}
            </p>
          </div>
        </>
      )}

      <table className="tk-tiers">
        <caption>
          Discount tiers <span className="rt-tag rt-tag--warn">Placeholder thresholds</span>
        </caption>
        <thead>
          <tr>
            <th scope="col">Tier</th>
            <th scope="col" className="is-num">
              Hold
            </th>
            <th scope="col" className="is-num">
              Discount
            </th>
          </tr>
        </thead>
        <tbody>
          {DISCOUNT_TIERS.map((t) => {
            const active = tier?.id === t.id;
            return (
              <tr key={t.id} className={active ? "is-active" : undefined} aria-current={active ? "true" : undefined}>
                <th scope="row">
                  {t.name}
                  {active && <span className="rt-tag">Your tier</span>}
                </th>
                <td className="is-num">{formatTokens(t.minBalance)}+</td>
                <td className="is-num">{t.discountPct}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
