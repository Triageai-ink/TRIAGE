"use client";

import Link from "next/link";
import { useId, useState } from "react";
import {
  MCP_AUTH_MODES,
  MCP_CLIENTS,
  MCP_TOOLS,
  mcpConfig,
  type McpAuth,
  type McpClient,
} from "@/lib/integrations";
import CodeBlock from "./CodeBlock";

export default function McpTab() {
  const id = useId();
  const [client, setClient] = useState<McpClient>("cursor");
  const [auth, setAuth] = useState<McpAuth>("api-key");
  const info = MCP_CLIENTS.find((c) => c.id === client)!;
  const json = JSON.stringify(mcpConfig(client, auth), null, 2);

  return (
    <div className="ig-stack">
      <section className="lb-panel rt-panel" aria-labelledby={`${id}-h`}>
        <div className="rt-panel__head">
          <h2 id={`${id}-h`} className="rt-panel__title">
            MCP server config
          </h2>
          <span className="rt-panel__hint">Streamable HTTP</span>
        </div>

        <div className="ig-controls">
          <div className="ig-control">
            <span id={`${id}-client`} className="ig-label">
              Client
            </span>
            <div className="rt-seg ig-seg" role="radiogroup" aria-labelledby={`${id}-client`}>
              {MCP_CLIENTS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={client === c.id}
                  className={`lb-pill${client === c.id ? " is-active" : ""}`}
                  onClick={() => setClient(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <div className="ig-control">
            <span id={`${id}-auth`} className="ig-label">
              Auth
            </span>
            <div className="rt-seg ig-seg ig-seg--2" role="radiogroup" aria-labelledby={`${id}-auth`}>
              {MCP_AUTH_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={auth === m.id}
                  className={`lb-pill${auth === m.id ? " is-active" : ""}`}
                  onClick={() => setAuth(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="ig-intro">
          Add this to <code className="ig-inline">{info.file}</code>. {info.hint}
        </p>

        <CodeBlock code={json} title={info.file} copyLabel="MCP config" />

        <p className="ig-note">
          <code className="ig-inline">TRIAGE_MCP_SERVER_URL</code> stands in for the server’s address, which we’ll publish when it
          goes live.{" "}
          {auth === "api-key" ? (
            client === "claude-desktop" ? (
              <>Replace <code className="ig-inline">YOUR_TRIAGE_API_KEY</code> with a key from the <Link className="link-quiet" href="/router">Router page</Link>.</>
            ) : (
              <>
                Set <code className="ig-inline">TRIAGE_API_KEY</code> in your environment to a key from the{" "}
                <Link className="link-quiet" href="/router">Router page</Link>. The key never goes in the file itself.
              </>
            )
          ) : (
            <>
              In x402 mode there’s no API key: the server answers paid tool calls with HTTP 402 and your
              agent pays per call from its own wallet address (public address only, never a private key).
              Your client needs an x402-capable proxy to pay automatically.{" "}
              <Link className="link-quiet" href="/integrations?tab=x402">
                See the payment flow
              </Link>
            </>
          )}
        </p>
      </section>

      <section className="lb-panel rt-panel" aria-labelledby={`${id}-tools`}>
        <div className="rt-panel__head">
          <h2 id={`${id}-tools`} className="rt-panel__title">
            Exposed tools
          </h2>
          <span className="rt-panel__hint">{MCP_TOOLS.length} tools</span>
        </div>
        <ul className="ig-tools">
          {MCP_TOOLS.map((t) => (
            <li key={t.name} className="ig-tool">
              <code className="ig-tool__name">
                {t.name}
                <span className="ig-tool__args">({t.args})</span>
              </code>
              <span className="ig-tool__desc">{t.description}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
