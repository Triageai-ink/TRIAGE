/** The wallets in the Connect dialog: which are installed, and where to get the others. */
import type { WalletId } from "@/components/wallet/wallet-logos";

export interface KnownWallet {
  id: WalletId;
  name: string;
  /** How the wallet names itself in EIP-6963; wagmi uses it as the connector's id. */
  rdns: string;
  href: string;
  /** Set on window.ethereum by wallets that don't announce themselves. */
  flag: string;
}

export const WALLETS: KnownWallet[] = [
  { id: "metamask", name: "MetaMask", rdns: "io.metamask", href: "https://metamask.io/download/", flag: "isMetaMask" },
  { id: "rabby", name: "Rabby", rdns: "io.rabby", href: "https://rabby.io/", flag: "isRabby" },
  { id: "coinbase", name: "Coinbase Wallet", rdns: "com.coinbase.wallet", href: "https://www.coinbase.com/wallet/downloads", flag: "isCoinbaseWallet" },
  { id: "phantom", name: "Phantom", rdns: "app.phantom", href: "https://phantom.com/download", flag: "isPhantom" },
  { id: "rainbow", name: "Rainbow", rdns: "me.rainbow", href: "https://rainbow.me/", flag: "isRainbow" },
  { id: "brave", name: "Brave Wallet", rdns: "com.brave.wallet", href: "https://brave.com/wallet/", flag: "isBraveWallet" },
];

interface ConnectorLike {
  id: string;
  uid: string;
  type: string;
  name: string;
  icon?: string;
}

export interface WalletOption<C> {
  key: string;
  name: string;
  /** One of our own logos, if we have it. */
  logo?: WalletId;
  /** The picture an unlisted wallet announced. */
  icon?: string;
  /** Present when the wallet is installed. */
  connector?: C;
  /** Where to install it, when it isn't. */
  href?: string;
}

const GENERIC = "injected";

/** Older wallets and wallet apps' own browsers only set window.ethereum. Most also claim to be MetaMask, so that is asked last. */
function legacyWallet(ethereum: unknown): KnownWallet | undefined {
  const flags = ethereum as Record<string, unknown>;
  return [...WALLETS.filter((w) => w.id !== "metamask"), WALLETS[0]].find((w) => flags[w.flag] === true);
}

/** Installed wallets first, then the well-known ones that can be installed. */
export function walletOptions<C extends ConnectorLike>(connectors: readonly C[], ethereum: unknown): WalletOption<C>[] {
  const injected = connectors.filter((c) => c.type === "injected");
  const announced = injected.filter((c) => c.id !== GENERIC);
  const found = new Map<WalletId, C>();
  const others: WalletOption<C>[] = [];

  for (const c of announced) {
    const known = WALLETS.find((w) => c.id === w.rdns || c.id.startsWith(`${w.rdns}.`));
    if (known && !found.has(known.id)) found.set(known.id, c);
    else others.push({ key: c.uid, name: c.name, logo: known?.id, icon: c.icon, connector: c });
  }
  const generic = injected.find((c) => c.id === GENERIC);
  if (!announced.length && generic && ethereum) {
    const known = legacyWallet(ethereum);
    if (known) found.set(known.id, generic);
    else others.push({ key: generic.uid, name: "Browser wallet", connector: generic });
  }

  const listed = WALLETS.map((w): WalletOption<C> => {
    const connector = found.get(w.id);
    return { key: w.id, name: w.name, logo: w.id, ...(connector ? { connector } : { href: w.href }) };
  });
  return [...listed.filter((o) => o.connector), ...others, ...listed.filter((o) => !o.connector)];
}
