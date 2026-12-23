/**
 * Wallet connection (wagmi + viem).
 *
 * Browser wallets are found through EIP-6963 (MetaMask, Coinbase Wallet, Rabby
 * and others announce themselves), with a plain injected fallback for older
 * wallets and in-app wallet browsers. WalletConnect isn't used, so no
 * projectId is needed. TRIAGE reads the public address and network, and asks
 * for one free signature to sign in (src/lib/auth.ts).
 */
import { createConfig, http, injected } from "wagmi";
import { base, mainnet } from "wagmi/chains";
import { PHASE2_TOKEN_ENABLED } from "./features";
import { demoWallet, DEMO_CONNECTOR_ID } from "./demo-wallet";

export { DEMO_CONNECTOR_ID, DEMO_ADDRESS } from "./demo-wallet";

export const SUPPORTED_CHAINS = [base, mainnet] as const;
export const DEFAULT_CHAIN = base;

export const wagmiConfig = createConfig({
  chains: SUPPORTED_CHAINS,
  // The demo wallet can't sign in, so it's only of use on the token page.
  connectors: PHASE2_TOKEN_ENABLED ? [injected(), demoWallet()] : [injected()],
  multiInjectedProviderDiscovery: true,
  transports: {
    [base.id]: http(),
    [mainnet.id]: http(),
  },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}

export function chainName(chainId: number | undefined): string {
  if (chainId === base.id) return "Base";
  if (chainId === mainnet.id) return "Ethereum";
  return chainId ? `Chain ${chainId}` : "Unknown network";
}

export function isSupportedChain(chainId: number | undefined): boolean {
  return SUPPORTED_CHAINS.some((c) => c.id === chainId);
}

export function isDemoConnector(id: string | undefined): boolean {
  return id === DEMO_CONNECTOR_ID;
}

/** "0x1234...abcd" */
export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/** Install links shown when no browser wallet is detected. */
export const SUGGESTED_WALLETS = [
  { name: "MetaMask", href: "https://metamask.io/download/", about: "The most widely used browser wallet." },
  { name: "Rabby", href: "https://rabby.io/", about: "Shows what a transaction will do before you sign." },
  { name: "Coinbase Wallet", href: "https://www.coinbase.com/wallet/downloads", about: "Self-custody wallet from Coinbase." },
];

/**
 * Turns wallet/RPC errors into one plain sentence. Raw RPC messages are
 * never shown.
 */
export function walletErrorMessage(error: unknown, action: "connect" | "sign" | "switch"): string {
  const codes: number[] = [];
  const names: string[] = [];
  let e = error as { code?: unknown; name?: unknown; cause?: unknown } | undefined;
  for (let i = 0; e && i < 6; i++) {
    if (typeof e.code === "number") codes.push(e.code);
    if (typeof e.name === "string") names.push(e.name);
    e = e.cause as typeof e;
  }
  if (codes.includes(4001) || names.includes("UserRejectedRequestError"))
    return {
      connect: "You cancelled the request in your wallet.",
      sign: "You cancelled the signature. Sign the message to finish connecting.",
      switch: "You cancelled the network switch in your wallet.",
    }[action];
  if (codes.includes(-32002) || names.includes("ResourceUnavailableRpcError"))
    return "Your wallet already has a request open. Open the extension to finish or cancel it.";
  if (names.includes("ProviderNotFoundError") || names.includes("ConnectorNotFoundError"))
    return "That wallet isn't available in this browser.";
  if (names.includes("ConnectorAlreadyConnectedError")) return "That wallet is already connected.";
  return {
    connect: "Couldn’t connect to your wallet. Please try again.",
    sign: "Your wallet couldn’t sign the message. Please try again.",
    switch: "Your wallet couldn’t switch to Base. Switch networks in the wallet, then try again.",
  }[action];
}
