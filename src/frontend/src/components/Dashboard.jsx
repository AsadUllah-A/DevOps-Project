import { useMemo, useRef, useState } from 'react';

const STATUS_LABELS = {
  done: { label: 'Ready', tone: 'success' },
  processing: { label: 'Processing', tone: 'info' },
  pending: { label: 'Queued', tone: 'info' },
  failed: { label: 'Failed', tone: 'danger' },
  idle: { label: 'Not Captioned', tone: 'neutral' },
};

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.00 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.01) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${mb.toFixed(2)} MB`;
}

export default function Dashboard({
  videos,
  title,
  setTitle,
  file,
  setFile,
  uploading,
  onUpload,
  onSelectVideo,
  onDeleteVideo,
  selectedVideoId,
  videosLoading,
}) {
  const fileInputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const stats = useMemo(() => {
    const ready = videos.filter((v) => v.caption_status === 'done').length;
    const active = videos.filter(
      (v) => v.caption_status === 'pending' || v.caption_status === 'processing'
    ).length;
    return { total: videos.length, ready, active };
  }, [videos]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      const status = v.caption_status || 'idle';
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        (v.original_filename || '').toLowerCase().includes(q)
      );
    });
  }, [videos, searchQuery, statusFilter]);

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) setFile(dropped);
  };

  const handleDeleteConfirm = async (videoId) => {
    setDeletingId(videoId);
    try {
      await onDeleteVideo(videoId);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="dashboard-shell">
      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-label">Project Library</span>
          <strong className="stat-value">{stats.total}</strong>
          <span className="stat-sub">Uploaded videos</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Captioned Ready</span>
          <strong className="stat-value accent-text">{stats.ready}</strong>
          <span className="stat-sub">Synchronized &amp; exportable</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Speech Engine</span>
          <strong className="stat-value mono-val">Whisper Small</strong>
          <span className="stat-sub">openai/whisper-small &bull; UR / EN</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Subtitle Formats</span>
          <strong className="stat-value">SRT &amp; VTT</strong>
          <span className="stat-sub">Roman Urdu, Urdu &amp; English</span>
        </div>
      </div>

      <div className="dashboard-columns">
        <section className="card upload-card">
          <div className="card-header">
            <div>
              <h3>Upload Raw Footage</h3>
              <p className="muted-text">MP4, MOV, WebM, or MKV up to 50 MB</p>
            </div>
          </div>

          <form onSubmit={onUpload} className="stack-form">
            <div className="field">
              <label className="field-label" htmlFor="video-title-input">
                Project Title
              </label>
              <input
                id="video-title-input"
                type="text"
                placeholder="Video Title (optional)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div
              className={`dropzone ${dragActive ? 'drag-active' : ''} ${file ? 'has-file' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              aria-label="Choose video file"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mkv,.mp4,.mov,.webm"
                className="sr-file-input"
                aria-label="Upload video file"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <div className="dropzone-icon" aria-hidden="true">
                {file ? '✓' : '↑'}
              </div>
              {file ? (
                <div className="dropzone-copy">
                  <strong>{file.name}</strong>
                  <span>{formatFileSize(file.size)} &bull; Click to replace</span>
                </div>
              ) : (
                <div className="dropzone-copy">
                  <strong>Drop video here or click to browse</strong>
                  <span>Supports Urdu, English, and mixed speech</span>
                </div>
              )}
            </div>

            <button type="submit" className="btn-primary btn-block" disabled={uploading}>
              {uploading ? 'Uploading Video...' : 'Upload Video'}
            </button>
          </form>
        </section>

        <section className="card library-card">
          <div className="card-header library-header">
            <div>
              <h3>Your Videos ({videos.length})</h3>
              <p className="muted-text">Select a clip to generate, edit, or export subtitles</p>
            </div>
            <div className="library-controls">
              <input
                type="search"
                className="search-input"
                placeholder="Search videos..."
                aria-label="Search videos"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <select
                className="filter-select"
                aria-label="Filter by caption status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Status</option>
                <option value="done">Ready</option>
                <option value="processing">Processing</option>
                <option value="idle">Not Captioned</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>

          {videosLoading ? (
            <div className="empty-box">Loading your video library...</div>
          ) : videos.length === 0 ? (
            <div className="empty-box">
              <strong>No videos uploaded yet.</strong>
              <p className="muted-text">
                Upload a video clip on the left to start generating Whisper Small captions.
              </p>
            </div>
          ) : filteredVideos.length === 0 ? (
            <div className="empty-box">
              <strong>No matching videos found.</strong>
              <p className="muted-text">Try clearing your search query or status filter.</p>
            </div>
          ) : (
            <div className="video-list">
              {filteredVideos.map((v) => {
                const statusInfo = STATUS_LABELS[v.caption_status || 'idle'] || STATUS_LABELS.idle;
                const isSelected = selectedVideoId === v.id;
                return (
                  <div
                    className={`video-item ${isSelected ? 'active-video' : ''}`}
                    key={v.id}
                  >
                    <div className="video-meta">
                      <div className="video-title-row">
                        <strong className="video-title">{v.title}</strong>
                        <span className={`status-pill tone-${statusInfo.tone}`}>
                          {statusInfo.label}
                        </span>
                      </div>
                      <div className="video-sub">
                        {v.original_filename} &bull; {formatFileSize(v.size_bytes)}
                      </div>
                    </div>

                    <div className="video-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => onSelectVideo(v)}
                      >
                        Open Caption Studio
                      </button>
                      {confirmDeleteId === v.id ? (
                        <div className="confirm-group">
                          <button
                            type="button"
                            className="btn-danger"
                            disabled={deletingId === v.id}
                            onClick={() => handleDeleteConfirm(v.id)}
                          >
                            {deletingId === v.id ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost-danger"
                          onClick={() => setConfirmDeleteId(v.id)}
                          aria-label={`Delete ${v.title}`}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
