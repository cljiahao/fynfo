// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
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
});
