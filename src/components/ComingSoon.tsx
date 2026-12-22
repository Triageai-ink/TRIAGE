import Link from "next/link";
import type { ReactNode } from "react";

interface ComingSoonProps {
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
}

/** Minimal placeholder for pages that haven't been built yet. */
export default function ComingSoon({ eyebrow, title, description, children }: ComingSoonProps) {
  return (
    <section className="placeholder">
      <p className="page__eyebrow">{eyebrow}</p>
      <h1 className="page__title">{title}</h1>
      <p className="page__lede">{description}</p>
      {children}
      <p className="placeholder__status">
        <span className="status-dot" aria-hidden="true" />
        In development
      </p>
      <Link className="link-quiet" href="/leaderboard">
        View the Crypto Trap Leaderboard →
      </Link>
    </section>
  );
}
