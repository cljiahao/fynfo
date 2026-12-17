// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

import { ConfirmDeleteDialog } from '@/components/widgets';

function setup(props: Partial<Parameters<typeof ConfirmDeleteDialog>[0]> = {}) {
  const onConfirm = vi.fn();
  render(
    <ConfirmDeleteDialog
      open
      onOpenChange={() => {}}
      title="Delete item"
      description="Are you sure?"
      isPending={false}
      onConfirm={onConfirm}
      {...props}
    />
  );
  return onConfirm;
}

describe('ConfirmDeleteDialog', () => {
  it('focuses Cancel when opened', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('uses Delete as the default confirm label and honours confirmLabel', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    cleanup();
    setup({ confirmLabel: 'Remove' });
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  it('disables confirm while pending', () => {
    setup({ isPending: true });
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('renders the notice', () => {
    setup({ notice: <p>This cannot be undone</p> });
    expect(screen.getByText('This cannot be undone')).toBeInTheDocument();
  });

  it('calls onConfirm when confirm is clicked', () => {
    const onConfirm = setup();
    screen.getByRole('button', { name: 'Delete' }).click();
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('awaits an async onConfirm and disables confirm until it settles', async () => {
    let resolve!: () => void;
    const onConfirm = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    setup({ onConfirm });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    resolve();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled()
    );
  });

  it('calls onConfirm once on a fast double click', async () => {
    const onConfirm = vi.fn(() => new Promise<void>(() => {}));
    setup({ onConfirm });
    const button = screen.getByRole('button', { name: 'Delete' });
    button.click();
    button.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('swallows a rejected onConfirm and re-enables confirm', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const onConfirm = vi.fn().mockRejectedValue(new Error('boom'));
    setup({ onConfirm });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled()
    );
    await new Promise((r) => setTimeout(r, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('does not confirm when Enter is pressed on the focused Cancel', async () => {
    const onOpenChange = vi.fn();
    const onConfirm = setup({ onOpenChange });
    await userEvent.keyboard('{Enter}');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('cannot be closed while pending', async () => {
    const onOpenChange = vi.fn();
    setup({ isPending: true, onOpenChange });
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('cannot be closed while an async confirm is in flight', async () => {
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn(() => new Promise<void>(() => {}));
    setup({ onConfirm, onOpenChange });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
