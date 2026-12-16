import { useEffect, useState } from 'react';

export default function Footer() {
  const [version, setVersion] = useState('v1.0.1');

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
        <span>PakCut Studio &bull; Powered by OpenAI Whisper Small</span>
        <strong className="version-pill">App Version: {version}</strong>
      </div>
    </footer>
  );
}
