import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import useDialogA11y from '../hooks/useDialogA11y.js';

function Dialog({ keepAppNavigation }) {
  const ref = useDialogA11y({ open: true, onClose: () => {}, keepAppNavigation });
  return <div ref={ref} role="dialog" aria-modal="true" aria-label="Inspector"><button type="button">Inside</button></div>;
}

function Shell({ keepAppNavigation }) {
  return <div className="pl-app-shell">
    <header data-testid="header"><button type="button">New Prompt</button></header>
    <main><Dialog keepAppNavigation={keepAppNavigation} /></main>
    <nav data-testid="nav" aria-label="Primary mobile navigation" data-app-navigation><button type="button">Compose</button></nav>
  </div>;
}

describe('useDialogA11y app navigation', () => {
  it('isolates the bottom navigation by default', () => {
    render(<Shell />);
    expect(screen.getByTestId('nav').inert).toBe(true);
    expect(screen.getByTestId('nav')).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the bottom navigation usable for a page-like dialog and still isolates the rest', () => {
    const { unmount } = render(<Shell keepAppNavigation />);
    expect(screen.getByTestId('nav').inert).toBeFalsy();
    expect(screen.getByTestId('nav')).not.toHaveAttribute('aria-hidden');
    expect(screen.getByTestId('header').inert).toBe(true);
    unmount();
  });
});
