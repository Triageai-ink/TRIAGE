export default function IntegrationsHeader() {
  return (
    <header className="ig-header">
      <p className="page__eyebrow">Integrations</p>
      <h1 className="page__title">Integrations Hub</h1>
      <p className="page__lede">
        Connect your apps and agents to TRIAGE three ways: an OpenAI-compatible API, an MCP server
        for AI tools, or pay-per-request with x402 and no account at all.
      </p>
      <div className="lb-fresh" role="status">
        <span className="lb-fresh__item">
          <span className="status-dot" aria-hidden="true" />
          Sandbox mode
        </span>
        <span className="lb-fresh__sep" aria-hidden="true" />
        <span className="lb-fresh__item lb-fresh__sample">Simulated keys &amp; payment traces</span>
      </div>
    </header>
  );
}
