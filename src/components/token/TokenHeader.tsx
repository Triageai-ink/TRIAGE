export default function TokenHeader() {
  return (
    <header className="tk-header">
      <p className="page__eyebrow">Token</p>
      <h1 className="page__title">$TRIAGE</h1>
      <p className="page__lede">
        Hold $TRIAGE to pay less for every routed request, and earn it by submitting crypto scam tests
        that make the benchmark harder to fool.
      </p>
      <div className="lb-fresh" role="status">
        <span className="lb-fresh__item">
          <span className="status-dot" aria-hidden="true" />
          Pre-launch
        </span>
        <span className="lb-fresh__sep" aria-hidden="true" />
        <span className="lb-fresh__item lb-fresh__sample">Placeholder token · simulated balances &amp; rewards</span>
      </div>
    </header>
  );
}
