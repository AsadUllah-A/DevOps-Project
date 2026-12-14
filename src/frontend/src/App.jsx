import { useCallback, useEffect, useState } from 'react';
import Footer from './components/Footer';
import './App.css';

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('pakcut_token') || '');
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [videos, setVideos] = useState([]);
  const [selectedVideo, setSelectedVideo] = useState(null);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const logout = useCallback(() => {
    localStorage.removeItem('pakcut_token');
    setToken('');
    setUser(null);
    setVideos([]);
    setSelectedVideo(null);
  }, []);

  useEffect(() => {
    if (!token) return;
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => setUser(data))
      .catch(() => logout());
  }, [token, logout]);

  const loadVideos = useCallback(() => {
    if (!token) return;
    fetch('/api/videos', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setVideos(data))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (user) loadVideos();
  }, [user, loadVideos]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email || !password || (authMode === 'register' && !displayName)) {
      setError('Please fill in all required fields.');
      return;
    }
    setLoading(true);
    try {
      if (authMode === 'register') {
        const regRes = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, display_name: displayName, password }),
        });
        const regData = await regRes.json();
        if (!regRes.ok) throw new Error(regData.detail || 'Registration failed');
      }

      const loginRes = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const loginData = await loginRes.json();
      if (!loginRes.ok) throw new Error(loginData.detail || 'Login failed');

      localStorage.setItem('pakcut_token', loginData.access_token);
      setToken(loginData.access_token);
      setUser(loginData.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please choose an mp4, mov, or webm file.');
      return;
    }
    setError('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (title.trim()) formData.append('title', title.trim());

      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Upload failed');

      setTitle('');
      setFile(null);
      loadVideos();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="container">
      <nav className="nav">
        <div className="brand">PakCut — Desi AI Video Studio</div>
        {user && (
          <div>
            <span>Salam, {user.display_name}</span>
            <button className="secondary" onClick={logout}>Logout</button>
          </div>
        )}
      </nav>

      {error && <div className="error" role="alert">{error}</div>}

      {!user ? (
        <div className="card" style={{ maxWidth: '420px', margin: '2rem auto' }}>
          <div className="tabs">
            <button
              type="button"
              className={authMode === 'login' ? '' : 'secondary'}
              onClick={() => { setAuthMode('login'); setError(''); }}
            >
              Login
            </button>
            <button
              type="button"
              className={authMode === 'register' ? '' : 'secondary'}
              onClick={() => { setAuthMode('register'); setError(''); }}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleAuthSubmit}>
            {authMode === 'register' && (
              <input
                type="text"
                placeholder="Display Name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            )}
            <input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <input
              type="password"
              placeholder="Password (min 6 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="submit" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>
      ) : (
        <>
          {selectedVideo && (
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.8rem' }}>
                <h3 style={{ margin: 0 }}>{selectedVideo.title}</h3>
                <button className="secondary" onClick={() => setSelectedVideo(null)}>Close Player</button>
              </div>
              <video
                controls
                width="100%"
                src={`/api/videos/${selectedVideo.id}/file?token=${token}`}
                style={{ borderRadius: '8px', background: '#000' }}
              />
            </div>
          )}

          <div className="card">
            <h3>Upload Raw Footage</h3>
            <form onSubmit={handleUpload}>
              <input
                type="text"
                placeholder="Video Title (optional)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <button type="submit" disabled={uploading}>
                {uploading ? 'Uploading...' : 'Upload Video'}
              </button>
            </form>
          </div>

          <div className="card">
            <h3>Your Videos ({videos.length})</h3>
            {videos.length === 0 ? (
              <p style={{ color: '#94a3b8' }}>No videos uploaded yet.</p>
            ) : (
              videos.map((v) => (
                <div className="video-item" key={v.id}>
                  <div>
                    <strong>{v.title}</strong>
                    <div style={{ fontSize: '0.85rem', color: '#94a3b8' }}>
                      {v.original_filename} • {(v.size_bytes / (1024 * 1024)).toFixed(2)} MB
                    </div>
                  </div>
                  <button onClick={() => setSelectedVideo(v)}>Open & Play</button>
                </div>
              ))
            )}
          </div>
        </>
      )}

      <Footer />
    </div>
  );
}