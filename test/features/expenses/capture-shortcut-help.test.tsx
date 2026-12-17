// @vitest-environment jsdom
import { CaptureShortcutHelp } from '@/features/expenses/components/capture-shortcut-help';
import { CAPTURE_SHORTCUT_INSTALL_URL } from '@/features/expenses/constants';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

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
