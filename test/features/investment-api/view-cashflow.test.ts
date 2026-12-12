import {
  calcRecentAvgExpense,
  computeExpenseDriftPct,
  EXPENSE_TREND_WINDOW_MONTHS,
} from '@/features/assets';
import {
  buildPersonGroups,
  EXPENSE_TYPES,
  type ExpenseData,
} from '@/features/expenses';
import type { HouseholdPlanInput } from '@/features/household';
import {
  buildCashflowView,
  buildCommitments,
  CASHFLOW_CATEGORIES,
  CASHFLOW_MAX_PLAINTEXT_BYTES,
  cashflowViewSchema,
  cashflowWindow,
  monthlyEmployeeCpf,
  type CashflowView,
} from '@/features/investment-api/lib/view-cashflow';
import type {
  RecurringBook,
  RecurringTemplate,
} from '@/features/recurring-expenses';
import { estimateRecordedCpf, type SalaryData } from '@/features/salary';
import { generateJournalKeyPair, open, seal } from '@/lib/sealed-box';
import { describe, expect, it } from 'vitest';

// Noon in Singapore on 12 Dec 2026; the window is Dec 2025 to Nov 2026.
const NOW = new Date('2026-12-12T04:00:00Z');
const WINDOW = cashflowWindow('2026-12');

let nextId = 0;
function expense(over: Partial<ExpenseData> = {}): ExpenseData {
  nextId += 1;
  return {
    id: `e${nextId}`,
    date: '2026-11-05',
    type: 'food_drink',
    item: 'Lunch',
    info: '',
    amount: 100,
    splitType: 'self',
    splits: [],
    ...over,
  };
}

function salaryMonth(
  id: string,
  salary: number,
  bonus = 0,
  oneTime = 0
): SalaryData {
  const lines = [
    { id: `${id}-s`, type: 'salary' as const, label: 'Acme', amount: salary },
    ...(bonus > 0
      ? [
          {
            id: `${id}-b`,
            type: 'bonus' as const,
            label: 'Acme',
            amount: bonus,
          },
        ]
      : []),
    ...(oneTime > 0
      ? [
          {
            id: `${id}-o`,
            type: 'one_time' as const,
            label: 'Gift',
            amount: oneTime,
          },
        ]
      : []),
  ];
  return {
    id,
    lines,
    salary,
    bonus,
    recurring: salary,
    oneTime,
    total: salary + bonus + oneTime,
  };
}

function month(view: CashflowView | null, key: string) {
  return view?.months?.find((m) => m.month === key);
}

function template(
  over: Partial<RecurringTemplate['definition']> = {},
  extra: Partial<Omit<RecurringTemplate, 'definition'>> = {}
): RecurringTemplate {
  return {
    definition: {
      id: crypto.randomUUID(),
      name: 'Rent',
      enabled: true,
      preferredDay: 1,
      startMonth: '2025-01',
      endMonth: null,
      cents: 200_000,
      category: 'bills',
      item: 'Rent',
      info: '',
      ...over,
    },
    archived: false,
    occurrences: [],
    ...extra,
  };
}

function book(templates: RecurringTemplate[]): RecurringBook {
  return {
    id: crypto.randomUUID(),
    revision: '1',
    payload: {
      schemaVersion: 1,
      requestId: crypto.randomUUID(),
      templates,
    },
  };
}

describe('buildCashflowView window (spec 216)', () => {
  it('covers the 12 full Singapore months before today, oldest first', () => {
    const view = buildCashflowView({ now: NOW, expenses: [expense()] });
    expect(view?.as_of).toBe('2026-12-12');
    expect(view?.months?.map((m) => m.month)).toEqual(WINDOW);
    expect(WINDOW[0]).toBe('2025-12');
    expect(WINDOW.at(-1)).toBe('2026-11');
  });

  it('uses the Singapore date: 20:00 UTC on 30 Nov is already December', () => {
    const view = buildCashflowView({
      now: new Date('2026-11-30T20:00:00Z'),
      expenses: [expense()],
    });
    expect(view?.as_of).toBe('2026-12-01');
    expect(view?.months?.at(-1)?.month).toBe('2026-11');
  });

  it('never includes the current partial month', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [
        expense({ date: '2026-11-01' }),
        expense({ date: '2026-12-03' }),
      ],
    });
    expect(view?.months?.some((m) => m.month === '2026-12')).toBe(false);
    expect(month(view, '2026-11')?.spending?.total).toBe(100);
  });

  it('is null when nothing is known, so an empty view is never published', () => {
    expect(buildCashflowView({ now: NOW })).toBeNull();
  });
});

