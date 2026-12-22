"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent } from "react";
import { LEADERBOARD_ENABLED, PHASE2_TOKEN_ENABLED } from "@/lib/features";
import PhaseTeaser from "./PhaseTeaser";
import WalletButton from "./wallet/WalletButton";

export const NAV_LINKS = [
  { href: "/", label: "Home" },
  ...(LEADERBOARD_ENABLED ? [{ href: "/leaderboard", label: "Leaderboard" }] : []),
  { href: "/playground", label: "Playground" },
  { href: "/integrations", label: "Integrations" },
  ...(PHASE2_TOKEN_ENABLED ? [{ href: "/token", label: "Token" }] : []),
];

interface SiteNavProps {
  /**
   * On the landing page "/" is already loaded, so Home and the logo switch
   * back to the welcome screen instead of navigating.
   */
  onHome?: () => void;
  /** Adds a translucent backdrop so content can scroll underneath. */
  solid?: boolean;
}

export default function SiteNav({ onHome, solid = false }: SiteNavProps) {
  const pathname = usePathname();

  const handleHome = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!onHome) return;
    e.preventDefault();
    onHome();
  };

  return (
    <header className={solid ? "nav nav--solid" : "nav"}>
      <Link className="nav__brand" href="/" onClick={handleHome}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/img/triage-mark.png" alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="nav__wordmark" src="/assets/img/triage-wordmark.png" alt="TRIAGE" />
      </Link>
      <nav className="nav__links" aria-label="Primary">
        {NAV_LINKS.map(({ href, label }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              onClick={href === "/" ? handleHome : undefined}
            >
              {label}
            </Link>
          );
        })}
        {!PHASE2_TOKEN_ENABLED && <PhaseTeaser />}
      </nav>
      {/* The wallet is only used for token tiers and rewards */}
      {PHASE2_TOKEN_ENABLED && (
        <div className="nav__wallet">
          <WalletButton />
        </div>
      )}
    </header>
  );
}
