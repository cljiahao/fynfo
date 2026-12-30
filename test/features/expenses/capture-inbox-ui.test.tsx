// @vitest-environment jsdom
import {
  CaptureInboxProvider,
  CaptureResetWarning,
} from '@/features/expenses/components/capture-inbox';
import { NotificationBell } from '@/features/expenses/components/notification-bell';
import { EXPENSE_KEY } from '@/features/expenses/constants';
import { createUnseenTapsStore } from '@/features/expenses/lib/unseen-taps';
import { HydrationReady, PageHydrationProvider } from '@/lib/page-hydration';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pathname = '/dashboard/spending';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
let amountsHidden = false;
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    mask: (value: string) => (amountsHidden ? 'Hidden' : value),
    hidden: amountsHidden,
    canReveal: () => !amountsHidden,
    getHideEpoch: () => 0,
  }),
}));
const actions = vi.hoisted(() => ({
  run: vi.fn(),
  add: vi.fn(),
  discard: vi.fn(),
  expenses: vi.fn(),
  rulebook: vi.fn(),
}));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: actions.rulebook,
  saveMerchantRulebook: vi.fn(),
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  getExpenses: actions.expenses,
}));
vi.mock('@/features/expenses/actions/capture-inbox-actions', () => ({
  runCaptureInbox: actions.run,
  addCaptureInboxEntry: actions.add,
  discardCaptureInboxEntry: actions.discard,
}));

const NOW = new Date('2026-12-14T12:00:00+08:00');
const UNSEEN_KEY = 'fynfo_unseen_taps:user-1';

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
const expense = (id: string, at?: string) => ({
  id,
  item: `Shop ${id}`,
  amount: 12.3,
  date: `${(at ?? '2026-12-13').slice(0, 10)}T00:00:00.000Z`,
  type: 'food_drink',
  info: '',
  split_type: 'own',
  ...(at ? { capture: { at } } : {}),
});

let client: QueryClient;
let invalidate: ReturnType<typeof vi.spyOn>;

const tree = (hydrated: boolean) => (
  <QueryClientProvider client={client}>
    <PageHydrationProvider>
      <CaptureInboxProvider userId="user-1">
        <NotificationBell />
        <CaptureResetWarning />
      </CaptureInboxProvider>
      {hydrated ? <HydrationReady /> : null}
    </PageHydrationProvider>
  </QueryClientProvider>
);
const wait = (ms = 300) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const press = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element);
    await vi.advanceTimersByTimeAsync(10);
  });
const click = (name: string | RegExp) =>
  press(screen.getByRole('button', { name }));
const bell = () => screen.getByRole('button', { name: /^Notifications/ });
const openBell = async () => {
  await press(bell());
  await wait(10);
};
const panel = () => screen.getByRole('dialog', { name: 'Notifications' });
const escape = () =>
  act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });
    await vi.advanceTimersByTimeAsync(10);
  });