describe('buildCashflowView spending (spec 216)', () => {
  it('lists all 14 categories, so a 0 is a real zero', () => {
    const view = buildCashflowView({ now: NOW, expenses: [expense()] });
    const byCategory = month(view, '2026-11')?.spending?.by_category;
    expect(Object.keys(byCategory ?? {})).toEqual(EXPENSE_TYPES);
    expect([...CASHFLOW_CATEGORIES]).toEqual(EXPENSE_TYPES);
    expect(byCategory?.groceries).toBe(0);
    expect(byCategory?.food_drink).toBe(100);
  });

  it('counts nothing for transfers and card repayments', () => {
    const base = [expense()];
    const withTransfers = [
      ...base,
      expense({ kind: 'transfer', amount: 5000, type: 'other' }),
      expense({ kind: 'card_repayment', amount: 3000, type: 'bills' }),
    ];
    const a = buildCashflowView({ now: NOW, expenses: base });
    const b = buildCashflowView({ now: NOW, expenses: withTransfers });
    expect(b?.months).toEqual(a?.months);
    expect(b?.trend).toEqual(a?.trend);
  });

  it('a transfer alone does not start the spending history', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [
        expense({ kind: 'transfer', date: '2026-01-10' }),
        expense({ date: '2026-06-10' }),
      ],
    });
    expect(month(view, '2026-01')?.spending).toBeUndefined();
    expect(month(view, '2026-06')?.spending?.total).toBe(100);
  });

  it('a refund lowers its own category and can push it negative', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [
        expense({ amount: 100 }),
        expense({ kind: 'refund', amount: 30 }),
        expense({ kind: 'refund', amount: 50, type: 'travel' }),
      ],
    });
    const spending = month(view, '2026-11')?.spending;
    expect(spending?.by_category.food_drink).toBe(70);
    expect(spending?.by_category.travel).toBe(-50);
    expect(spending?.total).toBe(20);
  });

  it('a split counts only the owner share', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [
        expense({
          amount: 90,
          splitType: 'shared',
          splits: [
            { person: 'Bob', amount: 30, settled: false },
            { person: 'Cat', amount: 30, settled: true },
          ],
        }),
      ],
    });
    expect(month(view, '2026-11')?.spending?.total).toBe(30);
  });

  it('keeps insurance out of total but in by_category and beside it', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [expense(), expense({ type: 'insurance', amount: 250 })],
    });
    const spending = month(view, '2026-11')?.spending;
    expect(spending?.total).toBe(100);
    expect(spending?.insurance).toBe(250);
    expect(spending?.by_category.insurance).toBe(250);
  });

  it('is absent before the first spending record and 0 for quiet months after it', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [
        expense({ date: '2026-03-02' }),
        expense({ date: '2026-06-02' }),
      ],
    });
    expect(month(view, '2026-02')?.spending).toBeUndefined();
    expect(month(view, '2026-03')?.spending?.total).toBe(100);
    expect(month(view, '2026-04')?.spending?.total).toBe(0);
  });

  it('counts a first record from before the window, so every window month is known', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [expense({ date: '2024-01-02' })],
    });
    expect(view?.months?.every((m) => m.spending?.total === 0)).toBe(true);
  });

  it('leaves every ledger key out for an invalid history, as the expenses chart does', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [expense(), expense({ amount: -5 })],
      salary: [salaryMonth('2026-11', 5000)],
    });
    expect(month(view, '2026-11')?.spending).toBeUndefined();
    expect(month(view, '2026-11')?.income).toBeDefined();
    expect(view?.trend).toBeUndefined();
    expect(view?.anomalies).toBeUndefined();
    expect(view?.owed_to_me).toBeUndefined();
  });
});

