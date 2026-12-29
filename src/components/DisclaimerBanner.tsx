export function DisclaimerBanner() {
  return (
    <aside
      className="disclaimer-banner"
      role="note"
      aria-label="Draft specification and non-fatwa disclaimer"
    >
      <div className="wrap disclaimer-banner__inner">
        <span className="disclaimer-badge">Draft spec &middot; Non-fatwa</span>
        <p className="disclaimer-banner__text">
          <strong>Find Your Naseeb</strong> is a hackathon prototype &mdash; not
          a fatwa, legal opinion, or Sharia-certified service. All religious
          policies require formal review by qualified scholars. Identity
          verification is a manual prototype workflow.
        </p>
      </div>
    </aside>
  );
}
