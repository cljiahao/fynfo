// @vitest-environment jsdom
import { CategoryBreakdown } from '@/features/assets/components/category-breakdown-content';
import { SnapshotForm } from '@/features/assets/components/snapshot-form';
import { SnapshotTable } from '@/features/assets/components/snapshot-table';
import { useChartData } from '@/features/assets/hooks/use-chart-data';
import type { SnapshotData, SnapshotRecord } from '@/features/assets/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const external = vi.hoisted(() => ({
  getSnapshots: vi.fn(),
  getSnapshot: vi.fn(),
  upsertSnapshot: vi.fn(),
  deleteSnapshot: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/features/assets/actions/snapshot-actions', () => external);
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: external.push }),
}));
function mount(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}
const snapshot: SnapshotRecord = {
  snapshotId: 'fixture-parent',
  revision: '1',
  id: '2026-01',
  entries: [
    { category: 'savings', account: 'Bank', amount: 100 },
    { category: 'stocks', account: 'SG', amount: 200 },
    { category: 'etf', account: 'US', amount: 300 },
    { category: 'pension', account: 'OA', amount: 400 },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  external.getSnapshots.mockResolvedValue([]);
  external.upsertSnapshot.mockResolvedValue({ ok: true });
  external.deleteSnapshot.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('preserves a new draft when background snapshot history changes', async () => {
  external.getSnapshots.mockResolvedValue([snapshot]);
  const { client } = mount(<SnapshotForm />);
  await screen.findByRole('button', { name: 'Save monthly balance' });
  const month = screen.getByLabelText('Select Month') as HTMLInputElement;
  const account = screen.getAllByPlaceholderText(
    'Account name'
  )[0] as HTMLInputElement;
  const amount = screen.getAllByRole('spinbutton')[0] as HTMLInputElement;
  fireEvent.change(month, { target: { value: '2026-03' } });
  fireEvent.change(account, { target: { value: 'Draft account' } });
  fireEvent.change(amount, { target: { value: '123' } });
  await act(async () => {
    client.setQueryData(
      ['snapshots'],
      [
        {
          ...snapshot,
          id: '2026-02',
          entries: [
            { category: 'savings', account: 'Refreshed account', amount: 999 },
          ],
        },
      ]
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(
    (screen.getByLabelText('Select Month') as HTMLInputElement).value
  ).toBe('2026-03');
  expect(
    (screen.getAllByPlaceholderText('Account name')[0] as HTMLInputElement)
      .value
  ).toBe('Draft account');
  expect((screen.getAllByRole('spinbutton')[0] as HTMLInputElement).value).toBe(
    '123'
  );
});

it('preserves an edited draft when the individual snapshot refreshes', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  const { client } = mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  fireEvent.change(screen.getAllByRole('spinbutton')[0], {
    target: { value: '123' },
  });
  await act(async () => {
    client.setQueryData(['snapshots', '2026-01'], {
      ...snapshot,
      entries: [
        { category: 'savings', account: 'Refreshed account', amount: 999 },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect((screen.getAllByRole('spinbutton')[0] as HTMLInputElement).value).toBe(
    '123'
  );
  expect(
    (screen.getAllByPlaceholderText('Account name')[0] as HTMLInputElement)
      .value
  ).toBe('Bank');
});

it('initializes each explicitly selected editor context even after a dirty draft', async () => {
  external.getSnapshots.mockResolvedValue([snapshot]);
  external.getSnapshot.mockImplementation(async (id: string) => ({
    id,
    snapshotId: 'fixture-' + id,
    revision: '1',
    entries: [
      {
        category: 'savings',
        account: id,
        amount: id === '2026-01' ? 100 : 200,
      },
    ],
  }));
  const view = mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  fireEvent.change(screen.getAllByRole('spinbutton')[0], {
    target: { value: '123' },
  });
  const open = (editId?: string) =>
    view.rerender(
      <QueryClientProvider client={view.client}>
        <SnapshotForm editId={editId} />
      </QueryClientProvider>
    );
  open('2026-02');
  await waitFor(() =>
    expect(screen.getAllByRole('spinbutton')[0]).toHaveProperty('value', '200')
  );
  expect(screen.getAllByPlaceholderText('Account name')[0]).toHaveProperty(
    'value',
    '2026-02'
  );
  open();
  await waitFor(() =>
    expect(screen.getAllByRole('spinbutton')[0]).toHaveProperty('value', '')
  );
  expect(screen.getAllByPlaceholderText('Account name')[0]).toHaveProperty(
    'value',
    'Bank'
  );
  open('2026-01');
  await waitFor(() =>
    expect(screen.getAllByRole('spinbutton')[0]).toHaveProperty('value', '100')
  );
});

it('refreshes an untouched editor when fresh data replaces cached values', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  const { client } = mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  await act(async () => {
    client.setQueryData(['snapshots', '2026-01'], {
      ...snapshot,
      entries: [{ category: 'savings', account: 'Fresh account', amount: 999 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.getAllByRole('spinbutton')[0]).toHaveProperty('value', '999');
  expect(screen.getAllByPlaceholderText('Account name')[0]).toHaveProperty(
    'value',
    'Fresh account'
  );
});

it('aggregates categories and limits chart history without modifying the input', () => {
  const records = [{ ...snapshot, id: '2025-12' }, snapshot];
  const { result, rerender } = renderHook(
    ({
      items,
      months,
    }: {
      items: SnapshotData[] | undefined;
      months: number;
    }) => useChartData(items, months),
    {
      initialProps: { items: records as SnapshotData[] | undefined, months: 1 },
    }
  );
  expect(result.current).toEqual([
    {
      month: 'Jan 2026',
      id: '2026-01',
      savings: 100,
      bonds: 0,
      stocks: 200,
      etf: 300,
      non_equity: 0,
      crypto: 0,
      pension: 400,
      total: 1000,
      total_investment: 500,
      excl_pension: 600,
    },
  ]);
  expect(records).toHaveLength(2);
  rerender({ items: undefined, months: 12 });
  expect(result.current).toEqual([]);
});

it('shows category sums and percentages and handles no snapshot and zero total', () => {
  const { rerender } = mount(<CategoryBreakdown snapshot={snapshot} />);
  expect(screen.getByText('$200')).toBeTruthy();
  expect(screen.getByText('20%')).toBeTruthy();
  // A mapped CPF account shows in the breakdown; an unmapped legacy name does not.
  expect(screen.getByText('CPF Breakdown')).toBeTruthy();
  rerender(
    <CategoryBreakdown
      snapshot={{
        id: '2026-01',
        entries: [{ category: 'pension', account: 'Other', amount: 400 }],
      }}
    />
  );
  expect(screen.queryByText('CPF Breakdown')).toBeNull();
  rerender(<CategoryBreakdown snapshot={{ id: '2026-02', entries: [] }} />);
  expect(screen.getAllByText('0%')).toHaveLength(7);
  rerender(<CategoryBreakdown snapshot={undefined} />);
  expect(screen.getByText('No data for current month')).toBeTruthy();
});

it('renders desktop categories and mobile combined investments, and sends edit/delete the original month', async () => {
  external.deleteSnapshot.mockResolvedValue({ ok: true });
  mount(<SnapshotTable snapshots={[snapshot]} />);
  const tables = screen.getAllByRole('table');
  expect(within(tables[0]).getByText('$1,000')).toBeTruthy();
  expect(within(tables[1]).getByText('$500')).toBeTruthy();
  for (const table of tables) {
    const [month, ...figures] = within(table).getAllByRole('cell');
    expect(month.textContent).toBe('Jan 2026');
    expect(month).toHaveClass('whitespace-nowrap');
    for (const cell of figures.slice(0, -1))
      expect(cell).toHaveClass('text-right', 'tabular-nums');
    const headers = within(table).getAllByRole('columnheader');
    for (const header of headers.slice(1, -1))
      expect(header).toHaveClass('text-right');
  }
  fireEvent.click(
    within(tables[0]).getByRole('button', { name: 'Edit monthly balance' })
  );
  expect(external.push).toHaveBeenCalledWith(
    '/dashboard/wealth?view=history&add=snapshot&edit=2026-01'
  );
  fireEvent.click(
    within(tables[1]).getByRole('button', { name: 'Delete monthly balance' })
  );
  expect(screen.getByRole('dialog').textContent).toContain(
    'the monthly balance for Jan 2026?'
  );
  const toasted = vi.spyOn(toast, 'success');
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: /^Delete$/ })
  );
  await waitFor(() => expect(toasted).toHaveBeenCalledWith('Deleted Jan 2026'));
  await waitFor(() =>
    expect(external.deleteSnapshot).toHaveBeenCalledWith('2026-01', {
      snapshotId: snapshot.snapshotId,
      revision: snapshot.revision,
    })
  );
});

it('shows latest snapshots first and paginates without altering caller order', () => {
  const records = Array.from({ length: 11 }, (_, i) => ({
    ...snapshot,
    id: `2026-${String(i + 1).padStart(2, '0')}`,
  }));
  mount(<SnapshotTable snapshots={records} />);
  expect(screen.getAllByText('Nov 2026')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(screen.getAllByText('Jan 2026')).toHaveLength(2);
  expect(screen.queryByText('Nov 2026')).toBeNull();
  expect(records[0].id).toBe('2026-01');
});

it('offers an empty state when no snapshot exists', () => {
  mount(<SnapshotTable snapshots={[]} />);
  expect(screen.getByText('No monthly balances recorded yet')).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
});

it('prefills account names without copying balances and saves trimmed positive entries', async () => {
  external.getSnapshots.mockResolvedValue([snapshot]);
  mount(<SnapshotForm />);
  await screen.findByRole('button', { name: 'Save monthly balance' });
  expect(
    (screen.getAllByPlaceholderText('Account name')[0] as HTMLInputElement)
      .value
  ).toBe('Bank');
  expect((screen.getAllByRole('spinbutton')[0] as HTMLInputElement).value).toBe(
    ''
  );
  fireEvent.change(screen.getByLabelText('Select Month'), {
    target: { value: '2026-02' },
  });
  // Remove inherited investment/pension accounts to leave one deliberate entry.
  const accounts = screen.getAllByPlaceholderText('Account name');
  for (const account of accounts)
    fireEvent.change(account, { target: { value: '' } });
  fireEvent.change(accounts[0], { target: { value: '  Primary bank  ' } });
  fireEvent.change(screen.getAllByRole('spinbutton')[0], {
    target: { value: '1250.50' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save monthly balance' }));
  await waitFor(() =>
    expect(external.upsertSnapshot).toHaveBeenCalledWith(
      {
        id: '2026-02',
        entries: [
          { category: 'savings', account: 'Primary bank', amount: 1250.5 },
        ],
      },
      undefined,
      undefined
    )
  );
  expect(external.push).toHaveBeenCalledWith('/dashboard/wealth?view=history');
});

it('blocks duplicate month writes, supports adding/removing rows, and cancels without saving', async () => {
  external.getSnapshots.mockResolvedValue([snapshot]);
  mount(<SnapshotForm />);
  await screen.findByRole('button', { name: 'Save monthly balance' });
  await waitFor(() =>
    expect(screen.getAllByPlaceholderText('Account name')[0]).toHaveProperty(
      'value',
      'Bank'
    )
  );
  fireEvent.change(screen.getByLabelText('Select Month'), {
    target: { value: '2026-01' },
  });
  await waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: 'Save monthly balance',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)
  );
  expect(
    screen.getByText('A monthly balance for this month already exists.')
  ).toBeTruthy();
  const count = screen.getAllByPlaceholderText('Account name').length;
  fireEvent.click(screen.getAllByRole('button', { name: 'Add Row' })[0]);
  expect(screen.getAllByPlaceholderText('Account name')).toHaveLength(
    count + 1
  );
  const added =
    screen.getAllByPlaceholderText('Account name')[1].parentElement!;
  fireEvent.click(within(added).getByRole('button'));
  expect(screen.getAllByPlaceholderText('Account name')).toHaveLength(count);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(external.push).toHaveBeenCalledWith('/dashboard/wealth?view=history');
  expect(external.upsertSnapshot).not.toHaveBeenCalled();
});

it('returns to assets after successfully updating an existing snapshot', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  external.getSnapshots.mockResolvedValue([snapshot]);
  mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  fireEvent.change(screen.getAllByRole('spinbutton')[0], {
    target: { value: '150' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Update monthly balance' })
  );
  await waitFor(() =>
    expect(external.push).toHaveBeenCalledWith('/dashboard/wealth?view=history')
  );
  expect(external.upsertSnapshot).toHaveBeenCalledWith(
    expect.objectContaining({ id: '2026-01' }),
    '2026-01',
    expect.objectContaining({
      snapshotId: snapshot.snapshotId,
      revision: snapshot.revision,
    })
  );
});

it('retains original snapshot identity when month is edited and does not navigate on failed write', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  external.getSnapshots.mockResolvedValue([snapshot]);
  external.upsertSnapshot.mockRejectedValue(new Error('offline'));
  mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  fireEvent.change(screen.getByLabelText('Select Month'), {
    target: { value: '2026-03' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Update monthly balance' })
  );
  await waitFor(() =>
    expect(external.upsertSnapshot).toHaveBeenCalledWith(
      { id: '2026-03', entries: snapshot.entries },
      '2026-01',
      expect.objectContaining({
        snapshotId: snapshot.snapshotId,
        revision: snapshot.revision,
      })
    )
  );
  expect(external.push).not.toHaveBeenCalled();
});

it('preserves every category while showing only one and saves all edited balances together', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  external.getSnapshots.mockResolvedValue([snapshot]);
  mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  expect(screen.getAllByRole('spinbutton')).toHaveLength(1);
  fireEvent.change(screen.getByRole('spinbutton'), {
    target: { value: '150' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Stocks' }));
  fireEvent.change(screen.getByRole('spinbutton'), {
    target: { value: '250' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Savings' }));
  expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe(
    '150'
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Update monthly balance' })
  );
  await waitFor(() =>
    expect(external.upsertSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: expect.arrayContaining([
          { category: 'savings', account: 'Bank', amount: 150 },
          { category: 'stocks', account: 'SG', amount: 250 },
          { category: 'etf', account: 'US', amount: 300 },
        ]),
      }),
      '2026-01',
      expect.objectContaining({ revision: '1' })
    )
  );
});

it('reveals a hidden category containing a validation error instead of silently blocking save', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  mount(<SnapshotForm editId="2026-01" />);
  const save = await screen.findByRole('button', {
    name: 'Update monthly balance',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Stocks' }));
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '-1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Savings' }));
  fireEvent.click(save);
  await waitFor(() =>
    expect(
      screen
        .getByRole('button', { name: 'Stocks · Check fields' })
        .getAttribute('aria-pressed')
    ).toBe('true')
  );
  expect(
    within(
      screen.getByRole('region', { name: 'Stocks · Check fields' })
    ).getByText('Amount must be positive')
  ).toBeTruthy();
  expect(external.upsertSnapshot).not.toHaveBeenCalled();
});

it('retains two-decimal native amount validation across category navigation', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  mount(<SnapshotForm editId="2026-01" />);
  const save = await screen.findByRole('button', {
    name: 'Update monthly balance',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Stocks' }));
  fireEvent.change(screen.getByRole('spinbutton'), {
    target: { value: '12.345' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Savings' }));
  fireEvent.click(save);
  await screen.findByText('Use no more than two decimal places');
  expect(
    screen
      .getByRole('button', { name: 'Stocks · Check fields' })
      .getAttribute('aria-pressed')
  ).toBe('true');
  expect(document.activeElement).toBe(screen.getByRole('spinbutton'));
  expect(external.upsertSnapshot).not.toHaveBeenCalled();
});

it('does not save a native badInput amount as an empty zero value', async () => {
  external.getSnapshot.mockResolvedValue(snapshot);
  mount(<SnapshotForm editId="2026-01" />);
  const save = await screen.findByRole('button', {
    name: 'Update monthly balance',
  });
  const input = screen.getByRole('spinbutton');
  fireEvent.change(input, { target: { value: '' } });
  // jsdom sanitizes invalid number text without exposing browser badInput.
  Object.defineProperty(input, 'validity', {
    configurable: true,
    value: { valid: false, badInput: true },
  });
  fireEvent.click(save);
  expect(await screen.findByText('Enter a valid amount')).toBeTruthy();
  expect(external.upsertSnapshot).not.toHaveBeenCalled();
});

it('saves a legacy free-text CPF account under its fixed name (spec 215)', async () => {
  const legacy: SnapshotRecord = {
    ...snapshot,
    entries: [
      { category: 'savings', account: 'Bank', amount: 100 },
      { category: 'pension', account: 'CPF OA', amount: 400 },
    ],
  };
  external.getSnapshot.mockResolvedValue(legacy);
  external.getSnapshots.mockResolvedValue([legacy]);
  mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  fireEvent.click(
    screen.getByRole('button', { name: 'Update monthly balance' })
  );
  await waitFor(() => expect(external.upsertSnapshot).toHaveBeenCalled());
  expect(external.upsertSnapshot.mock.calls[0]?.[0].entries).toContainEqual({
    category: 'pension',
    account: 'OA',
    amount: 400,
  });
});

it('blocks saving a CPF balance whose account cannot be mapped (spec 215)', async () => {
  const legacy: SnapshotRecord = {
    ...snapshot,
    entries: [{ category: 'pension', account: 'Other', amount: 400 }],
  };
  external.getSnapshot.mockResolvedValue(legacy);
  external.getSnapshots.mockResolvedValue([legacy]);
  mount(<SnapshotForm editId="2026-01" />);
  await screen.findByRole('button', { name: 'Update monthly balance' });
  fireEvent.click(
    screen.getByRole('button', { name: 'Update monthly balance' })
  );
  expect(await screen.findByText('Choose OA, SA, MA, RA or SRS')).toBeTruthy();
  expect(external.upsertSnapshot).not.toHaveBeenCalled();
});