describe('buildCashflowView income and CPF (spec 216)', () => {
  it('has no income for a month without a salary record', () => {
    const view = buildCashflowView({
      now: NOW,
      salary: [salaryMonth('2026-10', 5000)],
    });
    expect(month(view, '2026-10')?.income).toEqual({
      gross: 5000,
      one_time: 0,
      cpf_employee: 1000,
      net: 4000,
    });
    expect(month(view, '2026-11')?.income).toBeUndefined();
  });

  it('reports one-time lines in gross without CPF', () => {
    const view = buildCashflowView({
      now: NOW,
      salary: [salaryMonth('2026-10', 5000, 0, 700)],
    });
    expect(month(view, '2026-10')?.income).toEqual({
      gross: 5700,
      one_time: 700,
      cpf_employee: 1000,
      net: 4700,
    });
  });

  it('per-month CPF sums to the year estimate, including a bonus at the AW ceiling', () => {
    const records = [
      salaryMonth('2025-12', 9000),
      ...Array.from({ length: 11 }, (_, i) =>
        salaryMonth(
          `2026-${String(i + 1).padStart(2, '0')}`,
          10_000,
          i === 10 ? 30_000 : 0
        )
      ),
    ];
    const view = buildCashflowView({ now: NOW, salary: records });
    const months2026 = view?.months?.filter((m) => m.month.startsWith('2026'));
    const sum = months2026?.reduce(
      (total, m) => total + (m.income?.cpf_employee ?? Number.NaN),
      0
    );
    const year = estimateRecordedCpf(
      records.filter((r) => r.id.startsWith('2026')),
      2026
    );
    expect(sum).toBe(year);
    // OW is capped at 8,000 a month; the AW left is 102,000 - 11 x 8,000 = 14,000.
    expect(month(view, '2026-11')?.income?.cpf_employee).toBe(1600 + 2800);
    expect(month(view, '2025-12')?.income?.cpf_employee).toBe(
      (estimateRecordedCpf([records[0]], 2025) ?? 0) -
        (estimateRecordedCpf([], 2025) ?? 0)
    );
  });

  it('leaves income out when a later month lowers an earlier bonus allowance', () => {
    const records = [
      salaryMonth('2026-01', 8000, 100_000),
      salaryMonth('2026-02', 7999.99),
    ];
    expect(monthlyEmployeeCpf(records, '2026-02')).toBeNull();
    const view = buildCashflowView({ now: NOW, salary: records });
    expect(month(view, '2026-01')?.income?.cpf_employee).toBe(20_400);
    expect(month(view, '2026-02')?.income).toBeUndefined();
  });

  it('leaves income out when CPF cannot be estimated for the year', () => {
    const view = buildCashflowView({
      now: new Date('2028-06-15T04:00:00Z'),
      salary: [salaryMonth('2028-01', 5000)],
    });
    expect(view).toBeNull();
  });
});

describe('buildCashflowView savings rate and totals (spec 216)', () => {
  it('is (net - total - insurance) / net, and may be negative', () => {
    const view = buildCashflowView({
      now: NOW,
      salary: [salaryMonth('2026-10', 5000), salaryMonth('2026-11', 1000)],
      expenses: [
        expense({ date: '2026-10-03', amount: 1000 }),
        expense({ date: '2026-10-04', type: 'insurance', amount: 500 }),
        expense({ date: '2026-11-03', amount: 900 }),
      ],
    });
    // Oct: net 4000, (4000 - 1000 - 500) / 4000.
    expect(month(view, '2026-10')?.savings_rate_pct).toBe(62.5);
    // Nov: net 800 (CPF 200), (800 - 900) / 800.
    expect(month(view, '2026-11')?.savings_rate_pct).toBe(-12.5);
    expect(view?.totals_12m).toEqual({
      income_net: 4800,
      spending: 1900,
      insurance: 500,
      savings_rate_pct: 50,
      months_counted: 2,
    });
  });

  it('is absent when net is not positive or either side is unknown', () => {
    const view = buildCashflowView({
      now: NOW,
      salary: [salaryMonth('2026-10', 0), salaryMonth('2026-09', 5000)],
      expenses: [expense({ date: '2026-10-03' })],
    });
    expect(month(view, '2026-10')?.income?.net).toBe(0);
    expect(month(view, '2026-10')?.savings_rate_pct).toBeUndefined();
    // September has income but precedes the first spending record.
    expect(month(view, '2026-09')?.spending).toBeUndefined();
    expect(month(view, '2026-09')?.savings_rate_pct).toBeUndefined();
    expect(view?.totals_12m?.months_counted).toBe(1);
    expect(view?.totals_12m?.savings_rate_pct).toBeUndefined();
  });

  it('has no totals when no month has both income and spending', () => {
    const view = buildCashflowView({
      now: NOW,
      salary: [salaryMonth('2026-10', 5000)],
    });
    expect(view?.totals_12m).toBeUndefined();
  });
});

