// @vitest-environment jsdom
import { buildSalaryChartData } from '@/features/salary/components/salary-chart-content';
import { SalaryFormDialog } from '@/features/salary/components/salary-form';
import { SalarySummaryCards } from '@/features/salary/components/salary-summary-cards';
import {
  SalaryTable,
  salaryChangedMonths,
} from '@/features/salary/components/salary-table';
import { useSalaryYtdStats } from '@/features/salary/hooks/use-salary-ytd-stats';
import { toSalaryData } from '@/features/salary/lib/income-aggregates';
import type { IncomeLine, SalaryData } from '@/features/salary/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getSalaryRecord: vi.fn(),
  upsertSalaryRecord: vi.fn(),
  deleteSalaryRecord: vi.fn(),
}));
vi.mock('@/features/salary/actions/salary-actions', () => actions);
const profileSource = {
  data: {
    birthYear: 1990,
    isNsman: false,
    residencyStatus: 'resident' as const,
  },
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};
vi.mock('@/features/salary/hooks/use-tax-reliefs', () => ({
  useTaxReliefs: () => ({
    data: [],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

function line(
  id: string,
  type: IncomeLine['type'],
  label: string,
  amount: number
): IncomeLine {
  return { id, type, label, amount };
}
function month(id: string, lines: IncomeLine[]): SalaryData {
  return toSalaryData(id, lines);
}

function mount(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  actions.getSalaryRecords.mockResolvedValue([]);
  actions.upsertSalaryRecord.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('salary form lines', () => {
  const history = [
    month('2026-01', [line('a', 'salary', 'Acme', 4000)]),
    month('2026-02', [
      line('b', 'salary', 'Acme', 4200),
      line('c', 'salary', 'Side Co', 800),
      line('d', 'bonus', 'Bonus', 1000),
    ]),
  ];

  it('prefills a new month from every salary line of the latest month', async () => {
    actions.getSalaryRecords.mockResolvedValue(history);
    mount(<SalaryFormDialog open onOpenChange={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByLabelText('Line 2 amount')).toHaveValue(800)
    );
    expect(screen.getByLabelText('Line 1 label')).toHaveValue('Acme');
    expect(screen.getByLabelText('Line 1 amount')).toHaveValue(4200);
    expect(screen.getByLabelText('Line 2 label')).toHaveValue('Side Co');
    expect(screen.queryByLabelText('Line 3 amount')).toBeNull();
  });

  it('adds and removes lines, and saves only lines that have an amount', async () => {
    actions.getSalaryRecords.mockResolvedValue(history);
    mount(<SalaryFormDialog open onOpenChange={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByLabelText('Line 2 amount')).toHaveValue(800)
    );
    fireEvent.change(screen.getByLabelText('Line 1 amount'), {
      target: { value: '4500' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
    expect(screen.queryByLabelText('Line 2 amount')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
    expect(screen.getByLabelText('Line 3 label')).toHaveValue('Bonus');
    fireEvent.change(screen.getByLabelText('Line 2 amount'), {
      target: { value: '2000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(actions.upsertSalaryRecord).toHaveBeenCalledOnce()
    );
    const saved = actions.upsertSalaryRecord.mock.calls[0][0] as {
      lines: IncomeLine[];
    };
    expect(
      saved.lines.map(({ type, label, amount }) => ({ type, label, amount }))
    ).toEqual([
      { type: 'salary', label: 'Acme', amount: 4500 },
      { type: 'bonus', label: 'Bonus', amount: 2000 },
    ]);
  });

  it('does not overwrite lines the user has already edited when records arrive', async () => {
    let resolve!: (rows: SalaryData[]) => void;
    actions.getSalaryRecords.mockReturnValue(
      new Promise<SalaryData[]>((r) => {
        resolve = r;
      })
    );
    mount(<SalaryFormDialog open onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Line 1 amount'), {
      target: { value: '123' },
    });
    resolve(history);
    await waitFor(() => expect(actions.getSalaryRecords).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.getByLabelText('Line 1 amount')).toHaveValue(123);
  });
});

describe('salary table', () => {
  it('marks months where a salary amount or employer changes', () => {
    const records = [
      month('2026-01', [line('1', 'salary', 'Acme', 4000)]),
      month('2026-02', [line('2', 'salary', ' acme ', 4000)]),
      month('2026-03', [line('3', 'salary', 'Acme', 4400)]),
      month('2026-04', [
        line('4', 'salary', 'Acme', 4400),
        line('5', 'bonus', 'Bonus', 900),
      ]),
      month('2026-05', [line('6', 'salary', 'Globex', 4400)]),
      month('2026-06', [line('7', 'one_time', 'Freelance', 300)]),
    ];
    expect([...salaryChangedMonths(records)]).toEqual([
      ['2026-03', '2026-02'],
      ['2026-05', '2026-04'],
    ]);
  });

  it('compares with the last month that had a salary line', () => {
    const pay = (id: string) => month(id, [line(id, 'salary', 'Acme', 4000)]);
    const bonusOnly = month('2026-02', [line('b', 'bonus', 'Bonus', 900)]);
    expect(
      salaryChangedMonths([pay('2026-01'), bonusOnly, pay('2026-03')]).size
    ).toBe(0);
    expect([
      ...salaryChangedMonths([
        pay('2026-01'),
        bonusOnly,
        month('2026-03', [line('c', 'salary', 'Acme', 4100)]),
      ]),
    ]).toEqual([['2026-03', '2026-01']]);
  });

  it('explains a changed salary when the row is opened by its badge', async () => {
    actions.getSalaryRecords.mockResolvedValue([
      month('2026-01', [line('1', 'salary', 'Acme', 4000)]),
      month('2026-02', [line('2', 'bonus', 'Bonus', 900)]),
      month('2026-03', [line('3', 'salary', 'Acme', 4100)]),
    ]);
    mount(<SalaryTable />);
    const badge = await screen.findByText('Salary changed');
    const sentence = 'Salary amount or employer differs from Jan 2026.';
    expect(screen.queryByText(sentence)).toBeNull();
    expect(badge).not.toHaveAttribute('title');
    expect(badge.closest('button')).toHaveAccessibleName(
      'Show income lines for Mar 2026, salary changed'
    );
    fireEvent.click(badge);
    const explanation = screen.getByText(sentence).closest('tr')!;
    // It is the first line under the month it explains.
    expect(badge.closest('tr')!.nextElementSibling).toBe(explanation);
    fireEvent.click(badge);
    expect(screen.queryByText(sentence)).toBeNull();
  });

  it('shows salary, extras and total columns and expands lines', async () => {
    actions.getSalaryRecords.mockResolvedValue([
      month('2026-01', [line('1', 'salary', 'Acme', 4000)]),
      month('2026-02', [
        line('2', 'salary', 'Acme', 4200),
        line('3', 'bonus', 'Bonus', 500),
        line('4', 'one_time', 'AWS', 300),
      ]),
    ]);
    mount(<SalaryTable />);
    const row = (await screen.findByText('Feb 2026')).closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    expect(
      screen.getAllByRole('columnheader').map((h) => h.textContent)
    ).toEqual(['Month', 'Salary', 'Extras', 'Total', 'Actions']);
    expect(cells.slice(1, 4).map((c) => c.textContent)).toEqual([
      '$4,200.00',
      '$800.00',
      '$5,000.00',
    ]);
    expect(within(row).getByText('Salary changed')).toBeInTheDocument();
    expect(
      within(screen.getByText('Jan 2026').closest('tr')!).getAllByText('—')
    ).toHaveLength(1);
    expect(screen.queryByText('AWS')).toBeNull();
    // Phones keep Month, Total and actions; the split is in the opened lines.
    const headers = screen.getAllByRole('columnheader');
    for (const column of [headers[1], headers[2], cells[1], cells[2]])
      expect(column).toHaveClass('hidden', 'sm:table-cell');
    for (const column of [headers[0], headers[3], cells[0], cells[3], cells[4]])
      expect(column).not.toHaveClass('hidden');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Show income lines for Feb 2026, salary changed',
      })
    );
    for (const cell of cells.slice(1, 4))
      expect(cell).toHaveClass('text-right', 'tabular-nums');
    for (const name of ['Salary', 'Extras', 'Total'])
      expect(screen.getByRole('columnheader', { name })).toHaveClass(
        'text-right'
      );
    // A line's words sit on the left and its amount stays under Total.
    const lineRow = screen.getAllByText('AWS')[0].closest('tr')!;
    const lineCells = within(lineRow).getAllByRole('cell');
    // The name sits under the type on phones and in its own cell otherwise.
    expect(within(lineCells[0]).getByText('AWS')).toHaveClass('sm:hidden');
    expect(lineCells[1]).toHaveTextContent('AWS');
    expect(lineCells[1]).toHaveClass('hidden', 'sm:table-cell');
    expect(lineCells[1]).toHaveAttribute('colspan', '2');
    const note = screen.getByText(/Salary amount or employer differs/);
    expect(note).toHaveAttribute('colspan', '3');
    expect(note.nextElementSibling).toHaveClass('hidden', 'sm:table-cell');
    expect(note.nextElementSibling).toHaveAttribute('colspan', '2');
    expect(lineCells[1].className).not.toContain('text-');
    expect(lineCells[2]).toHaveClass('text-right', 'tabular-nums');
    expect(lineCells[2].textContent).toBe('$300.00');
    expect(screen.getByText('One-time')).toBeInTheDocument();
  });
});

describe('salary chart data', () => {
  it('splits each month into recurring, bonus and one-time', () => {
    const data = buildSalaryChartData([
      month('2026-01', [
        line('1', 'salary', 'Acme', 1000),
        line('2', 'bonus', 'Bonus', 200),
      ]),
      month('2026-02', [
        line('3', 'salary', 'Acme', 1000),
        line('4', 'one_time', 'AWS', 50),
      ]),
    ]);
    expect(data).toEqual([
      {
        month: 'Jan 2026',
        recurring: 1000,
        bonus: 200,
        oneTime: 0,
      },
      {
        month: 'Feb 2026',
        recurring: 1000,
        bonus: 0,
        oneTime: 50,
      },
    ]);
  });
});

describe('salary summary cards', () => {
  afterEach(() => vi.useRealTimers());

  function cards(records: SalaryData[], today = '2026-12-15') {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${today}T12:00:00Z`));
    const view = render(<SalarySummaryCards records={records} />);
    return ['Monthly salary', 'Take-home after CPF', 'This year so far'].map(
      (label) => {
        const card = within(view.container).getByText(label).parentElement!;
        const [, value, hint] = [...card.children].map((c) => c.textContent);
        return [value, hint];
      }
    );
  }
  const pay = (id: string, amount = 5000) =>
    month(id, [line(`${id}-s`, 'salary', 'Acme', amount)]);

  it('shows exactly three cards', () => {
    const view = render(<SalarySummaryCards records={[pay('2026-01')]} />);
    expect(view.container.firstElementChild!.children).toHaveLength(3);
  });

  it('stays on the last salary month when the newest month is only a bonus', () => {
    expect(
      cards([
        pay('2025-12', 9000),
        pay('2026-01'),
        month('2026-02', [line('b', 'bonus', 'Bonus', 9000)]),
      ])
    ).toEqual([
      ['$5,000', 'Jan 2026'],
      ['$4,000', 'Jan 2026 · before income tax'],
      ['$14,000', '2 months recorded in 2026'],
    ]);
  });

  it.each([
    ['bonus', '$4,800', '$6,000'],
    // One-time pay carries no CPF.
    ['one_time', '$5,000', '$6,000'],
  ] as const)(
    'takes CPF off a month with %s pay and says it is included',
    (type, takeHome, total) => {
      expect(
        cards([
          month('2026-03', [
            line('s', 'salary', 'Acme', 5000),
            line('x', type, 'Extra', 1000),
          ]),
        ])
      ).toEqual([
        ['$5,000', 'Mar 2026'],
        [takeHome, 'Mar 2026 · before income tax · includes extras'],
        [total, '1 month recorded in 2026'],
      ]);
    }
  );

  it('still has a figure past the newest CPF ceiling year', () => {
    expect(cards([pay('2027-01')], '2027-01-20')[1]).toEqual([
      '$4,000',
      'Jan 2027 · before income tax',
    ]);
  });

  it('says when CPF cannot be estimated', () => {
    expect(cards([pay('2019-01')])[1]).toEqual([
      '—',
      "Can't estimate CPF for Jan 2019",
    ]);
  });

  it('shows the empty hints without records', () => {
    expect(cards([])).toEqual([
      ['—', 'No records'],
      ['—', 'No records'],
      ['—', 'No records for 2026'],
    ]);
  });

  it('withholds an overflowing figure instead of formatting infinity', () => {
    const huge = cards([
      pay('2026-01', Number.MAX_VALUE),
      pay('2026-02', Number.MAX_VALUE),
    ]);
    expect(huge[2][0]).toBe('—');
    expect(document.body.textContent).not.toMatch(/∞|Infinity|NaN/);
  });
});

describe('useSalaryYtdStats', () => {
  const year = new Date().getFullYear();
  const id = (m: number) => `${year}-${String(m).padStart(2, '0')}`;

  function stats(records: SalaryData[]) {
    return renderHook(() => useSalaryYtdStats(records, profileSource), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={new QueryClient()}>
          {children}
        </QueryClientProvider>
      ),
    }).result.current;
  }

  it('keeps recurring, bonus and one-time separate', () => {
    const result = stats([
      month(id(1), [
        line('1', 'salary', 'Acme', 5000),
        line('2', 'bonus', 'Bonus', 1000),
      ]),
      month(id(2), [
        line('3', 'salary', 'Acme', 5000),
        line('4', 'one_time', 'AWS', 700),
      ]),
    ]);
    expect(result.ytdSalary).toBe(10000);
    expect(result.ytdBonus).toBe(1000);
    expect(result.ytdOneTime).toBe(700);
  });

  it('does not count a one-time-only month as a recorded salary month', () => {
    const result = stats([
      month(id(1), [line('1', 'salary', 'Acme', 5000)]),
      month(id(2), [line('2', 'one_time', 'AWS', 700)]),
    ]);
    expect(result.monthsRecorded).toBe(1);
    expect(result.estAnnualSalary).toBe(60000);
  });

  it('bases the annual estimate on recurring pay only', () => {
    const withOneTime = stats([
      month(id(1), [
        line('1', 'salary', 'Acme', 5000),
        line('2', 'one_time', 'AWS', 9000),
      ]),
    ]);
    expect(withOneTime.estAnnualSalary).toBe(60000);
    expect(withOneTime.estAnnualBonus).toBe(0);
  });

  it('applies the ordinary wage ceiling per employer', () => {
    const single = stats([month(id(1), [line('1', 'salary', 'Acme', 12000)])]);
    const split = stats([
      month(id(1), [
        line('1', 'salary', 'Acme', 6000),
        line('2', 'salary', 'Globex', 6000),
      ]),
    ]);
    expect(single.trueSummary?.totalCpf).toBeGreaterThan(0);
    expect(split.trueSummary?.totalCpf).toBeGreaterThan(
      single.trueSummary?.totalCpf ?? 0
    );
  });

  it('taxes one-time income without adding CPF for it', () => {
    const base = stats([month(id(1), [line('1', 'salary', 'Acme', 5000)])]);
    const withOneTime = stats([
      month(id(1), [
        line('1', 'salary', 'Acme', 5000),
        line('2', 'one_time', 'AWS', 1000),
      ]),
    ]);
    expect(withOneTime.trueSummary?.totalCpf).toBe(base.trueSummary?.totalCpf);
    expect(withOneTime.trueSummary?.grossAnnual).toBe(
      (base.trueSummary?.grossAnnual ?? 0) + 1000
    );
  });
});
