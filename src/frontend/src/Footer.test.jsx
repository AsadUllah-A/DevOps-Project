import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import Footer from './components/Footer';

describe('Footer component', () => {
  it('renders App Version', () => {
    render(<Footer />);
    expect(screen.getByText(/App Version: v1.0.2/i)).toBeTruthy();
  });
});
