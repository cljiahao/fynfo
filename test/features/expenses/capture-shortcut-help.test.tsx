// @vitest-environment jsdom
import { CaptureShortcutHelp } from '@/features/expenses/components/capture-shortcut-help';
import { CAPTURE_SHORTCUT_INSTALL_URL } from '@/features/expenses/constants';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

describe('CaptureShortcutHelp install link', () => {
  it('ships with an empty constant', () => {
    expect(CAPTURE_SHORTCUT_INSTALL_URL).toBe('');
  });

  it('shows no link when the url is empty', () => {
    render(<CaptureShortcutHelp installUrl="" />);
    expect(screen.queryByText('Install Shortcut')).toBeNull();
  });

  it('shows the link for a valid iCloud url', () => {
    const url = 'https://www.icloud.com/shortcuts/abc123';
    render(<CaptureShortcutHelp installUrl={url} />);
    const link = screen.getByText('Install Shortcut');
    expect(link.getAttribute('href')).toBe(url);
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it.each([
    'https://example.com/shortcuts/abc',
    'http://www.icloud.com/shortcuts/abc',
    'https://www.icloud.com/shortcuts/',
    'javascript:alert(1)',
  ])('shows no link for %s', (url) => {
    render(<CaptureShortcutHelp installUrl={url} />);
    expect(screen.queryByText('Install Shortcut')).toBeNull();
  });
});

describe('CaptureShortcutHelp copy', () => {
  it('has no card map step and describes autosave with Undo', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    const text = container.textContent ?? '';
    expect(text).not.toContain('map it to a bank');
    expect(text).not.toContain('Settings');
    expect(text).not.toContain('check the category and tap Save');
    expect(text).toContain('Undo');
    expect(container.querySelectorAll('ol > li')).toHaveLength(6);
  });
});

describe('CaptureShortcutHelp copy link', () => {
  const link = `${window.location.origin}${PAGE_ROUTES.EXPENSE_CAPTURE}#amt=<Amount>&cur=<Currency>&merchant=<Merchant>`;

  it('shows the link with the local origin and no at parameter', () => {
    render(<CaptureShortcutHelp installUrl="" />);
    expect(screen.getByTestId('capture-link').textContent).toBe(link);
    expect(link).not.toContain('at=');
  });

  it('copies the link and shows Copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    render(<CaptureShortcutHelp installUrl="" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy my link' }));
    expect(await screen.findByText('Copied')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(link);
  });

  it('falls back to select-able text when the clipboard fails', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    render(<CaptureShortcutHelp installUrl="" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy my link' }));
    expect(await screen.findByText(/Could not copy/)).toBeTruthy();
    expect(screen.getByTestId('capture-link').textContent).toBe(link);
  });
});
