import { useCallback, useEffect, useRef, useState } from 'react';
import AuthScreen from './components/AuthScreen';
import CaptionStudio from './components/CaptionStudio';
import Dashboard from './components/Dashboard';
import Footer from './components/Footer';
import './App.css';

const DEFAULT_STYLE = {
  language_mode: 'roman',
  font_family: 'Noto Nastaliq Urdu, sans-serif',
  font_size: 24,
  color: '#FFFFFF',
  position: 'bottom',
};

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('pakcut_token') || '');
  const [user, setUser] = useState(null);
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
  const [captionModel, setCaptionModel] = useState('openai/whisper-small');
  const [speakingLanguage, setSpeakingLanguage] = useState('urdu_english_mix');
  const [segments, setSegments] = useState([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [style, setStyle] = useState(DEFAULT_STYLE);
  const [fonts, setFonts] = useState([]);
  const [fontFile, setFontFile] = useState(null);
  const [fontName, setFontName] = useState('');
  const [savingSegmentId, setSavingSegmentId] = useState(null);
  const [savedSegmentId, setSavedSegmentId] = useState(null);
  const videoRef = useRef(null);

  const logout = useCallback(() => {
    localStorage.removeItem('pakcut_token');
    setToken('');
    setUser(null);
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
          if (data.model) setCaptionModel(data.model);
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
      setError('Please choose an mp4, mov, webm, or mkv file.');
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
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Upload failed');

      setTitle('');
      setFile(null);
      setNotice(`Uploaded "${data.title}" successfully.`);
      loadVideos();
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
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `pakcut-video-${selectedVideo.id}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${format.toUpperCase()} subtitles.`);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="app-shell">
      <header className="nav">
        <div className="nav-inner">
          <div className="brand-group">
            <span className="brand-mark" aria-hidden="true">
              PK
            </span>
            <div>
              <div className="brand">
                Pak<span>Cut</span> Studio
              </div>
              <div className="brand-sub">Desi AI Video &amp; Caption Studio</div>
            </div>
          </div>

          {user && (
            <div className="nav-user">
              <span className="user-pill">Salam, {user.display_name}</span>
              <button type="button" className="btn-secondary" onClick={logout}>
                Logout
              </button>
            </div>
          )}
        </div>
      </header>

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

        {notice && (
          <div className="banner-success" role="status">
            <span>{notice}</span>
          </div>
        )}

        {!user ? (
          <AuthScreen
            authMode={authMode}
            setAuthMode={setAuthMode}
            email={email}
            setEmail={setEmail}
            displayName={displayName}
            setDisplayName={setDisplayName}
            password={password}
            setPassword={setPassword}
            loading={loading}
            onSubmit={handleAuthSubmit}
            onClearError={() => setError('')}
          />
        ) : (
          <div className="workspace-stack">
            {selectedVideo && (
              <CaptionStudio
                video={selectedVideo}
                token={token}
                videoRef={videoRef}
                currentTime={currentTime}
                setCurrentTime={setCurrentTime}
                captionStatus={captionStatus}
                captionProgress={captionProgress}
                captionError={captionError}
                captionModel={captionModel}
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
                onClose={() => setSelectedVideo(null)}
                onGenerate={handleGenerateCaptions}
                onSegmentChange={handleSegmentChange}
                onSaveSegment={handleSaveSegment}
                onAddSegment={handleAddSegment}
                onDeleteSegment={handleDeleteSegment}
                onSaveStyle={handleSaveStyle}
                onFontUpload={handleFontUpload}
                onExport={handleExport}
              />
            )}

            <Dashboard
              videos={videos}
              title={title}
              setTitle={setTitle}
              file={file}
              setFile={setFile}
              uploading={uploading}
              onUpload={handleUpload}
              onSelectVideo={handleSelectVideo}
              onDeleteVideo={handleDeleteVideo}
              selectedVideoId={selectedVideo?.id || null}
              videosLoading={false}
            />
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