beforeEach(() => {
  pathname = '/dashboard/spending';
  amountsHidden = false;
  localStorage.clear();
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invalidate = vi.spyOn(client, 'invalidateQueries');
  actions.run.mockResolvedValue(result());
  actions.expenses.mockResolvedValue([]);
  actions.rulebook.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('inbox drain', () => {
  it('runs once per load, whether or not the bell is opened', async () => {
    const view = render(tree(true));
    await wait();
    await openBell();
    await escape();
    pathname = '/dashboard/wealth';
    view.rerender(tree(true));
    await openBell();
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(1);
  });

  it('shows no card and refetches nothing for an empty inbox', async () => {
    const { container } = render(tree(false));
    await wait();
    expect(invalidate).not.toHaveBeenCalled();
    expect(container.textContent).toBe('');
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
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

  it('loops while there is more, then refreshes once', async () => {
    actions.run
      .mockResolvedValueOnce(result({ filed: taps(50), hasMore: true }))
      .mockResolvedValueOnce(result({ filed: [tap('x'), tap('y'), tap('z')] }));
    render(tree(false));
    await wait();
    expect(actions.run).toHaveBeenCalledTimes(2);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: EXPENSE_KEY }]]);
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 53 new');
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

  it('keeps what was filed when a later batch errors, and says so', async () => {
    actions.run
      .mockResolvedValueOnce(result({ filed: taps(50), hasMore: true }))
      .mockRejectedValueOnce(new Error('Vault is locked'));
    render(tree(false));
    await wait();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toBe('50 taps saved');
    await openBell();
    expect(panel().textContent).toContain('Could not check for new taps.');
  });

  it('restarts a first read that began before the tap was saved', async () => {
    let finish: (value: unknown) => void = () => {};
    actions.run.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    actions.expenses.mockReturnValueOnce(new Promise(() => {}));
    render(tree(true));
    await wait();
    await openBell();
    await act(async () => finish(result({ filed: [tap('a')] })));
    await wait();
    expect(actions.expenses).toHaveBeenCalledTimes(2);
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
});

describe('badge', () => {
  it('counts held taps and unseen saved ones; opening keeps only the held', async () => {
    actions.run.mockResolvedValue(
      result({ filed: [tap('a')], held: [held('b')] })
    );
    render(tree(false));
    await wait();
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 2 new');
    await openBell();
    await escape();
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 1 new');
  });

  it('marks a tap saved while the panel is open as seen', async () => {
    actions.run
      .mockResolvedValueOnce(result())
      .mockResolvedValueOnce(result({ filed: [tap('a')] }));
    render(tree(false));
    await wait();
    await openBell();
    await wait(60_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await wait();
    expect(localStorage.getItem(UNSEEN_KEY)).toBe('[]');
  });

  it('survives a reload as ids alone, until the bell is opened', async () => {
    actions.run.mockResolvedValueOnce(result({ filed: [tap('a')] }));
    render(tree(false));
    await wait();
    expect(localStorage.getItem(UNSEEN_KEY)).toBe('["a"]');
    cleanup();
    render(tree(false));
    await wait();
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 1 new');
    // The expense was deleted since, so the list no longer has it.
    await openBell();
    await escape();
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
    expect(localStorage.getItem(UNSEEN_KEY)).toBe('[]');
  });

  it.each(['not json', '{"a":1}', '[1,null]'])(
    'ignores the stored value %s',
    async (stored) => {
      localStorage.setItem(UNSEEN_KEY, stored);
      render(tree(false));
      await wait();
      expect(bell().getAttribute('aria-label')).toBe('Notifications');
    }
  );

  it('does not show another account what is unseen', async () => {
    localStorage.setItem('fynfo_unseen_taps:user-2', '["z"]');
    render(tree(false));
    await wait();
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
  });

  it('keeps at most 100 ids', async () => {
    actions.run.mockResolvedValue(result({ filed: taps(120) }));
    render(tree(false));
    await wait();
    expect(JSON.parse(localStorage.getItem(UNSEEN_KEY)!)).toHaveLength(100);
  });

  it('works when storage is unavailable', async () => {
    const blocked = () => {
      throw new Error('SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    actions.run.mockResolvedValue(result({ filed: [tap('a')] }));
    render(tree(false));
    await wait();
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 1 new');
    await openBell();
    await escape();
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
  });
});

describe('saved list', () => {
  it('reads expenses only once the panel opens', async () => {
    render(tree(true));
    await wait();
    expect(actions.expenses).not.toHaveBeenCalled();
    await openBell();
    expect(actions.expenses).toHaveBeenCalledTimes(1);
  });

  it('does not read or seed expenses before hydration', async () => {
    pathname = '/dashboard';
    const view = render(tree(false));
    await openBell();
    expect(actions.expenses).not.toHaveBeenCalled();
    expect(client.getQueryData(EXPENSE_KEY)).toBeUndefined();
    expect(panel().textContent).toContain('Loading saved taps…');
    view.rerender(tree(true));
    await wait();
    expect(actions.expenses).toHaveBeenCalledTimes(1);
  });

  it('reuses expenses already loaded', async () => {
    client = new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000 } },
    });
    client.setQueryData(EXPENSE_KEY, [
      expense('a', '2026-12-13T10:00:00+08:00'),
    ]);
    render(tree(true));
    await wait();
    await openBell();
    expect(within(panel()).getByText('Shop a')).toBeTruthy();
    expect(actions.expenses).not.toHaveBeenCalled();
  });

  it('lists the last week of taps, newest first, linking to each row', async () => {
    actions.expenses.mockResolvedValue([
      expense('old', '2026-12-07T11:00:00+08:00'),
      expense('typed'),
      expense('a', '2026-12-12T09:00:00+08:00'),
      expense('b', '2026-12-13T09:00:00+08:00'),
    ]);
    render(tree(true));
    await wait();
    await openBell();
    const rows = within(panel()).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      '/dashboard/spending?view=transactions&expense=b',
      '/dashboard/spending?view=transactions&expense=a',
    ]);
    expect(rows[0]!.textContent).toBe('Shop b$12.30 · 13 Dec · Food & Drink');
    expect(
      within(panel()).queryByRole('button', { name: /remove|delete/i })
    ).toBeNull();
  });

  it('closes on a row press and leaves focus to the page', async () => {
    actions.expenses.mockResolvedValue([
      expense('a', '2026-12-13T09:00:00+08:00'),
    ]);
    render(tree(true));
    await wait();
    await openBell();
    const row = within(panel()).getByRole('link');
    row.addEventListener('click', (event) => event.preventDefault());
    await press(row);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).not.toBe(bell());
  });

  it('moves focus into the panel and back to the bell on Escape', async () => {
    render(tree(true));
    await openBell();
    expect(panel().contains(document.activeElement)).toBe(true);
    await escape();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(bell());
  });

  it('closes when the page changes and stays closed on the way back', async () => {
    const view = render(tree(true));
    await openBell();
    pathname = '/dashboard/wealth';
    view.rerender(tree(true));
    await wait();
    pathname = '/dashboard/spending';
    view.rerender(tree(true));
    await wait();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says when the week is empty', async () => {
    render(tree(true));
    await wait();
    await openBell();
    expect(panel().textContent).toContain('No taps saved in the last 7 days.');
  });

  it('offers another try when the read fails', async () => {
    // Twice: the hook retries once on its own.
    actions.expenses
      .mockRejectedValueOnce(new Error('nope'))
      .mockRejectedValueOnce(new Error('nope'));
    render(tree(true));
    await wait();
    await openBell();
    await wait(5000);
    expect(panel().textContent).toContain('Could not load saved taps.');
    await click('Try again');
    expect(panel().textContent).toContain('No taps saved');
  });

  it('masks amounts while they are hidden', async () => {
    amountsHidden = true;
    actions.run.mockResolvedValue(result({ held: [held('h')] }));
    actions.expenses.mockResolvedValue([
      expense('a', '2026-12-13T09:00:00+08:00'),
    ]);
    render(tree(true));
    await wait();
    await openBell();
    expect(panel().textContent).toContain('Hidden · 13 Dec');
    expect(panel().textContent).not.toContain('12.30');
    await click('Discard');
    expect(document.body.textContent).not.toContain('12.30');
  });
});

