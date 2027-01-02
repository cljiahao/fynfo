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
  it('shows the background steps and the key pasted after install', () => {
    const url = 'https://www.icloud.com/shortcuts/abc123';
    const { container } = render(<CaptureShortcutHelp installUrl={url} />);
    const text = container.textContent ?? '';
    expect(text).toContain('paste your capture key once');
    expect(text).toContain('The link never contains a key');
    expect(text).toContain('/api/capture');
    expect(text).toContain('Bearer <your capture key>');
    expect(text).toContain('Fynfo did not save this tap');
    expect(container.querySelector('ol')?.children).toHaveLength(10);
  });

  it('sends the amount untouched, skips empty taps and reports failures', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    const text = container.textContent ?? '';
    expect(text).toContain('If Merchant has any value');
    expect(text).toContain('Do not strip the currency symbol');
    expect(text).toContain('Amount and Merchant variables');
    expect(text).toContain('Never add your capture key');
    expect(text).not.toContain('Currency');
  });

  it('lists the steps in the order Shortcuts runs them', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    const text = container.textContent ?? '';
    const positions = [
      'If Merchant has any value',
      'Use Model',
      'Get Contents of URL',
      'Get Dictionary Value',
      'Text action',
    ].map((step) => text.indexOf(step));
    expect(positions[0]).toBeGreaterThan(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('describes the result check as inside the Merchant If', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    expect(container.textContent).toContain(
      'This check stays inside the Merchant If'
    );
  });

  it('states the Use Model device requirement', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    const text = container.textContent ?? '';
    expect(text).toContain('iPhone 15 Pro, 15 Pro Max, or iPhone 16 or later');
    expect(text).toContain('Apple Intelligence on');
    expect(text).toContain('On-Device');
  });

  it('keeps a note for iOS 26 and earlier', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    expect(container.textContent).toContain('On iOS 26 and earlier');
    expect(container.textContent).toContain('Run Immediately');
  });

  it('says a working automation needs no change', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    expect(container.textContent).toContain(
      'If your automation already works, you do not need to redo it.'
    );
  });

  it('never shows a real key', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    expect(container.innerHTML).not.toMatch(/fynfo_cap_/);
  });

  it('keeps the link flow as a fallback', () => {
    render(<CaptureShortcutHelp installUrl="" />);
    expect(screen.getByText('Old link method (fallback)')).toBeTruthy();
    expect(screen.getByText(/Do not run both/)).toBeTruthy();
  });
});

describe('CaptureShortcutHelp placement', () => {
  it('is collapsed and links the key step to the sheet by default', () => {
    const { container } = render(<CaptureShortcutHelp installUrl="" />);
    expect(container.querySelector('details')?.open).toBe(false);
    expect(screen.getByText('Apple Pay setup').getAttribute('href')).toBe(
      `${PAGE_ROUTES.SPENDING}?setup=apple-pay`
    );
  });

  it('is open and points to the key card inside the sheet', () => {
    const { container } = render(
      <CaptureShortcutHelp installUrl="" defaultOpen keyCardAbove />
    );
    expect(container.querySelector('details')?.open).toBe(true);
    expect(container.textContent).toContain('with the key card above');
    expect(screen.queryByRole('link', { name: 'Apple Pay setup' })).toBeNull();
  });
});

describe('CaptureShortcutHelp link copy', () => {
  const link = `${window.location.origin}${PAGE_ROUTES.EXPENSE_CAPTURE}#amt=<Amount>&merchant=<Merchant>`;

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