describe('buildCashflowView trend and anomalies (spec 216)', () => {
  it('drift_pct equals computeExpenseDriftPct for the same inputs', () => {
    const expenses = [
      ...['2026-06', '2026-07', '2026-08'].map((m) =>
        expense({ date: `${m}-10`, amount: 100 })
      ),
      ...['2026-09', '2026-10', '2026-11'].map((m) =>
        expense({ date: `${m}-10`, amount: 200 })
      ),
    ];
    const recentAvg = calcRecentAvgExpense(expenses, NOW, 12);
    const recentShort = calcRecentAvgExpense(
      expenses,
      NOW,
      EXPENSE_TREND_WINDOW_MONTHS
    );
    const drift = computeExpenseDriftPct({
      override: null,
      recentAvg,
      recentShort,
    });
    const view = buildCashflowView({ now: NOW, expenses });
    expect(view?.trend).toEqual({
      avg_12m: 150,
      months_12m: 6,
      avg_3m: 200,
      months_3m: 3,
      drift_pct: Math.round((drift ?? 0) * 100) / 100,
    });
    expect(drift).not.toBeNull();
  });

  it('drift_pct is absent under 3 months of data', () => {
    const view = buildCashflowView({
      now: NOW,
      expenses: [
        expense({ date: '2026-10-10' }),
        expense({ date: '2026-11-10' }),
      ],
    });
    expect(view?.trend?.months_12m).toBe(2);
    expect(view?.trend).not.toHaveProperty('drift_pct');
  });

  it('lists anomaly suggestions for the last full month in dollars', () => {
    const expenses = [
      ...['2026-08', '2026-09', '2026-10'].map((m) =>
        expense({ date: `${m}-10`, type: 'travel', amount: 100 })
      ),
      expense({ date: '2026-11-10', type: 'travel', amount: 400 }),
    ];
    const view = buildCashflowView({ now: NOW, expenses });
    expect(view?.anomalies).toEqual({
      month: '2026-11',
      categories: [
        { category: 'travel', amount: 400, baseline_median: 100, excess: 300 },
      ],
    });
  });

  it('reports an empty anomaly list when the review ran and found nothing', () => {
    const view = buildCashflowView({ now: NOW, expenses: [expense()] });
    expect(view?.anomalies).toEqual({ month: '2026-11', categories: [] });
  });
});

