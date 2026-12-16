import { useEffect, useState } from 'react';

export default function Footer() {
  const [version, setVersion] = useState('v1.0.2');

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (data?.version) setVersion(data.version);
      })
      .catch(() => {});
  }, []);

  return (
    <footer style={{ marginTop: '2rem', padding: '1rem', borderTop: '1px solid #333', textAlign: 'center' }}>
      <strong>App Version: {version}</strong>
    </footer>
  );
}
