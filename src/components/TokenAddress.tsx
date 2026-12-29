import CopyButton from "@/components/integrations/CopyButton";
import { SOCIAL } from "@/lib/social";

interface TokenAddressProps {
  /**
   * strip: label, short address, copy and explorer link.
   * compact: short address and copy, for the footer. full: the whole address, for the docs.
   * In compact and full the address itself is the explorer link.
   */
  variant?: "strip" | "compact" | "full";
}

/** The official $TRIAGE contract address set in src/lib/social.ts. Copying always gives the whole address. */
export default function TokenAddress({ variant = "strip" }: TokenAddressProps) {
  const { tokenContractAddress: address, tokenChain, tokenExplorerUrl } = SOCIAL;
  const shown = variant === "full" ? address : `${address.slice(0, 6)}…${address.slice(-4)}`;
  const explorer = { href: tokenExplorerUrl, target: "_blank", rel: "noopener noreferrer" };

  return (
    <div className={`ca ca--${variant}`} role="group" aria-label="Official contract address">
      {variant === "compact" ? <span className="ca__label">CA</span> : <span className="ca__label">{`$TRIAGE · ${tokenChain}`}</span>}
      {variant === "strip" ? (
        <code className="ca__address" title={address}>
          {shown}
        </code>
      ) : (
        <a className="ca__address" {...explorer} title={address} aria-label={`${shown}, view on the ${tokenChain} explorer`}>
          {shown}
        </a>
      )}
      <CopyButton className="ca__copy" text={address} label="contract address" copiedText="Copied ✓" />
      {variant === "strip" && (
        <a className="ca__explorer" {...explorer}>
          Explorer <span aria-hidden="true">↗</span>
        </a>
      )}
    </div>
  );
}
