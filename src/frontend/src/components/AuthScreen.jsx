import { useState } from 'react';

export default function AuthScreen({
  mode,
  onSwitchMode,
  onBackHome,
  email,
  setEmail,
  displayName,
  setDisplayName,
  password,
  setPassword,
  loading,
  onSubmit,
}) {
  const [showPassword, setShowPassword] = useState(false);
  const isRegister = mode === 'register';

  return (
    <section className="auth-page-wrap" aria-label={isRegister ? 'Register page' : 'Login page'}>
      <div className="hero-glow" aria-hidden="true" />

      <div className="card auth-card auth-page-card">
        <div className="auth-card-top">
          <img src="/logo.png" alt="PakCut Logo" className="brand-logo" />
          <div>
            <h2>{isRegister ? 'Register' : 'Login'}</h2>
            <p className="muted-text">
              {isRegister
                ? 'Create a PakCut account to caption and export your videos.'
                : 'Sign in to access your videos and caption studio.'}
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="stack-form" noValidate>
          {isRegister && (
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
                autoComplete={isRegister ? 'new-password' : 'current-password'}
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
            {loading ? 'Please wait...' : isRegister ? 'Create Account' : 'Sign In'}
          </button>
        </form>

        <div className="auth-switch-footer">
          {isRegister ? (
            <>
              <span className="muted-text">Already have an account?</span>
              <button
                type="button"
                className="btn-secondary btn-block"
                onClick={() => onSwitchMode('login')}
              >
                Login
              </button>
            </>
          ) : (
            <>
              <span className="muted-text">Don&rsquo;t have an account?</span>
              <button
                type="button"
                className="btn-secondary btn-block"
                onClick={() => onSwitchMode('register')}
              >
                Register
              </button>
            </>
          )}
          <button
            type="button"
            className="ghost-inline-btn"
            onClick={onBackHome}
          >
            &larr; Back to Home
          </button>
        </div>
      </div>
    </section>
  );
}