describe('needs you', () => {
  const openWith = async (...entries: object[]) => {
    actions.run.mockResolvedValue(result({ held: entries }));
    render(tree(false));
    await wait();
    await openBell();
  };
  const confirm = () =>
    within(screen.getByRole('dialog', { name: 'Discard this tap?' }));

  it('comes before the saved list', async () => {
    await openWith(held('a'));
    const sections = within(panel()).getAllByRole('region');
    expect(sections.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Needs you',
      'Saved',
    ]);
  });

  it('adds a held tap', async () => {
    actions.add.mockResolvedValue({ status: 'filed', entry: tap('a') });
    await openWith(held('a'));
    await click('Add');
    expect(actions.add).toHaveBeenCalledWith('a', undefined);
    expect(
      within(panel()).queryByRole('region', { name: 'Needs you' })
    ).toBeNull();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(panel().contains(document.activeElement)).toBe(true);
    expect(bell).toThrow();
    await escape();
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
  });

  it('asks before discarding', async () => {
    actions.discard.mockResolvedValue(undefined);
    await openWith(held('a'), held('b'));
    await press(
      within(panel()).getAllByRole('button', { name: 'Discard' })[0]!
    );
    expect(actions.discard).not.toHaveBeenCalled();
    await press(confirm().getByRole('button', { name: 'Cancel' }));
    expect(within(panel()).getByText('Shop a')).toBeTruthy();
    expect(actions.discard).not.toHaveBeenCalled();

    await press(
      within(panel()).getAllByRole('button', { name: 'Discard' })[0]!
    );
    await press(confirm().getByRole('button', { name: 'Discard' }));
    await wait();
    expect(actions.discard).toHaveBeenCalledWith('a');
    expect(within(panel()).queryByText('Shop a')).toBeNull();
    expect(panel().contains(document.activeElement)).toBe(true);
  });

  it('keeps the row and says so when Discard fails', async () => {
    actions.discard.mockRejectedValue(new Error('nope'));
    await openWith(held('a'));
    await click('Discard');
    await press(confirm().getByRole('button', { name: 'Discard' }));
    await wait();
    expect(within(panel()).getByRole('alert').textContent).toBe('Try again.');
    expect(within(panel()).getByText('Shop a')).toBeTruthy();
  });

  it('offers only Discard for an unreadable tap', async () => {
    await openWith({ id: 'a', reason: 'unreadable' });
    expect(within(panel()).queryByRole('button', { name: 'Add' })).toBeNull();
    expect(within(panel()).queryByRole('textbox')).toBeNull();
    expect(
      within(panel()).getByRole('button', { name: 'Discard' })
    ).toBeTruthy();
  });

  it('asks for the SGD amount of a foreign tap only', async () => {
    actions.add.mockResolvedValue({ status: 'duplicate' });
    await openWith(held('a', 'USD'), held('b'));
    expect(within(panel()).getAllByRole('textbox')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('SGD amount for Shop a'), {
      target: { value: '16.50' },
    });
    await press(within(panel()).getAllByRole('button', { name: 'Add' })[0]!);
    expect(actions.add).toHaveBeenCalledWith('a', '16.50');
    expect(within(panel()).getAllByText(/Possible duplicate/)).toHaveLength(2);
  });

  it('groups thousands in a foreign figure', async () => {
    const entry = held('a', 'USD');
    await openWith({ ...entry, tap: { ...entry.tap, amountCents: 120000 } });
    expect(within(panel()).getByText(/USD 1,200\.00/)).toBeTruthy();
  });

  it('words an unknown currency instead of showing its code', async () => {
    await openWith(held('a', 'XXX'));
    expect(within(panel()).getByText(/12\.30 foreign currency/)).toBeTruthy();
    expect(within(panel()).queryByText(/XXX/)).toBeNull();
  });
});

