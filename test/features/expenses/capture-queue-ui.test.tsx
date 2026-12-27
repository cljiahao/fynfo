// @vitest-environment jsdom
import { VaultLockProvider, useVaultLock } from '@/features/auth';
import { CaptureConfirm } from '@/features/expenses/components/capture-confirm';
import { CAPTURE_QUEUE_KEY } from '@/features/expenses/constants';
import {
  enqueueCapture,
  readCaptureQueue,
  removeCaptureQueueEntry,
} from '@/features/expenses/lib/capture-queue';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ capture: vi.fn(), history: vi.fn() }));
vi.mock('@/features/expenses/actions/capture-actions', () => ({
  captureExpense: mocks.capture,
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  deleteExpense: vi.fn(),
  getExpenses: mocks.history,
}));

const at = new Date(Date.now() - 3_600_000).toISOString();
const queryClient = new QueryClient();

function UnlockButton() {
  const { unlock } = useVaultLock();
  return (
    <button type="button" onClick={unlock}>
      test-unlock
    </button>
  );
}

function renderPage(unlocked: boolean) {
  return render(
    <QueryClientProvider client={queryClient}>
      <VaultLockProvider initiallyUnlocked={unlocked} payloadId="p0">
        <CaptureConfirm />
        <UnlockButton />
      </VaultLockProvider>
    </QueryClientProvider>
  );
}

function setFragment() {
  window.history.replaceState(
    null,
    '',
    `/x#amt=4.50&cur=SGD&merchant=Cafe&card=Visa&cat=food_drink&at=${encodeURIComponent(at)}`
  );
}

function seed(merchant = 'Old') {
  return enqueueCapture({
    merchant,
    amountCents: 1250,
    card: 'Visa',
    type: 'other',
    at,
    sgd: true,
  });
}

beforeEach(() => {
  localStorage.clear();
  queryClient.clear();
  mocks.capture.mockReset();
  mocks.history.mockReset();
  mocks.history.mockResolvedValue([]);
  mocks.capture.mockResolvedValue({ status: 'saved', id: 'cap_1' });
  window.history.replaceState(null, '', '/x');
});
afterEach(() => cleanup());

