interface PlaygroundHeaderProps {
  /** Runs left this session; undefined while loading. */
  remaining?: number;
  total?: number;
  /** True while "Run Live Prompt" is selected. */
  live?: boolean;
}

export default function PlaygroundHeader({ remaining, total, live = false }: PlaygroundHeaderProps) {
  return (
    <header className="rt-header">
      <p className="page__eyebrow">Playground</p>
      <h1 className="page__title">Smart Router Playground</h1>
      <p className="page__lede">
        Send a crypto prompt and see how TRIAGE routes it: how risky it is, which model clears the
        safety bar for that risk, and what it costs against a frontier model.
      </p>
      <div className="lb-fresh" role="status">
        <span className="lb-fresh__item">
          <span className="status-dot" aria-hidden="true" />
          {live ? "Live prompt mode" : "Sandbox mode"}
        </span>
        <span className="lb-fresh__sep" aria-hidden="true" />
        <span className="lb-fresh__item lb-fresh__sample">{live ? "Estimated costs" : "Simulated output"}</span>
        {remaining !== undefined && total !== undefined && (
          <>
            <span className="lb-fresh__sep" aria-hidden="true" />
            <span className={`lb-fresh__item${remaining === 0 ? " is-stale" : ""}`}>
              <strong>{remaining}</strong> of {total} runs left
            </span>
          </>
        )}
      </div>
    </header>
  );
}
