import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from './App';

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

  it('renders Caption Studio with Urdu and Roman Urdu toggle when video is opened', async () => {
    localStorage.setItem('pakcut_token', 'fake-jwt-token');
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.includes('/api/auth/me')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ id: 1, display_name: 'Asad' }) });
      }
      if (url.endsWith('/api/videos')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([{ id: 10, title: 'Demo Clip', original_filename: 'demo.mp4', size_bytes: 1024 }]),
        });
      }
      if (url.includes('/captions')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              status: 'done',
              segments: [{ id: 1, start_sec: 0, end_sec: 4, text_urdu: 'سلام', text_roman: 'Salam' }],
            }),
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

    render(<App />);
    const openBtn = await screen.findByRole('button', { name: /Open Caption Studio/i });
    fireEvent.click(openBtn);

    expect(await screen.findByRole('button', { name: /^Urdu Mode/i })).toBeTruthy();
    expect(await screen.findByDisplayValue('Salam')).toBeTruthy();
  });
});
