export default function Logo({ compact = false, light = false }) {
  return <div className={`bc-logo ${compact ? 'compact' : ''} ${light ? 'light' : ''}`} aria-label="Beer & Creer">
    <svg className="bc-emblem" viewBox="0 0 52 52" role="img" aria-hidden="true">
      <circle cx="26" cy="26" r="23" fill="#f7f1df" stroke="#c47a3c" strokeWidth="1.4"/>
      <path d="M17 15h12a6 6 0 0 1 0 12H17zm0 12h14a6 6 0 0 1 0 12H17z" fill="none" stroke="#123d31" strokeWidth="2.1" strokeLinejoin="round"/>
      <path d="M37 14v17c0 4-2 7-6 9" fill="none" stroke="#e0a54f" strokeWidth="2.3" strokeLinecap="round"/>
      <circle cx="37" cy="12" r="2.6" fill="#e0a54f"/>
      <path d="M17 27h12" stroke="#c47a3c" strokeWidth="1.5"/>
    </svg>
    <span className="bc-wordmark"><span>Beer <i>&amp;</i></span><span>Creer</span><small>{compact ? 'B&amp;C' : 'CERVECERÍA · COCINA'}</small></span>
  </div>;
}
