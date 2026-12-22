"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** "Coming Soon" nav item. Opens a small teaser for what's next. */
export default function PhaseTeaser() {
  const id = useId();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  // Native modal: focus trap, Esc and focus return for free
  useEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);

  const close = () => ref.current?.close();

  return (
    <>
      <button type="button" className="nav-soon" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="nav-soon__dot" aria-hidden="true" />
        Coming Soon
      </button>
      {open &&
        // On <body>, so the nav's scrolling and the landing screens can't affect it
        createPortal(
          <dialog
            ref={ref}
            className="wl-dialog soon"
            aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-text`}
            onClose={() => setOpen(false)}
            onClick={(e) => {
              if (e.target === ref.current) close(); // backdrop click
            }}
          >
            <div className="soon__panel">
              <button type="button" className="lb-drawer__close wl-dialog__close soon__close" onClick={close} aria-label="Close">
                ×
              </button>
              <span className="soon__orb" aria-hidden="true" />
              <p className="page__eyebrow">Coming soon</p>
              <h2 id={`${id}-title`} className="soon__title">
                Phase 2 is quietly being built.
              </h2>
              <p id={`${id}-text`} className="soon__text">
                Stay tuned.
              </p>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
