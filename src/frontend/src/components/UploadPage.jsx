import { useRef, useState } from 'react';

export default function UploadPage({
  title,
  setTitle,
  file,
  setFile,
  uploading,
  onUpload,
}) {
  const fileInputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);

  const formatFileSize = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0.00 MB';
    const mb = bytes / (1024 * 1024);
    if (mb < 0.01) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${mb.toFixed(2)} MB`;
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) setFile(dropped);
  };

  return (
    <section className="focused-page-wrap" aria-label="Dashboard Upload Video">
      <div className="card upload-page-card">
        <div className="card-header">
          <div>
            <h2>Upload Video</h2>
            <p className="muted-text">MP4, MOV, WebM, MKV, or M4V up to 150 MB</p>
          </div>
        </div>

        <form onSubmit={onUpload} className="stack-form">
          <div className="field">
            <label className="field-label" htmlFor="video-title-input">
              Video Title (optional)
            </label>
            <input
              id="video-title-input"
              type="text"
              placeholder="e.g. Product Demo or Vlog Clip"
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
              accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-m4v,.mkv,.mp4,.mov,.webm,.m4v"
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
                <strong>Drop your video here or click to browse</strong>
                <span>Choose a video to generate captions from its spoken audio</span>
              </div>
            )}
          </div>

          <button type="submit" className="btn-primary btn-block" disabled={uploading}>
            {uploading ? 'Uploading Video...' : 'Upload & Continue'}
          </button>
        </form>
      </div>
    </section>
  );
}
