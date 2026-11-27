import BrandPanel from './BrandPanel.jsx'

const AuthLayout = ({ title, subtitle, children, footer }) => {
  return (
    <main className="auth-shell">
      <BrandPanel />

      <section className="auth-panel">
        <div className="auth-card">
          <header className="auth-heading">
            <p className="eyebrow">Welcome</p>
            <h1>{title}</h1>
            <p className="subtitle">{subtitle}</p>
          </header>

          {children}

          <footer className="auth-footer">{footer}</footer>
        </div>
      </section>
    </main>
  )
}

export default AuthLayout