describe('buildCashflowView commitments (spec 216)', () => {
  it('excludes archived, disabled and out-of-range templates', () => {
    const view = buildCashflowView({
      now: NOW,
      rulebook: book([
        template({ name: 'Rent' }),
        template({ name: 'Old gym' }, { archived: true }),
        template({ name: 'Paused', enabled: false }),
        template({ name: 'Ended', endMonth: '2026-11' }),
        template({ name: 'Later', startMonth: '2027-01' }),
        template(
          { name: 'Disabled but confirmed', enabled: false },
          {
            occurrences: [
              {
                month: '2026-12',
                requestId: crypto.randomUUID(),
                outcome: 'skipped',
                expense: null,
              },
            ],
          }
        ),
      ]),
    });
    expect(view?.commitments).toEqual([
      {
        name: 'Rent',
        category: 'bills',
        monthly: 2000,
        preferred_day: 1,
        start_month: '2025-01',
        end_month: null,
        this_month: 'due',
      },
    ]);
  });

  it('reports this month as confirmed, skipped, planned or due', () => {
    const confirmed = template(
      { name: 'Phone', preferredDay: 5 },
      {
        occurrences: [
          {
            month: '2026-12',
            requestId: crypto.randomUUID(),
            outcome: 'confirmed',
            expense: {
              id: crypto.randomUUID(),
              date: '2026-12-05',
              category: 'bills',
              item: 'Phone',
              info: '',
              cents: 4000,
            },
          },
        ],
      }
    );
    const result = buildCommitments(
      book([
        confirmed,
        template({ name: 'Netflix', preferredDay: 20 }),
        template({ name: 'Rent', preferredDay: 1 }),
      ]),
      '2026-12',
      '2026-12-12'
    );
    expect(result?.map((c) => [c.name, c.this_month])).toEqual([
      ['Phone', 'confirmed'],
      ['Netflix', 'planned'],
      ['Rent', 'due'],
    ]);
  });

  it('never adds commitment amounts to spending', () => {
    const expenses = [expense()];
    const a = buildCashflowView({ now: NOW, expenses });
    const b = buildCashflowView({
      now: NOW,
      expenses,
      rulebook: book([template({ cents: 99_999_00 })]),
    });
    expect(b?.months).toEqual(a?.months);
    expect(b?.totals_12m).toEqual(a?.totals_12m);
  });

  it('is [] without a rulebook and absent when the rulebook is unknown', () => {
    expect(
      buildCashflowView({ now: NOW, rulebook: null, expenses: [expense()] })
        ?.commitments
    ).toEqual([]);
    expect(
      buildCashflowView({ now: NOW, expenses: [expense()] })
    ).not.toHaveProperty('commitments');
  });
});

describe('buildCashflowView owed and household (spec 216)', () => {
  it('owed_to_me sums buildPersonGroups totalOwed and publishes no names', () => {
    const expenses = [
      expense({
        amount: 90,
        splitType: 'shared',
        splits: [
          { person: 'Bob', amount: 30, settled: false },
          { person: 'Cat', amount: 20, settled: true },
        ],
      }),
      expense({
        date: '2025-06-01',
        amount: 50,
        splitType: 'shared',
        splits: [{ person: 'Dan', amount: 12.5, settled: false }],
      }),
    ];
    const expected = buildPersonGroups(expenses, NOW).reduce(
      (sum, g) => sum + g.totalOwed,
      0
    );
    const view = buildCashflowView({ now: NOW, expenses });
    expect(view?.owed_to_me).toBe(expected);
    expect(view?.owed_to_me).toBe(42.5);
    const text = JSON.stringify(view);
    expect(text).not.toContain('Bob');
    expect(text).not.toContain('Dan');
  });

  it('publishes the owner share of household budgets and goals only when ready', () => {
    const ready: HouseholdPlanInput = {
      state: 'ready',
      isDefaultSplit: true,
      callerShares: { default: 0.5 },
      goals: [
        {
          id: 'g1',
          name: 'Wedding',
          targetDate: '2027-12-01',
          createdAt: '2026-01-01T00:00:00Z',
          targetAmount: 24_000,
          contributed: 0,
          remaining: 24_000,
          share: 0.5,
          items: [],
        },
      ],
      budgets: [{ id: 'b1', monthlyAmount: 1000, share: 0.5 }],
    };
    const view = buildCashflowView({ now: NOW, household: ready });
    expect(view?.household?.budgets_monthly).toBe(500);
    expect(view?.household?.goals_monthly).toBeGreaterThan(0);
    expect(
      buildCashflowView({
        now: NOW,
        household: { ...ready, state: 'locked' },
      })
    ).toBeNull();
  });
});

