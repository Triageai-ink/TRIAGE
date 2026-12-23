import type { WalletOption } from "@/lib/wallet-list";
import { WALLET_LOGOS } from "./wallet-logos";

function Logo({ option }: { option: WalletOption<unknown> }) {
  if (option.logo) {
    // Our own fixed markup, never anything a wallet or a user sent
    return <span className="wl-option__icon" dangerouslySetInnerHTML={{ __html: WALLET_LOGOS[option.logo] }} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  if (option.icon) return <img className="wl-option__icon" src={option.icon} alt="" />;
  return (
    <span className="wl-option__icon wl-option__icon--blank" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3M4 7.5V17a2 2 0 0 0 2 2h14V8H4.5M16 13.5h.01" strokeLinecap="round" />
      </svg>
    </span>
  );
}

interface WalletListProps<C> {
  options: WalletOption<C>[];
  /** Key of the wallet being connected. */
  pendingKey: string | null;
  disabled: boolean;
  onConnect: (option: WalletOption<C> & { connector: C }) => void;
}

/** One row per wallet: click to connect if it's installed, or a link to install it. */
export default function WalletList<C>({ options, pendingKey, disabled, onConnect }: WalletListProps<C>) {
  return (
    <ul className="wl-list" aria-label="Wallets">
      {options.map((o) => (
        <li key={o.key}>
          {o.connector ? (
            <button type="button" className="wl-option" disabled={disabled} onClick={() => onConnect({ ...o, connector: o.connector! })}>
              <Logo option={o} />
              <span className="wl-option__name">{o.name}</span>
              {pendingKey === o.key ? <span className="wl-option__meta">Confirm in wallet…</span> : <span className="wl-detected">Detected</span>}
            </button>
          ) : (
            <a className="wl-option wl-option--get" href={o.href} target="_blank" rel="noopener noreferrer">
              <Logo option={o} />
              <span className="wl-option__name">{o.name}</span>
              <span className="wl-option__meta">
                Install <span aria-hidden="true">↗</span>
                <span className="sr-only"> (opens in a new tab)</span>
              </span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
