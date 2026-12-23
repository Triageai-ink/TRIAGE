import type { ReactNode } from "react";

/** The eyebrow, headline and subtitle at the top of a page. */
export default function PageHeader({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle: string; children?: ReactNode }) {
  return (
    <header className="page__header">
      <p className="page__eyebrow">{eyebrow}</p>
      <h1 className="page__title">{title}</h1>
      <p className="page__lede">{subtitle}</p>
      {children}
    </header>
  );
}
