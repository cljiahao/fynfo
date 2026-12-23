// @vitest-environment jsdom
import { CaptureInbox } from '@/features/expenses/components/capture-inbox';
import { EXPENSE_KEY } from '@/features/expenses/constants';
import { HydrationReady, PageHydrationProvider } from '@/lib/page-hydration';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pathname = '/dashboard/spending';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({ mask: (value: string) => value }),
}));
const actions = vi.hoisted(() => ({
  run: vi.fn(),
  add: vi.fn(),
  discard: vi.fn(),
}));
vi.mock('@/features/expenses/actions/capture-inbox-actions', () => ({
  runCaptureInbox: actions.run,
  addCaptureInboxEntry: actions.add,
  discardCaptureInboxEntry: actions.discard,
}));

const result = (over: object = {}) => ({
  reset: false,
  filed: 0,
  newlyHeld: 0,
  held: [],
  hasMore: false,
  failed: false,
  ...over,
});
const held = (id: string, currency = 'SGD') => ({
  id,
  reason: currency === 'SGD' ? 'possible-duplicate' : 'needs-amount',
  tap: {
    merchant: `Shop ${id}`,
    amountCents: 1230,
    currency,
    at: '2026-12-13T10:15:00+08:00',
  },
});

let client: QueryClient;
let invalidate: ReturnType<typeof vi.spyOn>;

const tree = (hydrated: boolean) => (
  <QueryClientProvider client={client}>
    <PageHydrationProvider>
      <CaptureInbox />
      {hydrated ? <HydrationReady /> : null}
    </PageHydrationProvider>
  </QueryClientProvider>
);
const wait = (ms = 300) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(() => {
  pathname = '/dashboard/spending';
  vi.resetAllMocks();
  vi.useFakeTimers();
  client = new QueryClient();
  invalidate = vi.spyOn(client, 'invalidateQueries');
  actions.run.mockResolvedValue(result());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CaptureInbox', () => {
  it('shows nothing and refetches nothing for an empty inbox', async () => {
    const { container } = render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(1);
    expect(invalidate).not.toHaveBeenCalled();
    expect(container.textContent).toBe('');
  });

  it('waits for hydration on Home', async () => {
    pathname = '/dashboard';
    const { rerender } = render(tree(false));
    await wait(1000);
    expect(actions.run).not.toHaveBeenCalled();
    rerender(tree(true));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(1);
  });

  it('starts on Home after the fallback', async () => {
    pathname = '/dashboard';
    render(tree(false));
    await wait(3900);
    expect(actions.run).not.toHaveBeenCalled();
    await wait(200);
    expect(actions.run).toHaveBeenCalledTimes(1);
  });

  it('loops while there is more, then invalidates once', async () => {
    actions.run
      .mockResolvedValueOnce(result({ filed: 50, hasMore: true }))
      .mockResolvedValueOnce(result({ filed: 3 }));
    render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(2);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: EXPENSE_KEY }]]);
  });

  it.each([
    ['no progress', result({ hasMore: true })],
    ['a failed batch', result({ hasMore: true, filed: 1, failed: true })],
  ])('ends the loop on %s', async (_name, value) => {
    actions.run.mockResolvedValue(value);
    render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(1);
  });

  it('ends the loop on an error and still refreshes what was filed', async () => {
    actions.run
      .mockResolvedValueOnce(result({ filed: 50, hasMore: true }))
      .mockRejectedValueOnce(new Error('Vault is locked'));
    const { container } = render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('');
  });

  it('runs again when the tab returns, at most once a minute', async () => {
    render(tree(false));
    await wait();
    const show = () =>
      act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    await show();
    expect(actions.run).toHaveBeenCalledTimes(1);
    await wait(60_000);
    await show();
    expect(actions.run).toHaveBeenCalledTimes(2);
  });

  it('adds and discards held taps', async () => {
    actions.run.mockResolvedValue(result({ held: [held('a'), held('b')] }));
    actions.add.mockResolvedValue('filed');
    actions.discard.mockResolvedValue(undefined);
    render(tree(false));
    await wait();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]!);
    });
    expect(actions.add).toHaveBeenCalledWith('a', undefined);
    expect(screen.queryByText('Shop a')).toBeNull();
    expect(invalidate).toHaveBeenCalledTimes(1);
    await click('Discard');
    expect(actions.discard).toHaveBeenCalledWith('b');
    expect(screen.queryByLabelText('Taps to review')).toBeNull();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('sends the SGD amount for a foreign tap', async () => {
    actions.run.mockResolvedValue(result({ held: [held('a', 'USD')] }));
    actions.add.mockResolvedValue('duplicate');
    render(tree(false));
    await wait();
    fireEvent.change(screen.getByLabelText('SGD amount for Shop a'), {
      target: { value: '16.50' },
    });
    await click('Add');
    expect(actions.add).toHaveBeenCalledWith('a', '16.50');
    expect(screen.getByText(/Possible duplicate/)).toBeTruthy();
  });

  it('keeps the row and says so when an action fails', async () => {
    actions.run.mockResolvedValue(result({ held: [held('a')] }));
    actions.discard.mockRejectedValue(new Error('nope'));
    render(tree(false));
    await wait();
    await click('Discard');
    expect(screen.getByRole('alert').textContent).toBe('Try again.');
    expect(screen.getByText('Shop a')).toBeTruthy();
  });

  it('warns and clears held taps when Add finds capture was reset', async () => {
    actions.run.mockResolvedValue(result({ held: [held('a'), held('b')] }));
    actions.add.mockResolvedValue('reset');
    render(tree(false));
    await wait();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]!);
    });
    expect(screen.getByRole('alert').textContent).toContain('was reset');
    expect(screen.queryByText('Shop b')).toBeNull();
  });

  it('warns after capture was reset', async () => {
    actions.run.mockResolvedValue(result({ reset: true }));
    render(tree(false));
    await wait();
    expect(screen.getByRole('alert').textContent).toContain('was reset');
  });
});
