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
              model: 'openai/whisper-small',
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

  it('shows validation error when submitting empty login form', () => {
    render(<App />);
    const submitBtn = screen.getByRole('button', { name: /Sign In/i });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toMatch(/Please fill in all required fields/i);
  });

  it('switches between Login and Register tabs', () => {
    render(<App />);
    const regTab = screen.getByRole('button', { name: /^Register$/i });
    fireEvent.click(regTab);
    expect(screen.getByPlaceholderText(/Display Name/i)).toBeTruthy();
  });

  it('renders Caption Studio with Whisper Small badge, mode toggles, and export buttons', async () => {
    localStorage.setItem('pakcut_token', 'fake-jwt-token');
    const fetchSpy = mockAuthenticatedFetch();

    // Stub URL object methods for file download test
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-srt');
    globalThis.URL.revokeObjectURL = vi.fn();

    render(<App />);
    const openBtn = await screen.findByRole('button', { name: /Open Caption Studio/i });
    fireEvent.click(openBtn);

    expect(await screen.findByRole('button', { name: /^Urdu Mode/i })).toBeTruthy();
    expect(await screen.findByDisplayValue('Salam')).toBeTruthy();
    expect(screen.getAllByText(/openai\/whisper-small/i).length).toBeGreaterThan(0);

    // Export SRT triggers authenticated export endpoint
    const exportBtn = screen.getByRole('button', { name: /Export \.SRT/i });
    fireEvent.click(exportBtn);
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('/captions/export?format=srt'))).toBe(true);
    });

    // Switch to Style & Custom Fonts tab
    fireEvent.click(screen.getByRole('button', { name: /Style & Custom Fonts/i }));
    expect(screen.getByLabelText(/Overlay Position/i)).toBeTruthy();
  });

  it('displays caption failure alert and allows adding a new cue', async () => {
    localStorage.setItem('pakcut_token', 'fake-jwt-token');
    mockAuthenticatedFetch({
      captions: {
        status: 'failed',
        progress: 0,
        error: 'Unsupported or corrupted video file',
        model: 'openai/whisper-small',
        segments: [],
      },
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Open Caption Studio/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((el) => /Unsupported or corrupted video file/i.test(el.textContent))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /\+ Add Cue/i }));
    fireEvent.change(screen.getByPlaceholderText(/Roman Urdu \/ English caption/i), {
      target: { value: 'Manual test cue' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Cue/i }));

    expect(await screen.findByDisplayValue('Manual test cue')).toBeTruthy();
  });
});
