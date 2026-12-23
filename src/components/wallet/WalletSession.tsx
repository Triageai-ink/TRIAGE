"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useConnection, useDisconnect, useSignMessage } from "wagmi";
import type { Address } from "viem";
import { signInMessage } from "@/lib/auth";
import { getNonce, getSession, logout, verifySignature, WALLET_REQUIRED_EVENT } from "@/lib/api-client";

interface WalletSession {
  /** True until the server has said whether a wallet is signed in. */
  loading: boolean;
  /** The verified wallet, in lowercase, or null. */
  address: string | null;
  /** Asks the connected wallet for the free sign-in signature. Throws if it's refused. */
  signIn: (wallet: { address: Address; chainId: number }) => Promise<void>;
  /** Signs out and disconnects. Throws if the server can't be reached. */
  signOut: () => Promise<void>;
}

const Context = createContext<WalletSession | null>(null);

/**
 * The signed-in wallet. Connecting a wallet only shares an address; features
 * unlock once the server has checked a signature and set the session cookie.
 */
export function useWalletSession(): WalletSession {
  const session = useContext(Context);
  if (!session) throw new Error("useWalletSession needs WalletProvider.");
  return session;
}

export function WalletSessionProvider({ children }: { children: ReactNode }) {
  const connection = useConnection();
  const { mutateAsync: signMessage } = useSignMessage();
  const { mutateAsync: disconnect } = useDisconnect();
  const [loading, setLoading] = useState(true);
  const [address, setAddress] = useState<string | null>(null);
  /** A sign-out in progress, so that a new sign-in's cookie isn't cleared by it. */
  const ending = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let live = true;
    getSession()
      .then((s) => live && setAddress(s.address))
      .catch(() => {}) // stays signed out; the server refuses anything that needs a wallet
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  // The session ran out, or ended in another tab
  useEffect(() => {
    const onRequired = () => setAddress(null);
    window.addEventListener(WALLET_REQUIRED_EVENT, onRequired);
    return () => window.removeEventListener(WALLET_REQUIRED_EVENT, onRequired);
  }, []);

  // Switching accounts or disconnecting inside the wallet ends the session. A
  // wallet that hasn't reconnected since the page loaded doesn't.
  const connected = connection.address?.toLowerCase() ?? null;
  const previous = useRef<string | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = connected;
    if (!address || connected === address || (!connected && !before)) return;
    ending.current = (async () => {
      setAddress(null);
      try {
        // Another tab may already have signed in with the new account
        if (connected && (await getSession()).address === connected) setAddress(connected);
        else await logout();
      } catch (err) {
        console.warn("Couldn't end the previous wallet's session.", err);
      }
    })();
  }, [address, connected]);

  const signIn = useCallback(
    async (wallet: { address: Address; chainId: number }) => {
      await ending.current;
      const { nonce } = await getNonce();
      const message = signInMessage({ ...wallet, nonce, origin: window.location.origin });
      const signature = await signMessage({ message, account: wallet.address });
      setAddress((await verifySignature({ message, signature })).address);
    },
    [signMessage],
  );

  const signOut = useCallback(async () => {
    await logout();
    setAddress(null);
    await disconnect().catch(() => {}); // nothing was connected
  }, [disconnect]);

  const value = useMemo(() => ({ loading, address, signIn, signOut }), [loading, address, signIn, signOut]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
