// @vitest-environment jsdom
import { VaultLockProvider, useVaultLock } from '@/features/auth';
import { CaptureConfirm } from '@/features/expenses/components/capture-confirm';
import {
  CAPTURE_HISTORY_TIMEOUT_MS,
  CAPTURE_UNDO_WINDOW_MS,
} from '@/features/expenses/constants';
import { MERCHANT_RULEBOOK_READ_TIMEOUT_MS } from '@/features/merchant-rules/constants';
import { spendingExpenseHref } from '@/lib/constants/routes';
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
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  remove: vi.fn(),
  history: vi.fn(),
  rulebook: vi.fn(),
}));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: mocks.rulebook,
  saveMerchantRulebook: vi.fn(),
}));
vi.mock('@/features/expenses/actions/capture-actions', () => ({
  captureExpense: mocks.capture,
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  deleteExpense: mocks.remove,
  getExpenses: mocks.history,
}));

const at = new Date(Date.now() - 3_600_000).toISOString();

const queryClient = new QueryClient();

function page(unlocked: boolean) {
  return (
    <QueryClientProvider client={queryClient}>
      <VaultLockProvider initiallyUnlocked={unlocked} payloadId="p0">
        <CaptureConfirm />
        <UnlockButton />
      </VaultLockProvider>
    </QueryClientProvider>
  );
}

function UnlockButton() {
  const { unlock } = useVaultLock();
  return (
    <button type="button" onClick={unlock}>
      test-unlock
    </button>
  );
}

