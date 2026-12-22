"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { wagmiConfig } from "@/lib/wallet";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import WalletDialog from "./WalletDialog";

interface WalletDialogApi {
  openWallet: () => void;
}

const WalletDialogContext = createContext<WalletDialogApi>({ openWallet: () => {} });

/** Opens the shared connect / account dialog from anywhere in the app. */
export function useWalletDialog() {
  return useContext(WalletDialogContext);
}

export default function WalletProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const [open, setOpen] = useState(false);
  const openWallet = useCallback(() => setOpen(true), []);
  const api = useMemo(() => ({ openWallet }), [openWallet]);

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <WalletDialogContext.Provider value={api}>
          {children}
          {PHASE2_TOKEN_ENABLED && <WalletDialog open={open} onClose={() => setOpen(false)} />}
        </WalletDialogContext.Provider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
