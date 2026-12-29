"use client";

import { useEffect, useRef } from "react";
import { STRICT_CURL_FLAG, testCurl } from "@/lib/integrations";
import CodeBlock from "./CodeBlock";
import CopyButton from "./CopyButton";

interface KeyRevealProps {
  secret: string;
  name: string;
  onDismiss: () => void;
}

/** The one time a new key is shown in full. */
export default function KeyReveal({ secret, name, onDismiss }: KeyRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [secret]);

  return (
    <div className="lb-panel rt-panel">
      <div className="ig-reveal ig-reveal--alone" role="alert" tabIndex={-1} ref={ref}>
        <p className="ig-reveal__title">New key for “{name}”. Copy it now.</p>
        <p className="ig-reveal__warn">
          You won’t be able to see this key again once you dismiss this message. Store it somewhere
          safe, like a secrets manager.
        </p>
        <div className="ig-reveal__key">
          <code>{secret}</code>
          <CopyButton text={secret} label="API key" />
        </div>
        <p className="ig-reveal__try">Test it now: paste this into your terminal.</p>
        <CodeBlock title="Terminal" code={testCurl(secret)} copyLabel="test command" className="ig-code--wrap" />
        <p className="ig-reveal__note">
          <code className="ig-inline">auto</code> picks a model for you. To pin a single model, put its id there instead and add{" "}
          <code className="ig-inline">{STRICT_CURL_FLAG}</code>, so no other model can answer.
        </p>
        <button type="button" className="lb-btn-ghost ig-reveal__done" onClick={onDismiss}>
          I’ve saved it, dismiss
        </button>
      </div>
    </div>
  );
}
