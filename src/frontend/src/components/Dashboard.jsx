import { useState } from 'react';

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
  onGoToUpload,
  onSelectVideo,
  onDeleteVideo,
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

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
    <section className="videos-page-wrap" aria-label="My Videos Page">
      <div className="videos-page-header">
        <div>
          <h2>My Videos ({videos.length})</h2>
          <p className="muted-text">Select any video to open Edit Studio and generate captions</p>
        </div>
        <button type="button" className="btn-primary btn-pill" onClick={onGoToUpload}>
          + Upload Video
        </button>
      </div>

      {videos.length === 0 ? (
        <div className="card empty-box empty-box-lg">
          <strong>No videos uploaded yet</strong>
          <p className="muted-text">Upload your first video to generate Roman Urdu, Urdu, or English captions.</p>
          <div>
            <button type="button" className="btn-primary btn-pill" onClick={onGoToUpload}>
              Upload Your First Video
            </button>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="video-list">
            {videos.map((v) => {
              const statusInfo = STATUS_LABELS[v.caption_status || 'idle'] || STATUS_LABELS.idle;
              return (
                <div className="video-item" key={v.id}>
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
        </div>
      )}
    </section>
  );
}
