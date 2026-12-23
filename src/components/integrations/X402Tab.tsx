"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QUOTE_TTL_SECONDS, buildQuote, newSession, type PayAsset, type X402Session } from "@/lib/x402";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { fetchTestQuote } from "@/lib/api-client";
import QuoteInspector from "./QuoteInspector";
import HandshakeTrace from "./HandshakeTrace";

/**
 * A handshake session for a quote from GET /api/v1/x402/test-quote: the
 * server issues the quote id and expiry; the agent-side values (payer, nonce,
 * tx hash) stay sandbox values made here. Falls back to a fully local session
 * if the server can't be reached.
 */
async function quotedSession(): Promise<X402Session> {
  const local = newSession();
  if (!PHASE2_TOKEN_ENABLED) return local; // the quote API is switched off too
  try {
    const { quote } = await fetchTestQuote("usdc");
    const expiresAt = Math.floor(new Date(quote.expiresAt).getTime() / 1000);
    return { ...local, quoteId: quote.quoteId, issuedAt: expiresAt - QUOTE_TTL_SECONDS };
  } catch (err) {
    console.warn("x402 quote API unavailable; using a local sandbox quote instead.", err);
    return local;
  }
}

export default function X402Tab({ active }: { active: boolean }) {
  const [session, setSession] = useState<X402Session | null>(null);
  const [asset, setAsset] = useState<PayAsset>("usdc");
  const [now, setNow] = useState(0);
  const [traceKey, setTraceKey] = useState(0);

  const loadQuote = useCallback(async () => {
    const s = await quotedSession();
    setSession(s);
    setNow(Math.floor(Date.now() / 1000));
  }, []);

  // The first quote is fetched when the tab is first opened, not with the page
  const requested = useRef(false);
  useEffect(() => {
    if (!active || requested.current) return;
    requested.current = true;
    loadQuote();
  }, [active, loadQuote]);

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
    loadQuote().then(() => setTraceKey((k) => k + 1));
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