describe('reset warning', () => {
  const warning = () => screen.queryByText(/Background capture was reset/);

  it('stays on the page, links to setup and can be closed', async () => {
    actions.run.mockResolvedValue(result({ reset: true }));
    render(tree(false));
    await wait();
    expect(screen.getByRole('alert').textContent).toContain('was reset');
    expect(
      screen.getByRole('link', { name: 'Apple Pay setup' }).getAttribute('href')
    ).toBe('/dashboard/spending?setup=apple-pay');
    await click('Close warning');
    expect(warning()).toBeNull();
  });

  it('comes back when a new reset is reported, and clears held taps', async () => {
    actions.run.mockResolvedValue(result({ reset: true, held: [] }));
    actions.run.mockResolvedValueOnce(
      result({ reset: true, held: [held('a'), held('b')] })
    );
    actions.add.mockResolvedValue({ status: 'reset' });
    render(tree(false));
    await wait();
    await click('Close warning');
    await openBell();
    await press(within(panel()).getAllByRole('button', { name: 'Add' })[0]!);
    expect(within(panel()).getByRole('alert').textContent).toContain(
      'was reset'
    );
    await escape();
    expect(warning()).toBeTruthy();
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
  });
});

describe('announcement', () => {
  it('says once what arrived, and nothing new on navigation', async () => {
    actions.run.mockResolvedValue(
      result({ filed: [tap('a')], held: [held('b')], newlyHeld: 1 })
    );
    const view = render(tree(false));
    const status = screen.getByRole('status');
    await wait();
    expect(status.textContent).toBe('1 tap saved. 1 tap needs you');
    const changes = vi.fn();
    const observer = new MutationObserver(changes);
    observer.observe(status, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    pathname = '/dashboard/wealth';
    view.rerender(tree(false));
    await wait();
    await openBell();
    expect(changes).not.toHaveBeenCalled();
    observer.disconnect();
  });

  it('says nothing for taps already held', async () => {
    actions.run.mockResolvedValue(result({ held: [held('a')] }));
    render(tree(false));
    await wait();
    expect(screen.getByRole('status').textContent).toBe('');
  });
});

describe('focus after a held tap goes', () => {
  const start = async () => {
    actions.run.mockResolvedValueOnce(result({ held: [held('h1')] }));
    render(tree(true));
    await wait();
    await openBell();
  };
  const heading = () =>
    within(panel()).getByRole('heading', { name: 'Notifications' });

  it('starts on the heading, so a second Enter adds nothing', async () => {
    await start();
    expect(document.activeElement).toBe(heading());
  });

  it('goes to the panel heading after a confirmed Discard', async () => {
    actions.discard.mockResolvedValueOnce(undefined);
    await start();
    const discard = within(panel()).getByRole('button', { name: 'Discard' });
    act(() => discard.focus());
    await press(discard);
    await press(
      within(
        screen.getByRole('dialog', { name: 'Discard this tap?' })
      ).getByRole('button', { name: 'Discard' })
    );
    await wait();
    expect(screen.queryByText('Shop h1')).toBeNull();
    expect(document.activeElement).toBe(heading());
  });

  it('goes back to the button after Cancel', async () => {
    await start();
    const discard = within(panel()).getByRole('button', { name: 'Discard' });
    act(() => discard.focus());
    await press(discard);
    await click('Cancel');
    await wait();
    expect(document.activeElement).toBe(discard);
  });

  it('goes to the panel heading after Add', async () => {
    actions.add.mockResolvedValueOnce({ status: 'gone' });
    await start();
    const add = within(panel()).getByRole('button', { name: 'Add' });
    act(() => add.focus());
    await press(add);
    await wait();
    expect(screen.queryByText('Shop h1')).toBeNull();
    expect(document.activeElement).toBe(heading());
  });
});

describe('what the badge counted', () => {
  it('is listed even when the tap is older than a week', async () => {
    localStorage.setItem(UNSEEN_KEY, JSON.stringify(['old']));
    actions.run.mockResolvedValue(result());
    actions.expenses.mockResolvedValue([
      expense('old', '2026-11-01T10:00:00+08:00'),
      expense('older', '2026-11-01T09:00:00+08:00'),
    ]);
    render(tree(true));
    await wait();
    await openBell();
    await wait();
    expect(within(panel()).getByText('Shop old')).toBeTruthy();
    expect(within(panel()).queryByText('Shop older')).toBeNull();
    // Seen now, so only the list still knows about it.
    expect(localStorage.getItem(UNSEEN_KEY)).toBe('[]');
  });
});

describe('two tabs', () => {
  it('keeps ids another tab stored', () => {
    const first = createUnseenTapsStore('user-1');
    const second = createUnseenTapsStore('user-1');
    expect(first.getSnapshot()).toEqual([]);
    expect(second.getSnapshot()).toEqual([]);
    first.add(['a']);
    second.add(['b']);
    expect(JSON.parse(localStorage.getItem(UNSEEN_KEY)!)).toEqual(['a', 'b']);
  });

  it('forgets only what this tab counted', () => {
    const first = createUnseenTapsStore('user-1');
    first.add(['a']);
    const second = createUnseenTapsStore('user-1');
    expect(second.getSnapshot()).toEqual(['a']);
    first.add(['b']);
    second.markSeen(second.getSnapshot());
    expect(JSON.parse(localStorage.getItem(UNSEEN_KEY)!)).toEqual(['b']);
    // Not counted here yet, so it must not be cleared by the next look either.
    expect(second.getSnapshot()).toEqual([]);
    expect(createUnseenTapsStore('user-1').getSnapshot()).toEqual(['b']);
  });
});

describe('expense read off Home', () => {
  it('waits for the page payload, or the fallback', async () => {
    actions.run.mockResolvedValue(result());
    actions.expenses.mockResolvedValue([]);
    render(tree(false));
    await wait();
    await openBell();
    expect(actions.run).toHaveBeenCalled();
    expect(actions.expenses).not.toHaveBeenCalled();
    await wait(4000);
    expect(actions.expenses).toHaveBeenCalledTimes(1);
  });
});

describe('suggested rules line', () => {
  const varied = () =>
    ['GRAB*1', 'GRAB*2', 'GRAB*3'].map((item) => ({
      ...expense(item),
      item,
      type: 'transport',
    }));
  const link = () =>
    within(panel()).queryByRole('link', { name: 'Suggested rules: 1' });

  it('links to the Rules tab without adding to the badge', async () => {
    actions.expenses.mockResolvedValue(varied());
    render(tree(true));
    await wait();
    expect(actions.rulebook).not.toHaveBeenCalled();
    await openBell();
    await wait();
    expect(link()?.getAttribute('href')).toBe('/dashboard/spending?view=rules');
    expect(actions.rulebook).toHaveBeenCalledTimes(1);
    // The modal panel hides the rest of the page from the tree.
    expect(
      document
        .querySelector('[aria-haspopup="dialog"]')
        ?.getAttribute('aria-label')
    ).toBe('Notifications');
    await press(link()!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reads no rules and shows no line while amounts are hidden', async () => {
    amountsHidden = true;
    actions.expenses.mockResolvedValue(varied());
    render(tree(true));
    await wait();
    await openBell();
    await wait();
    expect(link()).toBeNull();
    expect(actions.rulebook).not.toHaveBeenCalled();
  });

  it('reads no rules before hydration', async () => {
    actions.expenses.mockResolvedValue(varied());
    render(tree(false));
    await wait();
    await openBell();
    expect(actions.rulebook).not.toHaveBeenCalled();
  });
});
