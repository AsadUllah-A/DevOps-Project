const FEATURES = [
  {
    badge: 'Roman Urdu',
    title: 'Natural Roman Urdu',
    desc: 'Creates clean Roman Urdu captions straight from the words spoken in your video.',
  },
  {
    badge: 'Urdu Script',
    title: 'Pure Urdu (اردو)',
    desc: 'Generates synchronized right-to-left Urdu captions with crisp Nastaliq styling.',
  },
  {
    badge: 'English',
    title: 'Clear English Captions',
    desc: 'Accurate English captions matched to the exact timing of every spoken sentence.',
  },
  {
    badge: 'Video Export',
    title: 'Export Captioned MP4',
    desc: 'Review your captions, customize font style, and download your finished MP4 video.',
  },
];

export default function HomePage({ onGoToLogin }) {
  return (
    <div className="home-landing" id="home">
      <div className="hero-glow" aria-hidden="true" />

      <section className="hero-center">
        <div className="hero-badge">
          <span className="pulse-dot" />
          Urdu &bull; Roman Urdu &bull; English Video Captions
        </div>
        <h1 className="hero-title hero-title-center">
          Captions the way you <span className="accent-text">actually speak.</span>
        </h1>
        <p className="hero-subtitle hero-subtitle-center">
          Upload any video and automatically generate accurate captions from your video&rsquo;s audio
          in Roman Urdu, Urdu, or English. Edit text, style captions, and export your video.
        </p>

        <div className="hero-cta-row hero-cta-center">
          <button
            type="button"
            className="btn-primary btn-pill btn-lg"
            onClick={onGoToLogin}
          >
            Login
          </button>
        </div>
      </section>

      <section id="features" className="landing-section">
        <div className="bento-grid bento-grid-4">
          {FEATURES.map((f) => (
            <article className="bento-card" key={f.title}>
              <span className="bento-badge">{f.badge}</span>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
