import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import App from './App';

describe('PakCut App', () => {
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
});