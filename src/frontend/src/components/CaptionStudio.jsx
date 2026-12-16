import { useMemo, useState } from 'react';

const STYLE_PRESETS = [
  { name: 'PakCut Green', font_family: 'sans-serif', font_size: 26, color: '#22C55E', position: 'bottom' },
  { name: 'Classic White', font_family: 'sans-serif', font_size: 24, color: '#FFFFFF', position: 'bottom' },
  { name: 'Cinema Gold', font_family: 'serif', font_size: 28, color: '#FACC15', position: 'bottom' },
  { name: 'Nastaliq Urdu', font_family: 'Noto Nastaliq Urdu, sans-serif', font_size: 28, color: '#FFFFFF', position: 'bottom' },
];

function formatClock(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export default function CaptionStudio({
  video,
  token,
  videoRef,
  currentTime,
  setCurrentTime,
  captionStatus,
  captionProgress,
  captionError,
  speakingLanguage,
  setSpeakingLanguage,
  segments,
  style,
  fonts,
  fontFile,
  setFontFile,
  fontName,
  setFontName,
  savingSegmentId,
  savedSegmentId,
  exportingVideo,
  onClose,
  onGenerate,
  onSegmentChange,
  onSaveSegment,
  onAddSegment,
  onDeleteSegment,
  onSaveStyle,
  onFontUpload,
  onExport,
  onExportVideo,
}) {
  const [inspectorTab, setInspectorTab] = useState('captions');
  const [cueFilter, setCueFilter] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [showAddCue, setShowAddCue] = useState(false);
  const [newCue, setNewCue] = useState({
    start_sec: 0,
    end_sec: 2.5,
    text_urdu: '',
    text_roman: '',
  });
  const [addingCue, setAddingCue] = useState(false);

  const isGenerating = captionStatus === 'pending' || captionStatus === 'processing';
  const canExport = captionStatus === 'done' && segments.length > 0;

  const activeSegment = useMemo(
    () => segments.find((s) => currentTime >= s.start_sec && currentTime <= s.end_sec) || null,
    [segments, currentTime]
  );

  const activeCaptionText = useMemo(() => {
    if (!activeSegment) return '';
    if (style.language_mode === 'urdu') return activeSegment.text_urdu;
    return activeSegment.text_roman;
  }, [activeSegment, style.language_mode]);

  const timelineDuration = useMemo(() => {
    const maxSegEnd = segments.reduce((max, s) => Math.max(max, Number(s.end_sec) || 0), 0);
    return Math.max(videoDuration || 0, maxSegEnd, 1);
  }, [videoDuration, segments]);

  const filteredSegments = useMemo(() => {
    const q = cueFilter.trim().toLowerCase();
    if (!q) return segments;
    return segments.filter(
      (s) =>
        (s.text_roman || '').toLowerCase().includes(q) ||
        (s.text_urdu || '').toLowerCase().includes(q)
    );
  }, [segments, cueFilter]);

  const seekTo = (timeSec) => {
    const target = Math.max(0, Number(timeSec) || 0);
    setCurrentTime(target);
    if (videoRef.current) {
      videoRef.current.currentTime = target;
    }
  };

  const handleCreateCue = async (e) => {
    e.preventDefault();
    const start = Number(newCue.start_sec);
    const end = Number(newCue.end_sec);
    const roman = newCue.text_roman.trim();
    const urdu = newCue.text_urdu.trim() || roman;
    if (!roman || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;

    setAddingCue(true);
    try {
      const created = await onAddSegment({
        start_sec: start,
        end_sec: end,
        text_urdu: urdu,
        text_roman: roman,
      });
      if (created) {
        setNewCue({
          start_sec: Number((end + 0.2).toFixed(2)),
          end_sec: Number((end + 3.0).toFixed(2)),
          text_urdu: '',
          text_roman: '',
        });
        setShowAddCue(false);
      }
    } finally {
      setAddingCue(false);
    }
  };

  return (
    <section className="card studio-shell" aria-label="Caption Studio">
      <div className="studio-topbar">
        <div className="studio-title-group">
          <button type="button" className="btn-secondary" onClick={onClose}>
            &larr; Back to Videos
          </button>
          <div>
            <div className="studio-title-row">
              <h3>{video.title}</h3>
              <span className="model-badge">Edit Studio</span>
            </div>
            <div className="video-sub">
              {video.original_filename} &bull; {segments.length} caption segments
            </div>
          </div>
        </div>

        <div className="export-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={!canExport || exportingVideo}
            onClick={onExportVideo}
          >
            {exportingVideo ? 'Exporting Video...' : 'Export Video'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!canExport}
            onClick={() => onExport('srt')}
          >
            Export .SRT
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!canExport}
            onClick={() => onExport('vtt')}
          >
            Export .VTT
          </button>
        </div>
      </div>

      {isGenerating && (
        <div className="progress-panel" role="status" aria-live="polite">
          <div className="progress-header">
            <span>
              Analyzing video audio &amp; generating captions ({speakingLanguage.replaceAll('_', ' ')})...
            </span>
            <span className="mono-val">{Math.max(5, captionProgress || 5)}%</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.max(8, Math.min(100, captionProgress || 10))}%` }}
            />
          </div>
        </div>
      )}

      {captionStatus === 'failed' && captionError && (
        <div className="banner-error" role="alert">
          <strong>Caption generation failed:</strong> {captionError}
        </div>
      )}

      <div className="studio-toolbar">
        <div className="generation-controls">
          <label className="inline-label" htmlFor="speaking-language-select">
            Spoken Audio:
          </label>
          <select
            id="speaking-language-select"
            className="compact-select"
            value={speakingLanguage}
            onChange={(e) => setSpeakingLanguage(e.target.value)}
            disabled={isGenerating}
          >
            <option value="urdu_english_mix">Auto (Urdu &amp; English Mix)</option>
            <option value="urdu">Urdu</option>
            <option value="english">English</option>
          </select>

          <button
            type="button"
            className="btn-primary"
            onClick={onGenerate}
            disabled={isGenerating}
          >
            {isGenerating ? `Generating (${captionProgress || 0}%)...` : `Generate Captions (${captionStatus})`}
          </button>
        </div>

        <div className="mode-toggle-group" role="group" aria-label="Caption script mode">
          <button
            type="button"
            className={style.language_mode === 'roman' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => onSaveStyle({ ...style, language_mode: 'roman' })}
          >
            Roman Urdu Mode
          </button>
          <button
            type="button"
            className={style.language_mode === 'urdu' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => onSaveStyle({ ...style, language_mode: 'urdu' })}
          >
            Urdu Mode (اردو)
          </button>
          <button
            type="button"
            className={style.language_mode === 'english' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => onSaveStyle({ ...style, language_mode: 'english' })}
          >
            English Mode
          </button>
        </div>
      </div>

      <div className="studio-workspace">
        <div className="stage-column">
          <div className="player-wrapper">
            <video
              ref={videoRef}
              controls
              width="100%"
              onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              src={`/api/videos/${video.id}/file?token=${token}`}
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

          <div className="timeline-panel">
            <div className="timeline-meta">
              <span className="mono-val">Playhead: {formatClock(currentTime)}</span>
              <span className="muted-text">
                Duration: {formatClock(timelineDuration)} &bull; Click any cue block to seek
              </span>
            </div>
            <div className="timeline-track" role="list" aria-label="Caption timeline">
              <div
                className="timeline-playhead"
                style={{ left: `${Math.min(100, (currentTime / timelineDuration) * 100)}%` }}
              />
              {segments.map((seg) => {
                const leftPct = Math.max(0, (seg.start_sec / timelineDuration) * 100);
                const widthPct = Math.max(1.5, ((seg.end_sec - seg.start_sec) / timelineDuration) * 100);
                const isActive = activeSegment?.id === seg.id;
                const label = style.language_mode === 'urdu' ? seg.text_urdu : seg.text_roman;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    role="listitem"
                    className={`timeline-block ${isActive ? 'active' : ''}`}
                    style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                    title={`${formatClock(seg.start_sec)} - ${formatClock(seg.end_sec)}: ${label}`}
                    onClick={() => seekTo(seg.start_sec)}
                  >
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="inspector-column">
          <div className="segmented-tabs" role="tablist" aria-label="Studio inspector tabs">
            <button
              type="button"
              className={`tab-btn ${inspectorTab === 'captions' ? 'active' : ''}`}
              onClick={() => setInspectorTab('captions')}
            >
              Captions ({segments.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${inspectorTab === 'style' ? 'active' : ''}`}
              onClick={() => setInspectorTab('style')}
            >
              Style &amp; Custom Fonts
            </button>
          </div>

          {inspectorTab === 'captions' ? (
            <div className="inspector-panel">
              <div className="cue-toolbar">
                <input
                  type="search"
                  className="search-input"
                  placeholder="Filter cues..."
                  aria-label="Filter caption cues"
                  value={cueFilter}
                  onChange={(e) => setCueFilter(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowAddCue((prev) => !prev)}
                >
                  {showAddCue ? 'Cancel' : '+ Add Cue'}
                </button>
              </div>

              {showAddCue && (
                <form className="segment-row add-cue-form" onSubmit={handleCreateCue}>
                  <div className="time-pair">
                    <div>
                      <label className="field-label">Start (s)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={newCue.start_sec}
                        onChange={(e) => setNewCue({ ...newCue, start_sec: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="field-label">End (s)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        value={newCue.end_sec}
                        onChange={(e) => setNewCue({ ...newCue, end_sec: e.target.value })}
                      />
                    </div>
                  </div>
                  <input
                    dir="rtl"
                    placeholder="Urdu caption (optional)"
                    value={newCue.text_urdu}
                    onChange={(e) => setNewCue({ ...newCue, text_urdu: e.target.value })}
                  />
                  <input
                    placeholder="Roman Urdu / English caption"
                    value={newCue.text_roman}
                    onChange={(e) => setNewCue({ ...newCue, text_roman: e.target.value })}
                    required
                  />
                  <button type="submit" className="btn-primary" disabled={addingCue}>
                    {addingCue ? 'Adding...' : 'Create Cue'}
                  </button>
                </form>
              )}

              {segments.length === 0 ? (
                <div className="empty-box">
                  <strong>
                    {captionStatus === 'done'
                      ? 'No speech detected in this video audio.'
                      : 'No captions generated yet.'}
                  </strong>
                  <p className="muted-text">
                    {captionStatus === 'done'
                      ? 'You can still add captions manually using "+ Add Cue" or upload a clip with spoken dialogue.'
                      : 'Select the language spoken in your video above and click "Generate Captions" to analyze the audio.'}
                  </p>
                </div>
              ) : filteredSegments.length === 0 ? (
                <div className="empty-box">No cues match &ldquo;{cueFilter}&rdquo;.</div>
              ) : (
                <div className="segments-scroll">
                  {filteredSegments.map((seg) => {
                    const isActive = activeSegment?.id === seg.id;
                    return (
                      <div className={`segment-row ${isActive ? 'active-cue' : ''}`} key={seg.id}>
                        <div className="segment-row-header">
                          <button
                            type="button"
                            className="time-chip"
                            onClick={() => seekTo(seg.start_sec)}
                            title="Jump video to this cue"
                          >
                            {formatClock(seg.start_sec)} &rarr; {formatClock(seg.end_sec)}
                          </button>

                          <div className="time-mini-inputs">
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              aria-label={`Start time for segment ${seg.id}`}
                              value={seg.start_sec}
                              onChange={(e) =>
                                onSegmentChange(seg.id, 'start_sec', Number(e.target.value))
                              }
                            />
                            <span>-</span>
                            <input
                              type="number"
                              step="0.1"
                              min="0.1"
                              aria-label={`End time for segment ${seg.id}`}
                              value={seg.end_sec}
                              onChange={(e) =>
                                onSegmentChange(seg.id, 'end_sec', Number(e.target.value))
                              }
                            />
                          </div>
                        </div>

                        <input
                          dir="rtl"
                          className="urdu-input"
                          value={seg.text_urdu}
                          onChange={(e) => onSegmentChange(seg.id, 'text_urdu', e.target.value)}
                          placeholder="Urdu text"
                        />
                        <input
                          value={seg.text_roman}
                          onChange={(e) => onSegmentChange(seg.id, 'text_roman', e.target.value)}
                          placeholder="Roman Urdu / English text"
                        />

                        <div className="segment-row-actions">
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={savingSegmentId === seg.id}
                            onClick={() => onSaveSegment(seg)}
                          >
                            {savingSegmentId === seg.id
                              ? 'Saving...'
                              : savedSegmentId === seg.id
                                ? 'Saved!'
                                : 'Save Edit'}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost-danger btn-sm"
                            onClick={() => onDeleteSegment(seg.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="inspector-panel style-panel">
              <div className="preset-grid">
                {STYLE_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className="preset-btn"
                    onClick={() =>
                      onSaveStyle({
                        ...style,
                        font_family: preset.font_family,
                        font_size: preset.font_size,
                        color: preset.color,
                        position: preset.position,
                      })
                    }
                  >
                    <span className="preset-swatch" style={{ backgroundColor: preset.color }} />
                    {preset.name}
                  </button>
                ))}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="style-font-family">
                  Font Family
                </label>
                <select
                  id="style-font-family"
                  value={style.font_family}
                  onChange={(e) => onSaveStyle({ ...style, font_family: e.target.value })}
                >
                  <option value="Noto Nastaliq Urdu, sans-serif">Noto Nastaliq Urdu</option>
                  <option value="sans-serif">Clean Sans-Serif</option>
                  <option value="serif">Classic Serif</option>
                  {fonts.map((f) => (
                    <option key={f.id} value={f.name}>
                      {f.name} (Custom)
                    </option>
                  ))}
                </select>
              </div>

              <div className="style-row-2">
                <div className="field">
                  <label className="field-label" htmlFor="style-font-size">
                    Font Size ({style.font_size}px)
                  </label>
                  <input
                    id="style-font-size"
                    type="number"
                    min="12"
                    max="72"
                    value={style.font_size}
                    onChange={(e) =>
                      onSaveStyle({ ...style, font_size: Number(e.target.value) || 24 })
                    }
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="style-color">
                    Text Color ({style.color})
                  </label>
                  <input
                    id="style-color"
                    type="color"
                    className="color-input"
                    value={style.color}
                    onChange={(e) => onSaveStyle({ ...style, color: e.target.value })}
                  />
                </div>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="style-position">
                  Overlay Position
                </label>
                <select
                  id="style-position"
                  value={style.position}
                  onChange={(e) => onSaveStyle({ ...style, position: e.target.value })}
                >
                  <option value="bottom">Bottom</option>
                  <option value="center">Center</option>
                  <option value="top">Top</option>
                </select>
              </div>

              <form onSubmit={onFontUpload} className="font-upload-box">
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
                <button type="submit" className="btn-secondary" disabled={!fontFile}>
                  {fontFile ? `Upload ${fontFile.name}` : 'Upload Font'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
