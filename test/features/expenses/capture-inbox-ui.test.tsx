// @vitest-environment jsdom
import { CaptureInbox } from '@/features/expenses/components/capture-inbox';
import { EXPENSE_KEY } from '@/features/expenses/constants';
import { HydrationReady, PageHydrationProvider } from '@/lib/page-hydration';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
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
let amountsHidden = false;
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    mask: (value: string) => (amountsHidden ? 'Hidden' : value),
  }),
}));
const actions = vi.hoisted(() => ({
  run: vi.fn(),
  add: vi.fn(),
  discard: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  deleteExpense: actions.remove,
}));
vi.mock('@/features/expenses/actions/capture-inbox-actions', () => ({
  runCaptureInbox: actions.run,
  addCaptureInboxEntry: actions.add,
  discardCaptureInboxEntry: actions.discard,
}));

const result = (over: object = {}) => ({
  reset: false,
  filed: [],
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

const tap = (id: string) => ({
  id,
  merchant: `Shop ${id}`,
  amountCents: 1230,
  date: '2026-12-13T00:00:00.000Z',
  category: 'food_drink',
});
const taps = (count: number) =>
  Array.from({ length: count }, (_, i) => tap(`t${i}`));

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
  amountsHidden = false;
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
      .mockResolvedValueOnce(result({ filed: taps(50), hasMore: true }))
      .mockResolvedValueOnce(result({ filed: [tap('x'), tap('y'), tap('z')] }));
    render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(2);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: EXPENSE_KEY }]]);
    expect(screen.getByRole('button', { name: '53 taps saved' })).toBeTruthy();
  });

  it.each([
    ['no progress', result({ hasMore: true })],
    [
      'a failed batch',
      result({ hasMore: true, filed: [tap('a')], failed: true }),
    ],
  ])('ends the loop on %s', async (_name, value) => {
    actions.run.mockResolvedValue(value);
    render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(1);
  });

  it('ends the loop on an error and still refreshes what was filed', async () => {
    actions.run
      .mockResolvedValueOnce(result({ filed: taps(50), hasMore: true }))
      .mockRejectedValueOnce(new Error('Vault is locked'));
    render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toBe('50 taps saved');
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
    actions.add.mockResolvedValue({ status: 'filed', entry: tap('a') });
    actions.discard.mockResolvedValue(undefined);
    render(tree(false));
    await wait();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]!);
    });
    expect(actions.add).toHaveBeenCalledWith('a', undefined);
    expect(screen.queryByText('Shop a')).toBeNull();
    expect(screen.getByRole('button', { name: '1 tap saved' })).toBeTruthy();
    expect(invalidate).toHaveBeenCalledTimes(1);
    await click('Discard');
    expect(actions.discard).toHaveBeenCalledWith('b');
    expect(screen.queryByText('Shop b')).toBeNull();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('groups thousands in a foreign figure', async () => {
    const entry = held('a', 'USD');
    actions.run.mockResolvedValue(
      result({
        held: [{ ...entry, tap: { ...entry.tap, amountCents: 120000 } }],
      })
    );
    render(tree(true));
    await wait();
    expect(screen.getByText(/USD 1,200\.00/)).toBeTruthy();
  });

  it('sends the SGD amount for a foreign tap', async () => {
    actions.run.mockResolvedValue(result({ held: [held('a', 'USD')] }));
    actions.add.mockResolvedValue({ status: 'duplicate' });
    render(tree(false));
    await wait();
    fireEvent.change(screen.getByLabelText('SGD amount for Shop a'), {
      target: { value: '16.50' },
    });
    await click('Add');
    expect(actions.add).toHaveBeenCalledWith('a', '16.50');
    expect(screen.getByText(/Possible duplicate/)).toBeTruthy();
  });

  it('words an unknown currency instead of showing its code', async () => {
    actions.run.mockResolvedValue(result({ held: [held('a', 'XXX')] }));
    render(tree(false));
    await wait();
    expect(screen.getByText(/12\.30 foreign currency/)).toBeTruthy();
    expect(screen.queryByText(/XXX/)).toBeNull();
    expect(screen.getByLabelText('SGD amount for Shop a')).toBeTruthy();
  });

  it('hides the amount of an unknown-currency tap', async () => {
    amountsHidden = true;
    actions.run.mockResolvedValue(result({ held: [held('a', 'XXX')] }));
    render(tree(false));
    await wait();
    expect(screen.getByText(/Hidden/)).toBeTruthy();
    expect(screen.queryByText(/12\.30|foreign currency/)).toBeNull();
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
    actions.add.mockResolvedValue({ status: 'reset' });
    render(tree(false));
    await wait();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]!);
    });
    expect(screen.getByRole('alert').textContent).toContain('was reset');
    expect(screen.queryByText('Shop b')).toBeNull();
  });

  it('warns after capture was reset and links to the setup sheet', async () => {
    actions.run.mockResolvedValue(result({ reset: true }));
    render(tree(false));
    await wait();
    expect(screen.getByRole('alert').textContent).toContain('was reset');
    expect(
      screen.getByRole('link', { name: 'Apple Pay setup' }).getAttribute('href')
    ).toBe('/dashboard/spending?setup=apple-pay');
  });

  it('says how many taps were saved, collapsed until opened', async () => {
    actions.run.mockResolvedValue(result({ filed: [tap('a')] }));
    render(tree(false));
    await wait();
    const line = screen.getByRole('button', { name: '1 tap saved' });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('status').textContent).toBe('1 tap saved');
    expect(screen.queryByText('Shop a')).toBeNull();
    await click('1 tap saved');
    expect(line.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Shop a')).toBeTruthy();
    expect(screen.getByText(/12\.30 · 13 Dec · Food & Drink/)).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'View in Spending' })
        .getAttribute('href')
    ).toBe('/dashboard/spending');
  });

  it('masks amounts while they are hidden', async () => {
    amountsHidden = true;
    actions.run.mockResolvedValue(result({ filed: [tap('a'), tap('b')] }));
    const { container } = render(tree(false));
    await wait();
    await click('2 taps saved');
    expect(screen.getAllByText(/^Hidden · 13 Dec/)).toHaveLength(2);
    expect(container.textContent).not.toContain('12.30');
  });

  it('shares one card with the held taps', async () => {
    actions.run.mockResolvedValue(
      result({ filed: [tap('a')], held: [held('b')] })
    );
    render(tree(false));
    await wait();
    const card = screen.getByRole('region', { name: 'Captured taps' });
    expect(card.textContent).toContain('1 tap saved');
    expect(card.textContent).toContain('Shop b');
    expect(screen.getAllByRole('region')).toHaveLength(1);
  });

  it('removes a saved tap and drops the line with the last one', async () => {
    client.setQueryData(EXPENSE_KEY, [{ id: 'a' }, { id: 'b' }]);
    actions.run.mockResolvedValue(result({ filed: [tap('a'), tap('b')] }));
    actions.remove.mockResolvedValue(undefined);
    render(tree(false));
    await wait();
    invalidate.mockClear();
    await click('2 taps saved');
    await click('Remove Shop a');
    expect(actions.remove).toHaveBeenCalledWith('a');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: EXPENSE_KEY });
    expect(screen.queryByText('Shop a')).toBeNull();
    await click('Remove Shop b');
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('keeps a saved tap and says so when Remove fails', async () => {
    client.setQueryData(EXPENSE_KEY, [{ id: 'a' }]);
    actions.run.mockResolvedValue(result({ filed: [tap('a')] }));
    actions.remove.mockRejectedValue(new Error('nope'));
    render(tree(false));
    await wait();
    invalidate.mockClear();
    await click('1 tap saved');
    await click('Remove Shop a');
    expect(invalidate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Try again.');
    expect(screen.getByText('Shop a')).toBeTruthy();
    expect(client.getQueryData(EXPENSE_KEY)).toEqual([{ id: 'a' }]);
  });

  it('never holds an empty expense list while a Remove is pending', async () => {
    actions.run.mockResolvedValue(result({ filed: [tap('a')] }));
    actions.remove.mockReturnValue(new Promise(() => {}));
    render(tree(false));
    await wait();
    await click('1 tap saved');
    await click('Remove Shop a');
    expect(actions.remove).toHaveBeenCalledWith('a');
    expect(client.getQueryData(EXPENSE_KEY)).toBeUndefined();
    expect(client.getQueryState(EXPENSE_KEY)?.status).not.toBe('success');
  });

  it.each([
    ['the first load', false],
    ['a refetch', true],
  ])('refetches after a Remove during %s', async (_name, loaded) => {
    const pending: ((rows: { id: string }[]) => void)[] = [];
    const read = vi.fn(
      () =>
        new Promise<{ id: string }[]>((resolve) => {
          pending.push(resolve);
        })
    );
    if (loaded) client.setQueryData(EXPENSE_KEY, []);
    function Observer() {
      useQuery({ queryKey: EXPENSE_KEY, queryFn: read });
      return null;
    }
    actions.run.mockResolvedValue(result({ filed: [tap('a'), tap('b')] }));
    actions.remove.mockResolvedValue(undefined);
    render(
      <>
        {tree(false)}
        <QueryClientProvider client={client}>
          <Observer />
        </QueryClientProvider>
      </>
    );
    await wait();
    const before = pending.length;
    expect(before).toBeGreaterThan(0);
    await click('2 taps saved');
    await click('Remove Shop a');
    expect(pending).toHaveLength(before + 1);
    await act(async () => {
      pending[before]!([{ id: 'b' }]);
      for (const stale of pending.slice(0, before)) {
        stale([{ id: 'a' }, { id: 'b' }]);
      }
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(client.getQueryData(EXPENSE_KEY)).toEqual([{ id: 'b' }]);
  });

  it('keeps each row disabled until its own action ends', async () => {
    const finish: Record<string, () => void> = {};
    actions.run.mockResolvedValue(result({ filed: [tap('a'), tap('b')] }));
    actions.remove.mockImplementation(
      (id: string) =>
        new Promise<void>((resolve) => {
          finish[id] = resolve;
        })
    );
    render(tree(false));
    await wait();
    await click('2 taps saved');
    await click('Remove Shop a');
    await click('Remove Shop b');
    const button = (name: string) =>
      screen.getByRole<HTMLButtonElement>('button', { name });
    expect(button('Remove Shop a').disabled).toBe(true);
    expect(button('Remove Shop b').disabled).toBe(true);
    await act(async () => {
      finish.a!();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByText('Shop a')).toBeNull();
    expect(button('Remove Shop b').disabled).toBe(true);
  });

  it('keeps the list across later runs', async () => {
    actions.run
      .mockResolvedValueOnce(result({ filed: [tap('a')] }))
      .mockResolvedValueOnce(result({ filed: [tap('b')] }));
    render(tree(false));
    await wait();
    await wait(60_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(screen.getByRole('button', { name: '2 taps saved' })).toBeTruthy();
  });
});
