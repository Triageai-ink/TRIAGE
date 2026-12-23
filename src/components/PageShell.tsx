import type { ReactNode } from "react";
import SiteNav from "./SiteNav";

/**
 * Frame for inner pages: the landing page's main screen (same background,
 * nav and content padding), as a scrollable page.
 */
export default function PageShell({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <div className="screen screen--main is-active" id="page-scroll" aria-label={label}>
      <SiteNav solid />
      <main className={`content page${className ? ` ${className}` : ""}`}>{children}</main>
    </div>
  );
}
