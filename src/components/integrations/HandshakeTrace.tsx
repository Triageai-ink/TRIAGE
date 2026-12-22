"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { X402Quote } from "@/types/triage";
import {
  FACILITATOR_URL,
  REQUEST_BODY,
  completionBody,
  encodeHeader,
  facilitatorResults,
  paymentPayload,
  paymentRequired,
  paymentResponse,
  typedData,
  type X402Session,
} from "@/lib/x402";
import CodeBlock from "./CodeBlock";

interface HandshakeTraceProps {
  session: X402Session;
  quote: X402Quote;
  expired: boolean;
  onNewQuote: () => void;
}

const STEP_MS = 900;
const json = (v: unknown) => JSON.stringify(v, null, 2);

export default function HandshakeTrace({ session, quote, expired, onNewQuote }: HandshakeTraceProps) {
  const id = useId();
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const stepRefs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Bring a newly reached step into view
  useEffect(() => {
    if (step > 0) stepRefs.current[step - 1]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [step]);

  const play = () => {
    setPlaying(true);
    let s = 0;
    const tick = () => {
      s += 1;
      setStep(s);
      if (s < 3) timer.current = window.setTimeout(tick, STEP_MS);
      else setPlaying(false);
    };
    tick();
  };
  const reset = () => {
    window.clearTimeout(timer.current);
    setPlaying(false);
    setStep(0);
  };

  // Wire values for all three steps (recomputed live when the asset changes)
  const required = paymentRequired(session);
  const requiredB64 = encodeHeader(required);
  const signed = paymentPayload(quote, session);
  const signedB64 = encodeHeader(signed);
  const settled = paymentResponse(session);
  const settledB64 = encodeHeader(settled);
  const facilitator = facilitatorResults(session);
  const host = new URL(quote.resource).host;
  const path = new URL(quote.resource).pathname;
  const body = JSON.stringify(REQUEST_BODY);

  const request = (extra = "") =>
    `POST ${path} HTTP/1.1\nHost: ${host}\nContent-Type: application/json${extra}\n\n${body}`;

  const steps = [
    {
      title: "Request without payment",
      status: "402 Payment Required",
      tone: "warn",
      detail: "The agent calls the API with no payment. The server answers 402 and lists what it accepts.",
      blocks: [
        { title: "Request", code: request(), wrap: true },
        {
          title: "Response",
          code: `HTTP/1.1 402 Payment Required\nContent-Type: application/json\nPAYMENT-REQUIRED: ${requiredB64}`,
          wrap: true,
        },
        { title: "PAYMENT-REQUIRED (decoded)", code: json(required) },
      ],
    },
    {
      title: "Agent signs an EIP-3009 authorisation and retries",
      status: "Signed",
      tone: "info",
      detail: `The agent picks ${quote.assetSymbol}, signs a TransferWithAuthorization for exactly the quoted amount (no approval, no gas), and resends the request with the signature.`,
      blocks: [
        { title: "Signed message (EIP-712)", code: json(typedData(quote, session)) },
        { title: "Retried request", code: request(`\nPAYMENT-SIGNATURE: ${signedB64}`), wrap: true },
        { title: "PAYMENT-SIGNATURE (decoded)", code: json(signed) },
      ],
    },
    {
      title: "Facilitator verifies & settles",
      status: "200 OK",
      tone: "ok",
      detail: "The server asks the facilitator to verify the signature and settle on Base, then returns the completion with a receipt.",
      blocks: [
        {
          title: "Facilitator",
          code: `POST ${FACILITATOR_URL}/verify  →  ${JSON.stringify(facilitator.verify)}\nPOST ${FACILITATOR_URL}/settle  →  ${JSON.stringify(facilitator.settle)}`,
          wrap: true,
        },
        {
          title: "Response",
          code: `HTTP/1.1 200 OK\nContent-Type: application/json\nPAYMENT-RESPONSE: ${settledB64}\n\n${json(completionBody(session))}`,
          wrap: true,
        },
        { title: "PAYMENT-RESPONSE (decoded)", code: json(settled) },
      ],
    },
  ] as const;

  return (
    <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
      <div className="rt-panel__head">
        <h2 id={`${id}-h`} className="rt-panel__title">
          Handshake trace
        </h2>
        <span className="rt-tag rt-tag--sim">Simulated · nothing is signed or settled</span>
      </div>

      <div className="ig-trace__controls">
        {step === 0 ? (
          <>
            <button type="button" className="btn-enter ig-trace__start" onClick={() => setStep(1)} disabled={expired}>
              Send request
            </button>
            <button type="button" className="lb-btn-ghost" onClick={play} disabled={expired}>
              Play all steps
            </button>
          </>
        ) : (
          <>
            <button type="button" className="lb-btn-ghost" onClick={() => setStep((s) => s - 1)} disabled={playing}>
              Back
            </button>
            <button
              type="button"
              className="btn-enter ig-trace__start"
              onClick={() => setStep((s) => s + 1)}
              disabled={playing || step >= 3 || expired}
            >
              Next step
            </button>
            <button type="button" className="ig-link" onClick={reset}>
              Reset
            </button>
          </>
        )}
        <span className="ig-trace__progress" aria-live="polite">
          Step {step} of 3
        </span>
      </div>

      {expired && step < 3 && (
        <p className="ig-note">
          This quote has expired, so the signature would be rejected.{" "}
          <button type="button" className="ig-link" onClick={onNewQuote}>
            Get a new quote
          </button>
        </p>
      )}

      <ol className="ig-steps">
        {steps.map((s, i) => {
          const n = i + 1;
          const state = n < step ? "done" : n === step ? "current" : "todo";
          return (
            <li
              key={s.title}
              ref={(el) => {
                stepRefs.current[i] = el;
              }}
              className={`ig-step is-${state}`}
              aria-current={state === "current" ? "step" : undefined}
            >
              <div className="ig-step__head">
                <span className="ig-step__num" aria-hidden="true">
                  {n}
                </span>
                <span className="ig-step__title">{s.title}</span>
                {n <= step && <span className={`ig-status ig-status--${s.tone}`}>{s.status}</span>}
              </div>
              {n <= step && (
                <div className="ig-step__body">
                  <p className="ig-step__detail">{s.detail}</p>
                  {s.blocks.map((b) => (
                    <CodeBlock
                      key={b.title}
                      title={b.title}
                      code={b.code}
                      copyLabel={b.title}
                      maxHeight={320}
                      className={"wrap" in b && b.wrap ? "ig-code--wrap" : ""}
                    />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
