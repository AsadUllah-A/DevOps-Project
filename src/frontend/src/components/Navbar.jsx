import { useState } from 'react';

export default function Navbar({ publicView, onNavigate }) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="nav">
      <div className="nav-inner">
        <button
          type="button"
          className="brand-group brand-btn"
          onClick={() => onNavigate('home')}
        >
          <img src="/logo.png" alt="PakCut Logo" className="brand-logo" />
          <span className="brand">
            Pak<span>Cut</span>
          </span>
        </button>

        <div className="nav-actions">
          {publicView === 'home' && (
            <button
              type="button"
              className="btn-primary btn-pill"
              onClick={() => onNavigate('login')}
            >
              Login
            </button>
          )}
        </div>

        <button
          type="button"
          className="mobile-menu-toggle"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
        >
          {menuOpen ? '✕' : '☰'}
        </button>
      </div>

      {menuOpen && (
        <div className="mobile-nav-drawer">
          <button
            type="button"
            className="btn-primary btn-block"
            onClick={() => {
              setMenuOpen(false);
              onNavigate('login');
            }}
          >
            Login
          </button>
        </div>
      )}
    </header>
  );
}
