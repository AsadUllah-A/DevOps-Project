import { useEffect, useState } from 'react';

const CURRENT_YEAR = new Date().getFullYear();

export default function Footer() {
  const [version, setVersion] = useState('v1.0.3 - Live Change Version');

  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.version) setVersion(data.version);
      })
      .catch(() => {});
  }, []);

  return (
    <footer className="app-footer">
      <div className="footer-inner">
        <div className="footer-brand-col">
          <div className="brand-group">
            <img src="/logo.png" alt="PakCut Logo" className="brand-logo sm" />
            <div className="brand">
              Pak<span>Cut</span>
            </div>
          </div>
          <p className="muted-text">
            Smart Video Captioning &amp; Export Studio for Digital Creators.
          </p>
        </div>

        <div className="footer-meta">
          <span>&copy; {CURRENT_YEAR} PakCut &bull; All rights reserved</span>
          <strong className="version-pill">App Version: {version}</strong>
        </div>
      </div>
    </footer>
  );
}
