import { useCallback, useEffect, useRef, useState } from 'react';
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

  // Captions, Style & Fonts state (D2-A3)
  const [captionStatus, setCaptionStatus] = useState('idle');
  const [segments, setSegments] = useState([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [style, setStyle] = useState({
    language_mode: 'roman',
    font_family: 'Noto Nastaliq Urdu, sans-serif',
    font_size: 24,
    color: '#FFFFFF',
    position: 'bottom',
  });
  const [fonts, setFonts] = useState([]);
  const [fontFile, setFontFile] = useState(null);
  const [fontName, setFontName] = useState('');
  const videoRef = useRef(null);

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

  const loadFonts = useCallback(() => {
    if (!token) return;
    fetch('/api/fonts', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : []))
      .then(async (list) => {
        setFonts(list);
        for (const f of list) {
          try {
            if (typeof FontFace !== 'undefined') {
              const face = new FontFace(f.name, `url(${f.url})`);
              const loaded = await face.load();
              document.fonts.add(loaded);
            }
          } catch {
            // Ignore font load errors in headless tests
          }
        }
      })
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (user) {
      loadVideos();
      loadFonts();
    }
  }, [user, loadVideos, loadFonts]);

  const loadCaptionsAndStyle = useCallback(
    (videoId) => {
      if (!token || !videoId) return;
      fetch(`/api/videos/${videoId}/captions`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) {
            setCaptionStatus(data.status || 'idle');
            setSegments(data.segments || []);
          }
        })
        .catch(() => {});

      fetch(`/api/videos/${videoId}/caption-style`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) setStyle(data);
        })
        .catch(() => {});
    },
    [token]
  );

  useEffect(() => {
    if (!selectedVideo) return;
    loadCaptionsAndStyle(selectedVideo.id);
  }, [selectedVideo, loadCaptionsAndStyle]);

  useEffect(() => {
    if (!selectedVideo || (captionStatus !== 'pending' && captionStatus !== 'processing')) return;
    const timer = setInterval(() => loadCaptionsAndStyle(selectedVideo.id), 2000);
    return () => clearInterval(timer);
  }, [selectedVideo, captionStatus, loadCaptionsAndStyle]);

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

  const handleGenerateCaptions = async () => {
    if (!selectedVideo) return;
    setError('');
    setCaptionStatus('pending');
    const res = await fetch(`/api/videos/${selectedVideo.id}/captions/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      loadCaptionsAndStyle(selectedVideo.id);
    } else {
      setError('Failed to start caption generation');
    }
  };

  const handleSegmentChange = (segId, field, value) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === segId ? { ...s, [field]: value } : s))
    );
  };

  const handleSaveSegment = async (seg) => {
    const res = await fetch(`/api/captions/${seg.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text_urdu: seg.text_urdu, text_roman: seg.text_roman }),
    });
    if (!res.ok) setError('Could not save caption edit');
  };

  const handleSaveStyle = async (updatedStyle) => {
    setStyle(updatedStyle);
    if (!selectedVideo) return;
    await fetch(`/api/videos/${selectedVideo.id}/caption-style`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(updatedStyle),
    });
  };

  const handleFontUpload = async (e) => {
    e.preventDefault();
    if (!fontFile) return;
    const formData = new FormData();
    formData.append('file', fontFile);
    if (fontName.trim()) formData.append('name', fontName.trim());
    const res = await fetch('/api/fonts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    if (res.ok) {
      setFontFile(null);
      setFontName('');
      loadFonts();
    } else {
      const data = await res.json();
      setError(data.detail || 'Font upload failed');
    }
  };

  const activeSegment = segments.find(
    (s) => currentTime >= s.start_sec && currentTime <= s.end_sec
  ) || segments[0];

  const activeCaptionText = activeSegment
    ? style.language_mode === 'urdu'
      ? activeSegment.text_urdu
      : activeSegment.text_roman
    : '';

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
                <button className="secondary" onClick={() => setSelectedVideo(null)}>Close Studio</button>
              </div>

              <div className="player-wrapper">
                <video
                  ref={videoRef}
                  controls
                  width="100%"
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  src={`/api/videos/${selectedVideo.id}/file?token=${token}`}
                />
                {activeCaptionText && (
                  <div
                    className={`caption-overlay ${style.position}`}
                    dir={style.language_mode === 'urdu' ? 'rtl' : 'ltr'}
                    style={{
                      fontFamily: style.font_family,
                      fontSize: `${style.font_size}px`,
                      color: style.color,
                    }}
                  >
                    {activeCaptionText}
                  </div>
                )}
              </div>

              <div style={{ marginTop: '1rem', display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" onClick={handleGenerateCaptions}>
                  Generate Captions ({captionStatus})
                </button>
                <button
                  type="button"
                  className={style.language_mode === 'roman' ? '' : 'secondary'}
                  onClick={() => handleSaveStyle({ ...style, language_mode: 'roman' })}
                >
                  Roman Urdu Mode
                </button>
                <button
                  type="button"
                  className={style.language_mode === 'urdu' ? '' : 'secondary'}
                  onClick={() => handleSaveStyle({ ...style, language_mode: 'urdu' })}
                >
                  Urdu Mode (اردو)
                </button>
              </div>

              <div className="grid-2" style={{ marginTop: '1.2rem' }}>
                <div>
                  <h4>Caption Style & Custom Fonts</h4>
                  <label>Font Family</label>
                  <select
                    value={style.font_family}
                    onChange={(e) => handleSaveStyle({ ...style, font_family: e.target.value })}
                  >
                    <option value="Noto Nastaliq Urdu, sans-serif">Noto Nastaliq Urdu</option>
                    <option value="sans-serif">Clean Sans-Serif</option>
                    <option value="serif">Classic Serif</option>
                    {fonts.map((f) => (
                      <option key={f.id} value={f.name}>{f.name} (Custom)</option>
                    ))}
                  </select>

                  <label>Font Size ({style.font_size}px)</label>
                  <input
                    type="number"
                    min="12"
                    max="72"
                    value={style.font_size}
                    onChange={(e) => handleSaveStyle({ ...style, font_size: Number(e.target.value) })}
                  />

                  <label>Text Color</label>
                  <input
                    type="color"
                    value={style.color}
                    onChange={(e) => handleSaveStyle({ ...style, color: e.target.value })}
                  />

                  <label>Overlay Position</label>
                  <select
                    value={style.position}
                    onChange={(e) => handleSaveStyle({ ...style, position: e.target.value })}
                  >
                    <option value="bottom">Bottom</option>
                    <option value="center">Center</option>
                    <option value="top">Top</option>
                  </select>

                  <form onSubmit={handleFontUpload} style={{ marginTop: '0.8rem' }}>
                    <strong>Upload Custom Font (.ttf, .otf, .woff2)</strong>
                    <input
                      type="text"
                      placeholder="Font display name"
                      value={fontName}
                      onChange={(e) => setFontName(e.target.value)}
                    />
                    <input
                      type="file"
                      accept=".ttf,.otf,.woff2"
                      onChange={(e) => setFontFile(e.target.files?.[0] || null)}
                    />
                    <button type="submit">Upload Font</button>
                  </form>
                </div>

                <div>
                  <h4>Caption Segments ({segments.length})</h4>
                  {segments.length === 0 ? (
                    <p style={{ color: '#94a3b8' }}>Click "Generate Captions" to transcribe Urdu & Roman Urdu.</p>
                  ) : (
                    segments.map((seg) => (
                      <div className="segment-row" key={seg.id}>
                        <div style={{ fontSize: '0.8rem', color: '#38bdf8', marginBottom: '0.4rem' }}>
                          {seg.start_sec}s — {seg.end_sec}s
                        </div>
                        <input
                          dir="rtl"
                          value={seg.text_urdu}
                          onChange={(e) => handleSegmentChange(seg.id, 'text_urdu', e.target.value)}
                          placeholder="Urdu text"
                        />
                        <input
                          value={seg.text_roman}
                          onChange={(e) => handleSegmentChange(seg.id, 'text_roman', e.target.value)}
                          placeholder="Roman Urdu text"
                        />
                        <button type="button" onClick={() => handleSaveSegment(seg)}>
                          Save Edit
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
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
                  <button onClick={() => setSelectedVideo(v)}>Open Caption Studio</button>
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