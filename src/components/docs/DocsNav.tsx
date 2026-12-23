"use client";

import { useEffect, useState } from "react";

export interface DocsLink {
  id: string;
  label: string;
}

/** Sidebar on desktop, a row of pills on phones. Marks the section being read. */
export default function DocsNav({ links }: { links: DocsLink[] }) {
  const [active, setActive] = useState(links[0].id);

  useEffect(() => {
    const scroller = document.getElementById("page-scroll");
    if (!scroller) return;
    const update = () => {
      // The last section whose heading has passed the upper part of the screen
      const passed = links.filter((l) => (document.getElementById(l.id)?.getBoundingClientRect().top ?? Infinity) < 180);
      const atEnd = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      setActive((atEnd ? links : passed).at(-1)?.id ?? links[0].id);
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    return () => scroller.removeEventListener("scroll", update);
  }, [links]);

  return (
    <nav className="dc-nav" aria-label="Documentation">
      {links.map((l) => (
        <a key={l.id} href={`#${l.id}`} className={`dc-nav__link${active === l.id ? " is-active" : ""}`} aria-current={active === l.id ? "location" : undefined}>
          {l.label}
        </a>
      ))}
    </nav>
  );
}
