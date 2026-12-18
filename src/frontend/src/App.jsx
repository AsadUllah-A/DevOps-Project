import { useCallback, useEffect, useRef, useState } from 'react';
import AuthScreen from './components/AuthScreen';
import CaptionStudio from './components/CaptionStudio';
import Dashboard from './components/Dashboard';
import Footer from './components/Footer';
import HomePage from './components/HomePage';
import Navbar from './components/Navbar';
import UploadPage from './components/UploadPage';
import './App.css';

const DEFAULT_STYLE = {
  language_mode: 'roman',
  font_family: 'Noto Nastaliq Urdu, sans-serif',
  font_size: 24,
  color: '#FFFFFF',
  position: 'bottom',
};

const MAX_UPLOAD_MB = 150;

async function parseApiError(res, fallback) {
  if (res.status === 413) {
    return `Video file is too large. Maximum allowed size is ${MAX_UPLOAD_MB} MB.`;
  }
  const text = await res.text().catch(() => '');
  if (!text) return fallback;
  try {
    const parsed = JSON.parse(text);
    return parsed?.detail || fallback;
  } catch {
    return res.status >= 500 ? `${fallback} (Server error ${res.status})` : fallback;
  }
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('pakcut_token') || '');
  const [user, setUser] = useState(null);
  const [publicView, setPublicView] = useState('home');
  const [appPage, setAppPage] = useState('dashboard');
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const [videos, setVideos] = useState([]);
  const [selectedVideo, setSelectedVideo] = useState(null);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [captionStatus, setCaptionStatus] = useState('idle');
  const [captionProgress, setCaptionProgress] = useState(0);
  const [captionError, setCaptionError] = useState('');
  const [speakingLanguage, setSpeakingLanguage] = useState('urdu_english_mix');
  const [segments, setSegments] = useState([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [style, setStyle] = useState(DEFAULT_STYLE);
  const [fonts, setFonts] = useState([]);
  const [fontFile, setFontFile] = useState(null);
  const [fontName, setFontName] = useState('');
  const [savingSegmentId, setSavingSegmentId] = useState(null);
  const [savedSegmentId, setSavedSegmentId] = useState(null);
  const [exportingVideo, setExportingVideo] = useState(false);
  const videoRef = useRef(null);

  const logout = useCallback(() => {
    localStorage.removeItem('pakcut_token');
    setToken('');
    setUser(null);
    setPublicView('home');
    setAppPage('dashboard');
    setVideos([]);
    setSelectedVideo(null);
    setSegments([]);
    setNotice('');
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
      .then((data) => {
        if (Array.isArray(data)) setVideos(data);
      })
      .catch(() => {});
  }, [token]);

  const loadFonts = useCallback(() => {
    if (!token) return;
    fetch('/api/fonts', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : []))
      .then(async (list) => {
        if (!Array.isArray(list)) return;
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
          if (!data) return;
          const nextStatus = data.status || 'idle';
          setCaptionStatus(nextStatus);
          setCaptionProgress(Number(data.progress || 0));
          setCaptionError(data.error || '');
          if (data.speaking_language) setSpeakingLanguage(data.speaking_language);
          setSegments(Array.isArray(data.segments) ? data.segments : []);
          setVideos((prev) =>
            prev.map((v) =>
              v.id === videoId && v.caption_status !== nextStatus
                ? { ...v, caption_status: nextStatus }
                : v
            )
          );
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

  const handleSelectVideo = useCallback((video) => {
    setCurrentTime(0);
    setCaptionError('');
    setSelectedVideo(video);
    setAppPage('studio');
  }, []);

  const handleGoToDashboard = useCallback(() => {
    setSelectedVideo(null);
    setError('');
    setAppPage('dashboard');
  }, []);

  const handleGoToVideos = useCallback(() => {
    setSelectedVideo(null);
    setError('');
    setAppPage('videos');
  }, []);

  useEffect(() => {
    if (!selectedVideo || (captionStatus !== 'pending' && captionStatus !== 'processing')) return;
    const timer = setInterval(() => loadCaptionsAndStyle(selectedVideo.id), 1500);
    return () => clearInterval(timer);
  }, [selectedVideo, captionStatus, loadCaptionsAndStyle]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const handleNavigatePublic = useCallback((view) => {
    setError('');
    if (view === 'register') {
      setAuthMode('register');
      setPublicView('register');
    } else if (view === 'login') {
      setAuthMode('login');
      setPublicView('login');
    } else {
      setPublicView('home');
    }
  }, []);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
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
        if (!regRes.ok) throw new Error(await parseApiError(regRes, 'Registration failed'));
      }

      const loginRes = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!loginRes.ok) throw new Error(await parseApiError(loginRes, 'Login failed'));
      const loginData = await loginRes.json();

      localStorage.setItem('pakcut_token', loginData.access_token);
      setToken(loginData.access_token);
      setUser(loginData.user);
      setAppPage('dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please choose an mp4, mov, webm, mkv, or m4v file.');
      return;
    }
    if (file.size === 0) {
      setError('Selected video file is empty.');
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`Video file exceeds the ${MAX_UPLOAD_MB} MB upload limit.`);
      return;
    }
    setError('');
    setNotice('');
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
      if (!res.ok) throw new Error(await parseApiError(res, 'Upload failed'));
      const data = await res.json();

      setTitle('');
      setFile(null);
      setNotice(`Uploaded "${data.title}" successfully.`);
      loadVideos();
      handleSelectVideo(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteVideo = async (videoId) => {
    setError('');
    try {
      const res = await fetch(`/api/videos/${videoId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Could not delete video');
      }
      if (selectedVideo?.id === videoId) {
        setSelectedVideo(null);
        setSegments([]);
        setAppPage('videos');
      }
      setNotice('Video deleted.');
      loadVideos();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleGenerateCaptions = async () => {
    if (!selectedVideo) return;
    setError('');
    setCaptionError('');
    setCaptionStatus('pending');
    setCaptionProgress(5);
    const captionMode =
      speakingLanguage === 'english'
        ? 'english'
        : style.language_mode === 'urdu'
          ? 'urdu'
          : 'roman';

    try {
      const res = await fetch(`/api/videos/${selectedVideo.id}/captions/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          speaking_language: speakingLanguage,
          caption_language: captionMode,
        }),
      });
      if (res.ok) {
        loadCaptionsAndStyle(selectedVideo.id);
        loadVideos();
      } else {
        const data = await res.json().catch(() => ({}));
        setCaptionStatus('failed');
        setError(data.detail || 'Failed to start caption generation');
      }
    } catch {
      setCaptionStatus('failed');
      setError('Network error starting caption generation');
    }
  };

  const handleSegmentChange = (segId, field, value) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === segId ? { ...s, [field]: value } : s))
    );
  };

  const handleSaveSegment = async (seg) => {
    setError('');
    setSavingSegmentId(seg.id);
    try {
      const res = await fetch(`/api/captions/${seg.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          start_sec: seg.start_sec,
          end_sec: seg.end_sec,
          text_urdu: seg.text_urdu,
          text_roman: seg.text_roman,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Could not save caption edit');
      }
      setSavedSegmentId(seg.id);
      setTimeout(() => {
        setSavedSegmentId((prev) => (prev === seg.id ? null : prev));
      }, 2000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSegmentId(null);
    }
  };

  const handleAddSegment = async (payload) => {
    if (!selectedVideo) return false;
    setError('');
    try {
      const res = await fetch(`/api/videos/${selectedVideo.id}/captions/segments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Could not create caption cue');
      }
      const created = await res.json();
      setSegments((prev) =>
        [...prev, created].sort((a, b) => a.start_sec - b.start_sec)
      );
      setNotice('Caption cue added.');
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };

  const handleDeleteSegment = async (segId) => {
    setError('');
    try {
      const res = await fetch(`/api/captions/${segId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Could not delete caption cue');
      setSegments((prev) => prev.filter((s) => s.id !== segId));
      setNotice('Caption cue deleted.');
    } catch (err) {
      setError(err.message);
    }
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
    if (!fontFile) {
      setError('Choose a .ttf, .otf, or .woff2 font file first.');
      return;
    }
    setError('');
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
      setNotice('Custom font uploaded.');
      loadFonts();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.detail || 'Font upload failed');
    }
  };

  const triggerDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExport = async (format) => {
    if (!selectedVideo) return;
    setError('');
    try {
      const mode = style.language_mode || 'roman';
      const res = await fetch(
        `/api/videos/${selectedVideo.id}/captions/export?format=${format}&mode=${mode}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `Could not export .${format} captions`);
      }
      const blob = await res.blob();
      triggerDownload(blob, `pakcut-video-${selectedVideo.id}.${format}`);
      setNotice(`Exported ${format.toUpperCase()} subtitles.`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleExportVideo = async () => {
    if (!selectedVideo) return;
    setError('');
    setNotice('');
    setExportingVideo(true);
    try {
      const res = await fetch(`/api/videos/${selectedVideo.id}/export-video`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: style.language_mode || 'roman',
          font_family: style.font_family,
          font_size: style.font_size,
          color: style.color,
          position: style.position,
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, 'Could not export captioned video'));
      }
      const blob = await res.blob();
      triggerDownload(blob, `pakcut-captioned-${selectedVideo.id}.mp4`);
      setNotice('Exported captioned MP4 video successfully.');
    } catch (err) {
      setError(err.message);
    } finally {
      setExportingVideo(false);
    }
  };

  return (
    <div className="app-shell">
      {!user ? (
        <>
          <Navbar publicView={publicView} onNavigate={handleNavigatePublic} />

          <main className="main-content">
            {error && (
              <div className="banner-error" role="alert">
                <span>{error}</span>
                <button
                  type="button"
                  className="ghost-inline-btn"
                  onClick={() => setError('')}
                  aria-label="Dismiss error"
                >
                  ✕
                </button>
              </div>
            )}

            {publicView === 'home' ? (
              <HomePage onGoToLogin={() => handleNavigatePublic('login')} />
            ) : (
              <AuthScreen
                mode={authMode}
                onSwitchMode={(next) => handleNavigatePublic(next)}
                onBackHome={() => handleNavigatePublic('home')}
                email={email}
                setEmail={setEmail}
                displayName={displayName}
                setDisplayName={setDisplayName}
                password={password}
                setPassword={setPassword}
                loading={loading}
                onSubmit={handleAuthSubmit}
              />
            )}
          </main>

          <Footer />
        </>
      ) : (
        <div className="workspace-shell">
          <aside className="workspace-sidebar" aria-label="Workspace sidebar">
            <div className="sidebar-top">
              <button
                type="button"
                className="sidebar-brand brand-btn"
                onClick={handleGoToDashboard}
              >
                <img src="/logo.png" alt="PakCut Logo" className="brand-logo" />
                <span className="brand">
                  Pak<span>Cut</span>
                </span>
              </button>

              <div className="sidebar-section-label">WORKSPACE</div>
              <nav className="sidebar-nav" aria-label="Workspace navigation">
                <button
                  type="button"
                  className={`sidebar-link ${appPage === 'dashboard' ? 'active' : ''}`}
                  onClick={handleGoToDashboard}
                >
                  Dashboard
                </button>
                <button
                  type="button"
                  className={`sidebar-link ${appPage === 'videos' ? 'active' : ''}`}
                  onClick={handleGoToVideos}
                >
                  My Videos ({videos.length})
                </button>
              </nav>
            </div>

            <div className="sidebar-user">
              <div className="sidebar-user-info">
                <span className="sidebar-avatar" aria-hidden="true">
                  {(user.display_name || 'U').slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <strong>Salam, {user.display_name}</strong>
                  <span className="muted-text">Creator Studio</span>
                </div>
              </div>
              <button type="button" className="btn-secondary btn-sm" onClick={logout}>
                Logout
              </button>
            </div>
          </aside>

          <div className="workspace-body">
            <main className="main-content workspace-main">
              {error && (
                <div className="banner-error" role="alert">
                  <span>{error}</span>
                  <button
                    type="button"
                    className="ghost-inline-btn"
                    onClick={() => setError('')}
                    aria-label="Dismiss error"
                  >
                    ✕
                  </button>
                </div>
              )}

              {notice && (
                <div className="banner-success" role="status">
                  <span>{notice}</span>
                </div>
              )}

              {appPage === 'videos' ? (
                <Dashboard
                  videos={videos}
                  onGoToUpload={handleGoToDashboard}
                  onSelectVideo={handleSelectVideo}
                  onDeleteVideo={handleDeleteVideo}
                />
              ) : appPage === 'studio' && selectedVideo ? (
                <CaptionStudio
                  video={selectedVideo}
                  token={token}
                  videoRef={videoRef}
                  currentTime={currentTime}
                  setCurrentTime={setCurrentTime}
                  captionStatus={captionStatus}
                  captionProgress={captionProgress}
                  captionError={captionError}
                  speakingLanguage={speakingLanguage}
                  setSpeakingLanguage={setSpeakingLanguage}
                  segments={segments}
                  style={style}
                  fonts={fonts}
                  fontFile={fontFile}
                  setFontFile={setFontFile}
                  fontName={fontName}
                  setFontName={setFontName}
                  savingSegmentId={savingSegmentId}
                  savedSegmentId={savedSegmentId}
                  exportingVideo={exportingVideo}
                  onClose={handleGoToVideos}
                  onGenerate={handleGenerateCaptions}
                  onSegmentChange={handleSegmentChange}
                  onSaveSegment={handleSaveSegment}
                  onAddSegment={handleAddSegment}
                  onDeleteSegment={handleDeleteSegment}
                  onSaveStyle={handleSaveStyle}
                  onFontUpload={handleFontUpload}
                  onExport={handleExport}
                  onExportVideo={handleExportVideo}
                />
              ) : (
                <UploadPage
                  title={title}
                  setTitle={setTitle}
                  file={file}
                  setFile={setFile}
                  uploading={uploading}
                  onUpload={handleUpload}
                />
              )}
            </main>

            <Footer />
          </div>
        </div>
      )}
    </div>
  );
}
