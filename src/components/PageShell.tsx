import type { ReactNode } from "react";
import SiteFooter from "./SiteFooter";
import SiteNav from "./SiteNav";

/**
 * Frame for inner pages: the landing page's main screen (same background,
 * nav, content padding and footer), as a scrollable page.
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
      <SiteFooter />
    </div>
  );
}
