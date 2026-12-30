"use client";

import { useId, useState } from "react";
import { stackLink, type ShareableStack } from "@/lib/stack-link";
import CopyButton from "./CopyButton";

interface ShareStackProps {
  /** Null while there is nothing to share yet. */
  stack: ShareableStack | null;
  /** True when the user described the job in their own words, which a link leaves out. */
  described: boolean;
}

/** "Share stack": a link that opens the Router page with the same choices. Made in the browser; nothing is saved. */
export default function ShareStack({ stack, described }: ShareStackProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const link = open && stack ? stackLink(stack) : null;

  return (
    <div className="ig-share">
      <button
        type="button"
        className="lb-btn-ghost"
        disabled={!stack}
        aria-expanded={!!link}
        aria-controls={link ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        Share stack
      </button>
      {link && (
        <div id={id} className="ig-share__link">
          <div className="ig-reveal__key">
            <code>{link}</code>
            <CopyButton text={link} label="stack link" copiedText="Link copied" />
          </div>
          <p className="ig-reveal__note">
            Holds only your models, job, priorities and routing mode. No keys, wallet or account details.
            {described && " Your own description isn’t included, so rankings may differ for whoever opens it."}
          </p>
        </div>
      )}
    </div>
  );
}