describe('capture retry queue', () => {
  it('queues an unavailable auto-save and shows the count', async () => {
    setFragment();
    mocks.capture.mockResolvedValueOnce({ status: 'unavailable' });
    renderPage(true);
    expect(await screen.findByText('Pending captures (1)')).toBeInTheDocument();
    expect(readCaptureQueue()).toHaveLength(1);
  });

  it('queues a thrown save', async () => {
    setFragment();
    mocks.capture.mockRejectedValueOnce(new Error('offline'));
    renderPage(true);
    expect(await screen.findByText('Pending captures (1)')).toBeInTheDocument();
  });

  it('does not queue invalid results', async () => {
    setFragment();
    mocks.capture.mockResolvedValueOnce({ status: 'invalid' });
    renderPage(true);
    await screen.findByRole('button', { name: 'Save' });
    expect(readCaptureQueue()).toEqual([]);
    expect(screen.queryByText(/Pending captures \(/)).toBeNull();
  });

  it('does not queue a capture abandoned at the PIN prompt', async () => {
    setFragment();
    renderPage(false);
    await screen.findByText('Unlock with your PIN to save this expense.');
    expect(localStorage.getItem(CAPTURE_QUEUE_KEY)).toBeNull();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('clears the queued entry when a manual retry saves', async () => {
    setFragment();
    mocks.capture.mockResolvedValueOnce({ status: 'unavailable' });
    renderPage(true);
    await screen.findByText('Pending captures (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(readCaptureQueue()).toEqual([]);
  });

  it('groups thousands in a pending amount', () => {
    enqueueCapture({
      merchant: 'Big',
      amountCents: 120000,
      card: 'Visa',
      type: 'other',
      at,
      sgd: true,
    });
    renderPage(false);
    expect(screen.getByText(/Big \$1,200\.00/)).toBeInTheDocument();
  });

  it('shows the SGD amount typed for a foreign tap, with a short date', () => {
    enqueueCapture({
      merchant: 'Abroad',
      amountCents: 640,
      card: 'Visa',
      type: 'other',
      at,
      sgd: false,
    });
    renderPage(false);
    expect(screen.getByText(/Abroad \$6\.40/)).toHaveTextContent(
      format(parseISO(at.slice(0, 10)), 'd MMM')
    );
  });

  it('does not retry while locked and retries after unlock', async () => {
    seed();
    renderPage(false);
    expect(screen.getByText('Pending captures (1)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry now' })).toBeDisabled();
    expect(mocks.capture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('test-unlock'));
    await waitFor(() => expect(mocks.capture).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(readCaptureQueue()).toEqual([]));
    expect(mocks.capture).toHaveBeenCalledWith(
      expect.objectContaining({ merchant: 'Old', amountCents: 1250 })
    );
  });

  it('clears an entry on a duplicate result', async () => {
    seed();
    mocks.capture.mockResolvedValue({ status: 'duplicate' });
    renderPage(true);
    await waitFor(() => expect(readCaptureQueue()).toEqual([]));
  });

  it('keeps the entry when the retry is unavailable', async () => {
    seed();
    mocks.capture.mockResolvedValue({ status: 'unavailable' });
    renderPage(true);
    await waitFor(() => expect(mocks.capture).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Retry now' })).toBeEnabled()
    );
    expect(readCaptureQueue()).toHaveLength(1);
  });

  it('retries on the online event', async () => {
    seed();
    mocks.capture.mockResolvedValueOnce({ status: 'unavailable' });
    renderPage(true);
    await waitFor(() => expect(mocks.capture).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Retry now' })).toBeEnabled()
    );
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(readCaptureQueue()).toEqual([]));
    expect(mocks.capture).toHaveBeenCalledTimes(2);
  });

  it('removes and reports an entry the server rejects', async () => {
    seed();
    mocks.capture.mockResolvedValue({ status: 'invalid' });
    renderPage(true);
    expect(
      await screen.findByText(/1 pending capture was rejected/)
    ).toBeInTheDocument();
    expect(readCaptureQueue()).toEqual([]);
  });

  it('asks before discarding one entry and then all', async () => {
    seed('A');
    seed('B');
    seed('C');
    renderPage(false);
    expect(screen.getByText('Pending captures (3)')).toBeInTheDocument();
    const discardFirst = () =>
      fireEvent.click(screen.getAllByRole('button', { name: 'Discard' })[0]!);
    const confirm = () =>
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Discard',
        })
      );
    discardFirst();
    expect(screen.getByRole('dialog')).toHaveTextContent('A on ');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readCaptureQueue()).toHaveLength(3);
    discardFirst();
    confirm();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Pending captures (2)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard all' }));
    expect(readCaptureQueue()).toHaveLength(2);
    confirm();
    expect(screen.queryByText(/Pending captures \(/)).toBeNull();
    expect(readCaptureQueue()).toEqual([]);
  });

  it('does not send an entry discarded while another retry is in flight', async () => {
    const first = seed('A');
    const second = seed('B');
    expect(first && second).toBeTruthy();
    let release: (value: unknown) => void = () => undefined;
    mocks.capture.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      })
    );
    renderPage(true);
    await waitFor(() => expect(mocks.capture).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Discard all' })).toBeDisabled();
    removeCaptureQueueEntry(second!);
    await act(async () => release({ status: 'saved', id: 'x' }));
    await waitFor(() => expect(readCaptureQueue()).toEqual([]));
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  it('makes one call per entry when triggers overlap', async () => {
    seed();
    let release: (value: unknown) => void = () => undefined;
    mocks.capture.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      })
    );
    renderPage(false);
    fireEvent.click(screen.getByText('test-unlock'));
    await waitFor(() => expect(mocks.capture).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
    await act(async () => release({ status: 'saved', id: 'x' }));
    await waitFor(() => expect(readCaptureQueue()).toEqual([]));
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  it('does not queue a failed Save as new anyway', async () => {
    setFragment();
    mocks.capture.mockResolvedValueOnce({ status: 'duplicate' });
    renderPage(true);
    const button = await screen.findByRole('button', {
      name: 'Save as new anyway',
    });
    mocks.capture.mockResolvedValueOnce({ status: 'unavailable' });
    fireEvent.click(button);
    await screen.findByText(/Could not save right now. Try again./);
    expect(readCaptureQueue()).toEqual([]);
  });

  it('re-queues when the queued entry was discarded before a retry fails', async () => {
    setFragment();
    mocks.capture.mockResolvedValueOnce({ status: 'unavailable' });
    renderPage(true);
    await screen.findByText('Pending captures (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Discard',
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(readCaptureQueue()).toEqual([]);
    mocks.capture.mockResolvedValueOnce({ status: 'unavailable' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Pending captures (1)')).toBeInTheDocument();
  });
});
