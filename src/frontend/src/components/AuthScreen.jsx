import { useState } from 'react';

export default function AuthScreen({
  authMode,
  setAuthMode,
  email,
  setEmail,
  displayName,
  setDisplayName,
  password,
  setPassword,
  loading,
  onSubmit,
  onClearError,
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <section className="auth-layout">
      <div className="auth-hero">
        <div className="hero-badge">
          <span className="pulse-dot" />
          OpenAI Whisper Small &bull; Urdu, Roman Urdu &amp; English
        </div>
        <h1 className="hero-title">
          Captions the way you <span className="accent-text">actually speak.</span>
        </h1>
        <p className="hero-subtitle">
          Transform raw video into synchronized Urdu, Roman Urdu, and English subtitles in
          seconds. Edit cues visually, apply custom Nastaliq fonts, and export clean SRT &amp; VTT files.
        </p>

        <div className="feature-grid">
          <div className="feature-chip">
            <div className="feature-chip-title">Whisper Small AI</div>
            <p className="feature-chip-desc">
              Accurate multilingual speech recognition tuned for mixed Urdu-English audio.
            </p>
          </div>
          <div className="feature-chip">
            <div className="feature-chip-title">Live Cue Studio</div>
            <p className="feature-chip-desc">
              Interactive timeline scrubbing, inline timestamp editing, and RTL preview.
            </p>
          </div>
          <div className="feature-chip">
            <div className="feature-chip-title">One-Click Export</div>
            <p className="feature-chip-desc">
              Download properly wrapped, broadcast-ready .SRT and .VTT subtitle tracks.
            </p>
          </div>
        </div>
      </div>

      <div className="card auth-card">
        <div className="auth-card-header">
          <h2>{authMode === 'login' ? 'Welcome back' : 'Create studio account'}</h2>
          <p className="muted-text">
            {authMode === 'login'
              ? 'Sign in to access your videos and caption studio.'
              : 'Get started with PakCut AI Video Captioning.'}
          </p>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            className={`tab-btn ${authMode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setAuthMode('login');
              onClearError();
            }}
          >
            Login
          </button>
          <button
            type="button"
            className={`tab-btn ${authMode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setAuthMode('register');
              onClearError();
            }}
          >
            Register
          </button>
        </div>

        <form onSubmit={onSubmit} className="stack-form" noValidate>
          {authMode === 'register' && (
            <div className="field">
              <label className="field-label" htmlFor="auth-display-name">
                Display Name
              </label>
              <input
                id="auth-display-name"
                type="text"
                placeholder="Display Name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
              />
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="auth-email">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="auth-password">
              Password
            </label>
            <div className="password-wrap">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Password (min 6 chars)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
              />
              <button
                type="button"
                className="ghost-inline-btn"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button type="submit" className="btn-primary btn-block" disabled={loading}>
            {loading ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </div>
    </section>
  );
}
