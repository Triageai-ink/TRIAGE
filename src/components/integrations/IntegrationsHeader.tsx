export default function IntegrationsHeader() {
  return (
    <header className="ig-header">
      <p className="page__eyebrow">Integrations</p>
      <h1 className="page__title">All 488 Models in 1 Triage API Key</h1>
      <p className="page__lede">
        For crypto users and builders: pick a job, see the best models ranked, and combine up to 10
        of them in one key for any app or bot. An MCP server for AI tools and pay-per-request with x402 are in preview.
      </p>
      <div className="lb-fresh" role="status">
        <span className="lb-fresh__item">
          <span className="status-dot" aria-hidden="true" />
          API live
        </span>
        <span className="lb-fresh__sep" aria-hidden="true" />
        <span className="lb-fresh__item lb-fresh__sample">MCP &amp; x402 in sandbox</span>
      </div>
    </header>
  );
}
