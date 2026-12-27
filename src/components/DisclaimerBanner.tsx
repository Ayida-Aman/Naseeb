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
          <strong>Find Your Naseeb</strong> (naseeb.one) is a draft product concept
          preview &mdash; not a fatwa, legal opinion, or live service. Any religious
          rulings require formal review by a qualified scholar board. No accounts,
          matching, or database mutations exist in this shell.
        </p>
      </div>
    </aside>
  );
}
