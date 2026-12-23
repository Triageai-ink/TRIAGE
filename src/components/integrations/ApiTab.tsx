"use client";

import { useWalletSession } from "@/components/wallet/WalletSession";
import QuickstartCode from "./QuickstartCode";
import ApiKeyManager from "./ApiKeyManager";
import ApiKeysLocked from "./ApiKeysLocked";

export default function ApiTab() {
  const { loading, address } = useWalletSession();
  return (
    <div className="ig-stack">
      <QuickstartCode />
      {/* Keyed by wallet, so nothing of one wallet's is left on screen for the next */}
      {address ? <ApiKeyManager key={address} /> : <ApiKeysLocked loading={loading} />}
    </div>
  );
}