describe('cashflowViewSchema (spec 216)', () => {
  const base = { v: 1, as_of: '2026-12-12' };

  it('accepts the minimal view and rejects unknown keys', () => {
    expect(cashflowViewSchema.safeParse(base).success).toBe(true);
    expect(cashflowViewSchema.safeParse({ ...base, names: [] }).success).toBe(
      false
    );
    expect(cashflowViewSchema.safeParse({ ...base, v: 2 }).success).toBe(false);
  });

  it('needs exactly 12 months and every category in by_category', () => {
    const empty = WINDOW.map((m) => ({ month: m }));
    expect(
      cashflowViewSchema.safeParse({ ...base, months: empty }).success
    ).toBe(true);
    expect(
      cashflowViewSchema.safeParse({ ...base, months: empty.slice(1) }).success
    ).toBe(false);
    const byCategory = Object.fromEntries(EXPENSE_TYPES.map((t) => [t, 0]));
    const withSpending = (bc: object) =>
      cashflowViewSchema.safeParse({
        ...base,
        months: [
          {
            month: '2026-11',
            spending: { total: 0, insurance: 0, by_category: bc },
          },
          ...empty.slice(1),
        ],
      }).success;
    expect(withSpending(byCategory)).toBe(true);
    const { travel: _travel, ...missing } = byCategory;
    expect(withSpending(missing)).toBe(false);
    expect(withSpending({ ...byCategory, pets: 0 })).toBe(false);
  });

  it('bounds money and keeps income non-negative', () => {
    const income = (over: object) =>
      cashflowViewSchema.safeParse({
        ...base,
        months: WINDOW.map((m, i) =>
          i === 0
            ? {
                month: m,
                income: {
                  gross: 1,
                  one_time: 0,
                  cpf_employee: 0,
                  net: 1,
                  ...over,
                },
              }
            : { month: m }
        ),
      }).success;
    expect(income({})).toBe(true);
    expect(income({ net: -1 })).toBe(false);
    expect(income({ gross: 1e10 })).toBe(false);
    expect(
      cashflowViewSchema.safeParse({ ...base, owed_to_me: -1 }).success
    ).toBe(false);
  });

  it('limits commitments to 50 with names of at most 80 characters', () => {
    const c = {
      name: 'x'.repeat(80),
      category: 'bills',
      monthly: 1,
      preferred_day: 1,
      start_month: '2026-01',
      end_month: null,
      this_month: 'due',
    };
    expect(
      cashflowViewSchema.safeParse({ ...base, commitments: Array(50).fill(c) })
        .success
    ).toBe(true);
    expect(
      cashflowViewSchema.safeParse({ ...base, commitments: Array(51).fill(c) })
        .success
    ).toBe(false);
    expect(
      cashflowViewSchema.safeParse({
        ...base,
        commitments: [{ ...c, name: 'x'.repeat(81) }],
      }).success
    ).toBe(false);
  });
});

describe('cashflow worst case size (spec 216)', () => {
  it('fits the plaintext budget and seals to at most 65,536 characters', () => {
    const expenses = WINDOW.flatMap((m) =>
      EXPENSE_TYPES.map((type) =>
        expense({ date: `${m}-15`, type, amount: 123_456.78 })
      )
    );
    const salary = WINDOW.map((m) => salaryMonth(m, 12_345.67, 0, 1_234.56));
    const rulebook = book(
      Array.from({ length: 50 }, (_, i) =>
        template({
          name: `€${'名'.repeat(78)}${i % 10}`,
          cents: 987_654_32,
          preferredDay: 28,
          endMonth: '2099-12',
        })
      )
    );
    const view = buildCashflowView({
      now: NOW,
      expenses,
      salary,
      rulebook,
      household: {
        state: 'ready',
        isDefaultSplit: true,
        callerShares: { default: 0.5 },
        goals: [],
        budgets: [{ id: 'b', monthlyAmount: 1234.56, share: 0.5 }],
      },
    });
    expect(view?.months?.every((m) => m.income && m.spending)).toBe(true);
    expect(view?.commitments).toHaveLength(50);
    const plaintext = JSON.stringify(view);
    expect(new TextEncoder().encode(plaintext).length).toBeLessThanOrEqual(
      CASHFLOW_MAX_PLAINTEXT_BYTES
    );
    const pair = generateJournalKeyPair();
    const sealed = seal(pair.publicKey, plaintext);
    expect(sealed.length).toBeLessThanOrEqual(65_536);
    expect(JSON.parse(open(pair.privateKey, sealed).toString())).toEqual(view);
  });

  it('a payload at the plaintext budget still seals under the stored limit', () => {
    const pair = generateJournalKeyPair();
    const sealed = seal(
      pair.publicKey,
      'x'.repeat(CASHFLOW_MAX_PLAINTEXT_BYTES)
    );
    expect(sealed.length).toBeLessThanOrEqual(65_536);
  });
});
