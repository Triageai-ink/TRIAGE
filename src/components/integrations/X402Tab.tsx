"use client";

import { useEffect, useMemo, useState } from "react";
import { buildQuote, newSession, type PayAsset, type X402Session } from "@/lib/x402";
import QuoteInspector from "./QuoteInspector";
import HandshakeTrace from "./HandshakeTrace";

export default function X402Tab({ active }: { active: boolean }) {
  // Random values (nonce, quote id) are made on the client only
  const [session, setSession] = useState<X402Session | null>(null);
  const [asset, setAsset] = useState<PayAsset>("usdc");
  const [now, setNow] = useState(0);
  const [traceKey, setTraceKey] = useState(0);

  useEffect(() => {
    setSession(newSession());
    setNow(Math.floor(Date.now() / 1000));
  }, []);

  // Tick the expiry countdown only while this tab is visible
  useEffect(() => {
    if (!active) return;
    setNow(Math.floor(Date.now() / 1000));
    const t = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [active]);

  const quote = useMemo(() => (session ? buildQuote(asset, session) : null), [asset, session]);

  if (!session || !quote) {
    return <div className="lb-panel lb-loading">Preparing a sandbox quote…</div>;
  }

  const secondsLeft = Math.max(0, Math.floor(new Date(quote.expiresAt).getTime() / 1000) - now);
  const newQuote = () => {
    setSession(newSession());
    setNow(Math.floor(Date.now() / 1000));
    setTraceKey((k) => k + 1);
  };

  return (
    <div className="ig-stack">
      <QuoteInspector
        quote={quote}
        asset={asset}
        onAsset={setAsset}
        secondsLeft={secondsLeft}
        onNewQuote={newQuote}
      />
      <HandshakeTrace key={traceKey} session={session} quote={quote} expired={secondsLeft === 0} onNewQuote={newQuote} />
    </div>
  );
}
