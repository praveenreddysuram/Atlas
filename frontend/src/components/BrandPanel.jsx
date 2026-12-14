import { Link } from 'react-router-dom'
export default function BrandPanel() {
  return <aside className="brand-panel">
    <Link to="/" className="brand-logo"><span className="logo-mark">A</span><span>Atlas AI</span></Link>
    <div className="brand-copy"><p className="brand-eyebrow">A SPACE FOR YOUR CURIOSITY</p><h2>Big ideas start<br/>with a conversation.</h2><p>Your thinking partner for writing, learning, coding, and figuring out what comes next.</p></div>
    <div className="brand-bottom">A little curiosity. A world of possibilities.</div>
    <div className="brand-grid" aria-hidden="true" />
  </aside>
}