function renderPage(unlocked = false) {
  return render(page(unlocked));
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
  queryClient.clear();
  mocks.history.mockReset();
  mocks.history.mockResolvedValue([]);
  mocks.rulebook.mockReset();
  mocks.rulebook.mockResolvedValue(null);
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
    renderPage(true);
    expect(window.location.hash).toBe('');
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
    renderPage(true);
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
      expect(
        screen.getByRole('link', { name: 'View expense' })
      ).toHaveAttribute('href', spendingExpenseHref('cap_1'));
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(await screen.findByText('Undone')).toBeInTheDocument();
      expect(mocks.remove).toHaveBeenCalledWith('cap_1');
    });

    it('waits while the vault is locked without saving', async () => {
      setFragment();
      renderPage(false);
      expect(
        await screen.findByText('Unlock with your PIN to save this expense.')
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

    it('groups thousands in the foreign figure', async () => {
      window.history.replaceState(
        null,
        '',
        `/x#amt=1200&cur=USD&merchant=Cafe&at=${encodeURIComponent(at)}`
      );
      renderPage(true);
      expect(await screen.findByText(/\(1,200\.00\)/)).toBeInTheDocument();
    });

    it('offers no Undo for a duplicate', async () => {
      setFragment();
      mocks.capture.mockResolvedValueOnce({ status: 'duplicate' });
      renderPage(true);
      expect(await screen.findByText('Already saved')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
      expect(
        screen.getByRole('link', { name: 'View expenses' })
      ).toHaveAttribute('href', '/dashboard/spending');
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
      ).toHaveAttribute('href', spendingExpenseHref('cap_1'));
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    });

    it('saves once a stalled rulebook read gives up its place in the queue', async () => {
      // Next runs a client's server actions one at a time.
      let tail: Promise<unknown> = Promise.resolve();
      const queued = <T,>(action: () => Promise<T>) => {
        const result = tail.then(action);
        tail = result.catch(() => {});
        return result;
      };
      const saved = vi.fn(async () => ({ status: 'saved', id: 'cap_1' }));
      mocks.history.mockImplementation(() => queued(async () => []));
      mocks.rulebook.mockImplementation(() =>
        queued(
          () =>
            new Promise((_, reject) => {
              setTimeout(reject, MERCHANT_RULEBOOK_READ_TIMEOUT_MS);
            })
        )
      );
      mocks.capture.mockImplementation(() => queued(saved));
      setFragment();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        renderPage(true);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(CAPTURE_HISTORY_TIMEOUT_MS);
        });
        expect(mocks.capture).toHaveBeenCalledTimes(1);
        expect(saved).not.toHaveBeenCalled();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(MERCHANT_RULEBOOK_READ_TIMEOUT_MS);
        });
        expect(await screen.findByText('Saved')).toBeInTheDocument();
        expect(saved).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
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

    it('saves exactly once under StrictMode, including after a re-render', async () => {
      setFragment();
      const view = render(<StrictMode>{page(true)}</StrictMode>);
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      view.rerender(<StrictMode>{page(true)}</StrictMode>);
      expect(screen.getByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledTimes(1);
    });

    it('saves once, from memory, right after PIN unlock', async () => {
      setFragment();
      renderPage(false);
      expect(window.location.hash).toBe('');
      fireEvent.click(await screen.findByText('test-unlock'));
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledTimes(1);
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ amountCents: 450, merchant: 'Cafe' })
      );
    });

    it('does not update state after unmount while the Undo window is open', async () => {
      setFragment();
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const view = renderPage(true);
        expect(
          await screen.findByRole('button', { name: 'Undo' })
        ).toBeInTheDocument();
        view.unmount();
        // The shared client's cache-eviction timer is not the component's.
        queryClient.clear();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(CAPTURE_UNDO_WINDOW_MS + 1000);
        });
        expect(vi.getTimerCount()).toBe(0);
        expect(errors).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
        errors.mockRestore();
      }
    });
  });

  describe('category resolution', () => {
    const past = (type: string, item = 'Cafe', date = '2026-11-01') => ({
      id: `${type}-${date}`,
      date,
      type,
      item,
      info: '',
      amount: 5,
      splitType: 'self',
      splits: [],
    });

    it('auto-saves with the category learned from past expenses', async () => {
      mocks.history.mockResolvedValue([
        past('groceries', ' CAFE  ', '2026-10-01'),
        past('groceries', 'cafe', '2026-10-02'),
        past('travel', 'Cafe', '2026-11-05'),
      ]);
      setFragment();
      renderPage(true);
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'groceries' })
      );
    });

    const rulebook = {
      payload: {
        schemaVersion: 1,
        rules: [
          {
            id: 'rule-1',
            label: 'Cafe',
            enabled: true,
            matchMode: 'exact',
            matchTexts: ['cafe'],
            bank: null,
            displayName: 'Renamed',
            category: 'gift',
          },
        ],
      },
    };

    it.each([
      ['history over a valid cat', 'travel', 'travel'],
      ['cat over other-only history', 'other', 'food_drink'],
    ])('takes %s', async (_name, pastType, expected) => {
      mocks.history.mockResolvedValue([past(pastType)]);
      setFragment('&cat=Food%20%26%20Drink');
      renderPage(true);
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: expected })
      );
    });

    it('waits for the rules and puts them first without renaming', async () => {
      let answer: (value: unknown) => void = () => undefined;
      mocks.rulebook.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      mocks.history.mockResolvedValue([past('travel')]);
      setFragment('&cat=Food%20%26%20Drink');
      renderPage(true);
      await waitFor(() => expect(mocks.history).toHaveBeenCalled());
      expect(mocks.capture).not.toHaveBeenCalled();
      await act(async () => answer(rulebook));
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'gift', merchant: 'Cafe' })
      );
    });

    it('saves by the next source when the rules cannot be read', async () => {
      mocks.rulebook.mockRejectedValue(new Error('boom'));
      setFragment('&cat=Food%20%26%20Drink');
      renderPage(true);
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'food_drink' })
      );
    });

    it('saves by the next source when the rules never answer', async () => {
      vi.useFakeTimers();
      try {
        mocks.rulebook.mockReturnValue(new Promise(() => undefined));
        mocks.history.mockResolvedValue([past('travel')]);
        setFragment();
        renderPage(true);
        await act(() =>
          vi.advanceTimersByTimeAsync(CAPTURE_HISTORY_TIMEOUT_MS)
        );
        expect(mocks.capture).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'travel' })
        );
      } finally {
        vi.useRealTimers();
      }
    });

    describe('built-in list', () => {
      function setListed() {
        window.history.replaceState(
          null,
          '',
          `/x#amt=4.50&cur=SGD&merchant=FairPrice&card=Visa&cat=Bills&at=${encodeURIComponent(at)}`
        );
      }

      async function savedType() {
        setListed();
        renderPage(true);
        expect(
          await screen.findByText('Saved', {}, { timeout: 5000 })
        ).toBeInTheDocument();
        expect(mocks.capture).toHaveBeenCalledWith(
          expect.objectContaining({ merchant: 'FairPrice' })
        );
        return mocks.capture.mock.calls[0]![0].type;
      }

      const withBook = (over: Record<string, unknown>) =>
        mocks.rulebook.mockResolvedValue({
          payload: { ...rulebook.payload, ...over },
        });

      it('beats cat when no rulebook is saved', async () => {
        expect(await savedType()).toBe('groceries');
      });

      it('loses to history', async () => {
        mocks.history.mockResolvedValue([past('travel', 'FairPrice')]);
        expect(await savedType()).toBe('travel');
      });

      it('loses to a rule', async () => {
        withBook({
          rules: [{ ...rulebook.payload.rules[0], matchTexts: ['fairprice'] }],
        });
        expect(await savedType()).toBe('gift');
      });

      it('is skipped when switched off', async () => {
        withBook({ builtInMerchants: false });
        expect(await savedType()).toBe('bills');
      });

      it('is skipped when the rulebook cannot be read', async () => {
        mocks.rulebook.mockRejectedValue(new Error('boom'));
        expect(await savedType()).toBe('bills');
      });

      it('is skipped when history cannot be read', async () => {
        mocks.history.mockRejectedValue(new Error('boom'));
        expect(await savedType()).toBe('bills');
      });

      it.each([
        ['the rulebook', mocks.rulebook],
        ['history', mocks.history],
      ])('is skipped when %s never answers', async (_name, read) => {
        read.mockReturnValue(new Promise(() => undefined));
        setListed();
        vi.useFakeTimers();
        try {
          renderPage(true);
          await act(() =>
            vi.advanceTimersByTimeAsync(CAPTURE_HISTORY_TIMEOUT_MS)
          );
          expect(mocks.capture).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'bills' })
          );
        } finally {
          vi.useRealTimers();
        }
      });
    });

    it('falls back to history when cat is invalid', async () => {
      mocks.history.mockResolvedValue([past('transport')]);
      setFragment('&cat=Pizza');
      renderPage(true);
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'transport' })
      );
    });

    it('uses other with no history', async () => {
      setFragment();
      renderPage(true);
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'other' })
      );
    });

    it('uses other when history fails to load', async () => {
      mocks.history.mockRejectedValue(new Error('boom'));
      setFragment();
      renderPage(true);
      expect(
        await screen.findByText('Saved', {}, { timeout: 5000 })
      ).toBeInTheDocument();
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'other' })
      );
    });

    it('waits for history, then falls back to other after the timeout', async () => {
      mocks.history.mockReturnValue(new Promise(() => undefined));
      setFragment();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        renderPage(true);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(CAPTURE_HISTORY_TIMEOUT_MS - 100);
        });
        expect(mocks.capture).not.toHaveBeenCalled();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(200);
        });
        await waitFor(() => expect(mocks.capture).toHaveBeenCalledTimes(1));
        expect(mocks.capture).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'other' })
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('auto-saves with the category from an already cached history', async () => {
      const client = new QueryClient();
      client.setQueryData(['expenses'], [past('health')]);
      // The refetch never lands, so only the cached rows can supply the category.
      mocks.history.mockReturnValue(new Promise(() => undefined));
      setFragment();
      render(
        <QueryClientProvider client={client}>
          <VaultLockProvider initiallyUnlocked payloadId="p0">
            <CaptureConfirm />
          </VaultLockProvider>
        </QueryClientProvider>
      );
      await screen.findByText('Saved');
      expect(mocks.capture).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'health' })
      );
    });

    it('waits for unlock instead of saving with a cached suggestion', async () => {
      setFragment();
      const client = new QueryClient();
      client.setQueryData(['expenses'], [past('health')]);
      render(
        <QueryClientProvider client={client}>
          <VaultLockProvider initiallyUnlocked={false} payloadId="p0">
            <CaptureConfirm />
          </VaultLockProvider>
        </QueryClientProvider>
      );
      await screen.findByText('Unlock with your PIN to save this expense.');
      expect(mocks.capture).not.toHaveBeenCalled();
    });
  });
});
