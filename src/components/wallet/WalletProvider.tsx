"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { wagmiConfig } from "@/lib/wallet";
import WalletDialog from "./WalletDialog";
import { WalletSessionProvider } from "./WalletSession";

interface WalletDialogApi {
  openWallet: () => void;
}

const WalletDialogContext = createContext<WalletDialogApi>({ openWallet: () => {} });

/** Opens the shared connect-and-verify dialog from anywhere in the app. */
export function useWalletDialog() {
  return useContext(WalletDialogContext);
}

export default function WalletProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const [open, setOpen] = useState(false);
  const openWallet = useCallback(() => setOpen(true), []);
  const closeWallet = useCallback(() => setOpen(false), []);
  const api = useMemo(() => ({ openWallet }), [openWallet]);

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <WalletSessionProvider>
          <WalletDialogContext.Provider value={api}>
            {children}
            <WalletDialog open={open} onClose={closeWallet} />
          </WalletDialogContext.Provider>
        </WalletSessionProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
