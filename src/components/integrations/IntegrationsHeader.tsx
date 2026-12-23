export default function IntegrationsHeader() {
  return (
    <header className="ig-header">
      <p className="page__eyebrow">Unified API</p>
      <h1 className="page__title">One Key. Your Stack.</h1>
      <p className="page__lede">Pick up to 10 models. Route automatically. Plug in anywhere.</p>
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
