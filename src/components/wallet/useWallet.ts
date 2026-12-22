"use client";

import { useConnection } from "wagmi";
import { chainName, isDemoConnector, isSupportedChain } from "@/lib/wallet";

/** The connected wallet, in the terms the UI needs. */
export function useWallet() {
  const c = useConnection();
  const connected = c.status === "connected";
  return {
    status: c.status,
    connected,
    address: connected ? c.address : undefined,
    chainId: connected ? c.chainId : undefined,
    chainName: chainName(c.chainId),
    supported: connected ? isSupportedChain(c.chainId) : true,
    isDemo: connected && isDemoConnector(c.connector?.id),
    connectorName: c.connector?.name,
  };
}
