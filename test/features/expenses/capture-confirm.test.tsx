// @vitest-environment jsdom
import { VaultLockProvider } from '@/features/auth';
import { CaptureConfirm } from '@/features/expenses/components/capture-confirm';
import { CAPTURE_UNDO_WINDOW_MS } from '@/features/expenses/constants';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ capture: vi.fn(), remove: vi.fn() }));
vi.mock('@/features/expenses/actions/capture-actions', () => ({
  captureExpense: mocks.capture,
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  deleteExpense: mocks.remove,
}));

const at = new Date(Date.now() - 3_600_000).toISOString();

function renderPage(unlocked = false) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <VaultLockProvider initiallyUnlocked={unlocked}>
        <CaptureConfirm />
      </VaultLockProvider>
    </QueryClientProvider>
  );
}

function setFragment(extra = '', cur = 'SGD') {
  window.history.replaceState(
    null,
    '',
    `/x#amt=4.50&cur=${cur}&merchant=Cafe&card=Visa${extra}&at=${encodeURIComponent(at)}`
  );
}

beforeEach(() => {
  mocks.capture.mockReset();
  mocks.remove.mockReset();
  mocks.capture.mockResolvedValue({ status: 'saved', id: 'cap_1' });
  mocks.remove.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('CaptureConfirm', () => {
  it('reads the fragment, clears it and saves once on double click', async () => {
    window.history.replaceState(
      null,
      '',
      `/dashboard/expenses/capture#amt=4.50&cur=SGD&merchant=Cafe&card=Visa&cat=food_drink&at=${encodeURIComponent(at)}`
    );
    renderPage();
    expect(window.location.hash).toBe('');
    expect(await screen.findByDisplayValue('4.50')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(mocks.capture).toHaveBeenCalledTimes(1);
    expect(mocks.capture).toHaveBeenCalledWith(
      expect.objectContaining({
        amountCents: 450,
        merchant: 'Cafe',
        type: 'food_drink',
        sgd: true,
        saveAsNew: false,
      })
    );
  });

  it('shows nothing to capture without calling the action', async () => {
    renderPage();
    expect(await screen.findByText('Nothing to capture')).toBeInTheDocument();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('offers save as new after a duplicate', async () => {
    window.history.replaceState(
      null,
      '',
      `/x#amt=4.50&merchant=Cafe&card=Visa&at=${encodeURIComponent(at)}`
    );
    mocks.capture.mockResolvedValueOnce({ status: 'duplicate' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save as new anyway' })
    );
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(mocks.capture).toHaveBeenLastCalledWith(
      expect.objectContaining({ saveAsNew: true })
    );
  });

  describe('auto-save when the vault was already unlocked', () => {
    it('saves without a tap and offers Undo that deletes the returned id', async () => {
      setFragment();
      renderPage(true);
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      expect(mocks.capture).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(await screen.findByText('Undone')).toBeInTheDocument();
      expect(mocks.remove).toHaveBeenCalledWith('cap_1');
    });

    it('keeps the confirm card when the vault is locked', async () => {
      setFragment();
      renderPage(false);
      expect(
        await screen.findByRole('button', { name: 'Save' })
      ).toBeInTheDocument();
      expect(mocks.capture).not.toHaveBeenCalled();
    });

    it('keeps the confirm card for a non-SGD capture', async () => {
      setFragment('', 'USD');
      renderPage(true);
      expect(
        await screen.findByRole('button', { name: 'Save' })
      ).toBeInTheDocument();
      expect(mocks.capture).not.toHaveBeenCalled();
    });

    it('offers no Undo for a duplicate', async () => {
      setFragment();
      mocks.capture.mockResolvedValueOnce({ status: 'duplicate' });
      renderPage(true);
      expect(await screen.findByText('Already saved')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    });

    it('falls back to the confirm card with an error when auto-save fails', async () => {
      setFragment();
      mocks.capture.mockResolvedValueOnce({ status: 'unavailable' });
      renderPage(true);
      expect(
        await screen.findByRole('button', { name: 'Save' })
      ).toBeInTheDocument();
      expect(screen.getByText(/Could not save right now/)).toBeInTheDocument();
    });

    it('shows the fallback link when the undo delete fails', async () => {
      setFragment();
      mocks.remove.mockRejectedValueOnce(new Error('boom'));
      renderPage(true);
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
      expect(await screen.findByText(/Could not undo/)).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'your expenses' })
      ).toHaveAttribute('href', '/dashboard/expenses');
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    });

    it('removes Undo after the window elapses', async () => {
      setFragment();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        renderPage(true);
        expect(
          await screen.findByRole('button', { name: 'Undo' })
        ).toBeInTheDocument();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(CAPTURE_UNDO_WINDOW_MS);
        });
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
