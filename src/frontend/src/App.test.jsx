import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from './App';

function mockAuthenticatedFetch(overrides = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init?.method || 'GET').toUpperCase();

    if (overrides.handler) {
      const handled = overrides.handler(url, method, init);
      if (handled) return handled;
    }
    if (url.includes('/api/auth/me')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ id: 1, display_name: 'Asad' }) });
    }
    if (url.endsWith('/api/videos') && method === 'GET') {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(
            overrides.videos || [
              {
                id: 10,
                title: 'Demo Clip',
                original_filename: 'demo.mp4',
                size_bytes: 1024,
                caption_status: 'done',
              },
            ]
          ),
      });
    }
    if (url.includes('/export-video')) {
      return Promise.resolve({
        ok: true,
        blob: () => Promise.resolve(new Blob(['ftypmp4'])),
      });
    }
    if (url.includes('/captions/export')) {
      return Promise.resolve({
        ok: true,
        blob: () => Promise.resolve(new Blob(['1\n00:00:00,000 --> 00:00:04,000\nSalam\n'])),
      });
    }
    if (url.includes('/captions/segments') && method === 'POST') {
      const payload = JSON.parse(init.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ id: 2, ...payload }),
      });
    }
    if (url.includes('/captions') && method === 'GET') {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(
            overrides.captions || {
              status: 'done',
              progress: 100,
              error: null,
              speaking_language: 'urdu_english_mix',
              segments: [{ id: 1, start_sec: 0, end_sec: 4, text_urdu: 'سلام', text_roman: 'Salam' }],
            }
          ),
      });
    }
    if (url.includes('/caption-style')) {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            language_mode: 'roman',
            font_family: 'sans-serif',
            font_size: 24,
            color: '#FFFFFF',
            position: 'bottom',
          }),
      });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
  });
}

describe('PakCut App & Caption Studio', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows only Login button on Home page and validates empty Login form on separate Login page', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: /Captions the way you actually speak\./i })).toBeTruthy();
    expect(screen.queryByPlaceholderText(/Email address/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Register/i })).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: /^Login$/i })[0]);
    const submitBtn = screen.getByRole('button', { name: /Sign In/i });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toMatch(/Please fill in all required fields/i);
  });

  it('navigates between separate Login and Register pages cleanly', () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Login$/i })[0]);

    fireEvent.click(screen.getByRole('button', { name: /^Register$/i }));
    expect(screen.getByPlaceholderText(/Display Name/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Login$/i }));
    expect(screen.queryByPlaceholderText(/Display Name/i)).toBeNull();
    expect(screen.getByRole('button', { name: /Sign In/i })).toBeTruthy();
  });

  it('lands directly on Upload Video Dashboard after login with Sidebar Dashboard & My Videos navigation', async () => {
    localStorage.setItem('pakcut_token', 'fake-jwt-token');
    const fetchSpy = mockAuthenticatedFetch();

    globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-file');
    globalThis.URL.revokeObjectURL = vi.fn();

    render(<App />);
    // Default post-login screen is Dashboard (Upload Video) with Sidebar Dashboard & My Videos
    expect(await screen.findByRole('heading', { name: /Upload Video/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Dashboard$/i })).toBeTruthy();
    const myVideosBtn = await screen.findByRole('button', { name: /My Videos \(1\)/i });
    expect(screen.queryByRole('heading', { name: /My Videos/i })).toBeNull();

    // Navigate to My Videos page via Sidebar
    fireEvent.click(myVideosBtn);
    expect(await screen.findByRole('heading', { name: /My Videos \(1\)/i })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Upload Video/i })).toBeNull();

    // Open Edit Studio from My Videos
    const openBtn = await screen.findByRole('button', { name: /Open Caption Studio/i });
    fireEvent.click(openBtn);

    expect(await screen.findByRole('button', { name: /^Urdu Mode/i })).toBeTruthy();
    expect(await screen.findByDisplayValue('Salam')).toBeTruthy();
    expect(screen.queryByText(/whisper/i)).toBeNull();
    expect(screen.queryByRole('heading', { name: /My Videos/i })).toBeNull();

    const exportVideoBtn = screen.getByRole('button', { name: /^Export Video$/i });
    expect(exportVideoBtn.disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Export \.SRT/i }));
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('/captions/export?format=srt'))).toBe(true);
    });

    fireEvent.click(exportVideoBtn);
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('/export-video'))).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: /Back to Videos/i }));
    expect(await screen.findByRole('heading', { name: /My Videos \(1\)/i })).toBeTruthy();
  });

  it('disables export when captions failed and allows adding a new cue', async () => {
    localStorage.setItem('pakcut_token', 'fake-jwt-token');
    mockAuthenticatedFetch({
      captions: {
        status: 'failed',
        progress: 0,
        error: 'Unsupported or corrupted video file',
        segments: [],
      },
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /My Videos \(1\)/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Open Caption Studio/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((el) => /Unsupported or corrupted video file/i.test(el.textContent))).toBe(true);
    expect(screen.getByRole('button', { name: /^Export Video$/i }).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /\+ Add Cue/i }));
    fireEvent.change(screen.getByPlaceholderText(/Roman Urdu \/ English caption/i), {
      target: { value: 'Manual test cue' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Cue/i }));

    expect(await screen.findByDisplayValue('Manual test cue')).toBeTruthy();
  });
});
