import Link from "next/link";
import { LAUNCH_STATUS, type LaunchStatus } from "@/lib/token";
import { shortAddress } from "@/lib/wallet";
import CopyButton from "@/components/integrations/CopyButton";

/** One-line $TRIAGE launch status, driven by LAUNCH_STATUS in src/lib/token.ts. */
export default function LaunchStatusStrip({ status = LAUNCH_STATUS }: { status?: LaunchStatus }) {
  const live = status.isLive;
  const address = live ? status.contractAddress : null;

  return (
    <div className={`hm-status${live ? " is-live" : ""}`} role="status">
      <span className="status-dot" aria-hidden="true" />
      {live ? (
        <>
          <span className="hm-status__lead">Triage is Live</span>
          {address && (
            <span className="hm-status__pill">
              <span className="hm-status__label">Contract</span>
              <code title={address}>{shortAddress(address)}</code>
              <CopyButton text={address} label="contract address" />
            </span>
          )}
        </>
      ) : (
        <>
          <span className="hm-status__lead">$TRIAGE · Pre-Launch</span>
          <span className="hm-status__sep" aria-hidden="true" />
          <span className="hm-status__text">Contract address drops at launch</span>
        </>
      )}
      <Link className="hm-status__link" href="/token">
        {live ? "Token page" : "Learn more"}
        <span aria-hidden="true"> →</span>
      </Link>
    </div>
  );
}
