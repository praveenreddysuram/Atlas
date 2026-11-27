const BrandPanel = () => {
  return (
    <aside className="brand-panel">
      <div className="brand-logo">
        <span className="logo-mark" aria-hidden="true">
          A
        </span>
        <span>atlas</span>
      </div>

      <div className="brand-copy">
        <h2>Everything you need, in one calm place.</h2>
        <p>
          Organize your work, keep your team in sync, and move faster with a
          simple workspace built for focus.
        </p>
      </div>

      <div className="brand-testimonial">
        <div className="avatar-row" aria-hidden="true">
          <span>JD</span>
          <span>MK</span>
          <span>RS</span>
        </div>
        <p>“We set up in minutes and never looked back.”</p>
        <small>Trusted by 2,000+ teams</small>
      </div>

      <div className="brand-grid" aria-hidden="true" />
    </aside>
  )
}

export default BrandPanel
