// @vitest-environment jsdom
import {
  buildTaxView,
  daysLeftInYear,
  marginalRatePct,
  TAX_MAX_RELIEF_ITEMS,
  taxViewSchema,
  type TaxView,
} from '@/features/investment-api/lib/view-tax';
import {
  calculateTaxSummary,
  RELIEF_CATALOG,
  type TaxReliefData,
  type TaxSummary,
} from '@/features/salary';
import { useSalaryYtdStats } from '@/features/salary/hooks/use-salary-ytd-stats';
import { toSalaryData } from '@/features/salary/lib/income-aggregates';
import type { IncomeLine, SalaryData } from '@/features/salary/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReliefQuery = {
  data: TaxReliefData[] | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: () => void;
};
let reliefQuery: ReliefQuery;
const reliefYears: number[] = [];
vi.mock('@/features/salary/hooks/use-tax-reliefs', () => ({
  useTaxReliefs: (year: number) => {
    reliefYears.push(year);
    return reliefQuery;
  },
}));

const readyReliefs = (data: TaxReliefData[]): ReliefQuery => ({
  data,
  isPending: false,
  isError: false,
  refetch: vi.fn(),
});

type Profile = {
  birthYear: number | null;
  isNsman: boolean;
  residencyStatus: 'resident' | 'non_resident';
};
const RESIDENT: Profile = {
  birthYear: 1990,
  isNsman: false,
  residencyStatus: 'resident',
};

function profileSource(
  data: Profile | null,
  state: 'ready' | 'loading' | 'error' = 'ready'
) {
  return {
    data: state === 'ready' ? data : undefined,
    isPending: state === 'loading',
    isError: state === 'error',
    refetch: vi.fn(),
  };
}

function salaryMonth(id: string, salary: number, bonus = 0, oneTime = 0) {
  const lines: IncomeLine[] = [
    { id: `${id}-s`, type: 'salary', label: 'Acme', amount: salary },
  ];
  if (bonus > 0)
    lines.push({ id: `${id}-b`, type: 'bonus', label: 'Bonus', amount: bonus });
  if (oneTime > 0)
    lines.push({
      id: `${id}-o`,
      type: 'one_time',
      label: 'Gig',
      amount: oneTime,
    });
  return toSalaryData(id, lines);
}

/** Eleven months of `salary` in `year`, January to November. */
function months(year: number, salary: number): SalaryData[] {
  return Array.from({ length: 11 }, (_, index) =>
    salaryMonth(`${year}-${String(index + 1).padStart(2, '0')}`, salary)
  );
}

function stats(
  records: SalaryData[],
  profile: ReturnType<typeof profileSource> = profileSource(RESIDENT)
) {
  return renderHook(() => useSalaryYtdStats(records, profile), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>
        {children}
      </QueryClientProvider>
    ),
  }).result.current;
}

function build(
  records: SalaryData[],
  options: {
    profile?: ReturnType<typeof profileSource>;
    today?: string;
    salaryLoaded?: boolean;
  } = {}
): TaxView | null {
  return buildTaxView({
    today: options.today ?? '2026-12-12',
    stats: stats(records, options.profile),
    salaryLoaded: options.salaryLoaded ?? true,
    reliefs: reliefQuery.data,
  });
}

const r2 = (value: number) => Math.round(value * 100) / 100 || 0;

function expectSummary(
  actual: TaxView['ytd'],
  summary: TaxSummary | null,
  marginal: number
) {
  expect(summary).not.toBeNull();
  if (summary === null) return;
  expect(actual).toEqual({
    gross: r2(summary.grossAnnual),
    cpf_employee: r2(summary.totalCpf),
    reliefs_auto: r2(summary.earnedIncomeRelief + summary.nsmanRelief),
    reliefs_claimed: r2(summary.additionalReliefs),
    reliefs_allowed: r2(
      Math.min(summary.totalCpf + summary.taxReliefs, 80_000)
    ),
    chargeable: r2(summary.chargeableIncome),
    tax: r2(summary.taxPayable),
    effective_rate_pct: r2(summary.effectiveRate * 100),
    marginal_rate_pct: marginal,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T04:00:00Z'));
  reliefQuery = readyReliefs([]);
  reliefYears.length = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('buildTaxView', () => {
  it('matches the salary page: ytd and projected are its trueSummary and estSummary', () => {
    reliefQuery = readyReliefs([
      { reliefKey: 'srs', amount: 5000 },
      { reliefKey: 'parent', amount: 9000 },
    ]);
    const records = [
      ...months(2026, 6000),
      salaryMonth('2026-12', 6000, 4000, 700),
    ];
    const page = stats(records);
    const view = build(records);
    expect(view).not.toBeNull();
    expect(page.monthsRecorded).toBe(12);
    expectSummary(
      view?.ytd,
      page.trueSummary,
      view?.ytd?.marginal_rate_pct ?? -1
    );
    expectSummary(
      view?.projected,
      page.estSummary,
      view?.projected?.marginal_rate_pct ?? -1
    );
    expect(view?.projected?.marginal_rate_pct).toBe(
      marginalRatePct(page.estSummary?.chargeableIncome ?? 0, 2026)
    );
    expect(view?.income_ytd).toEqual({
      months_recorded: 12,
      salary: 72_000,
      bonus: 4000,
      one_time: 700,
      cpf_employee: page.trueSummary?.totalCpf,
    });
    expect(view?.ytd?.reliefs_claimed).toBe(14_000);
    expect(reliefYears.every((year) => year === 2026)).toBe(true);
    expect(taxViewSchema.parse(view)).toEqual(view);
  });

  it('dates the view: ya is the next year and the deadline counts Singapore days', () => {
    const view = build(months(2026, 5000));
    expect(view).toMatchObject({
      v: 1,
      as_of: '2026-12-12',
      income_year: 2026,
      ya: 2027,
      estimate: true,
      deadline: { date: '2026-12-31', days_left: 19 },
      profile: { resident: true, nsman: false, age: 36 },
    });
    expect(daysLeftInYear('2026-12-12')).toBe(19);
    expect(daysLeftInYear('2026-12-31')).toBe(0);
    expect(daysLeftInYear('2026-01-01')).toBe(364);
    expect(daysLeftInYear('2028-01-01')).toBe(365);
    expect(
      build(months(2026, 5000), { today: '2026-12-31' })?.deadline
    ).toEqual({ date: '2026-12-31', days_left: 0 });
  });

  it('waits while the profile or the reliefs are loading', () => {
    expect(
      build(months(2026, 5000), { profile: profileSource(null, 'loading') })
    ).toBeNull();
    reliefQuery = {
      data: undefined,
      isPending: true,
      isError: false,
      refetch: vi.fn(),
    };
    expect(build(months(2026, 5000))).toBeNull();
  });

  it('leaves the summaries and reliefs out when the reliefs read failed', () => {
    reliefQuery = {
      data: undefined,
      isPending: false,
      isError: true,
      refetch: vi.fn(),
    };
    const view = build(months(2026, 5000));
    expect(view).not.toBeNull();
    expect(view?.ytd).toBeUndefined();
    expect(view?.projected).toBeUndefined();
    expect(view?.reliefs).toBeUndefined();
    expect(view?.relief_value).toBeUndefined();
    // Income and recorded CPF do not depend on the reliefs.
    expect(view?.income_ytd).toEqual({
      months_recorded: 11,
      salary: 55_000,
      bonus: 0,
      one_time: 0,
      cpf_employee: 11_000,
    });
  });

  it('leaves the summaries out for a year past the CPF ceiling table', () => {
    vi.setSystemTime(new Date('2027-03-01T04:00:00Z'));
    const records = [
      salaryMonth('2027-01', 5000),
      salaryMonth('2027-02', 5000),
    ];
    const page = stats(records);
    expect(page.trueSummary).toBeNull();
    const view = build(records, { today: '2027-03-01' });
    expect(view).toMatchObject({ income_year: 2027, ya: 2028 });
    expect(view?.ytd).toBeUndefined();
    expect(view?.projected).toBeUndefined();
    expect(view?.relief_value).toBeUndefined();
    expect(view?.income_ytd).toEqual({
      months_recorded: 2,
      salary: 10_000,
      bonus: 0,
      one_time: 0,
    });
    // Relief room is the owner's entries against the catalogue, which needs no CPF.
    expect(view?.reliefs?.cap_room).toBeUndefined();
    expect(view?.reliefs?.items.map((item) => item.key)).toEqual([
      'cpf_top_up',
      'srs',
    ]);
  });

  it('publishes without age for an incomplete profile, with the default earned income relief', () => {
    const view = build(months(2026, 5000), {
      profile: profileSource({ ...RESIDENT, birthYear: null }),
    });
    expect(view?.profile).toEqual({ resident: true, nsman: false });
    expect(view?.projected?.reliefs_auto).toBe(1000);
  });

  it('leaves profile-dependent keys out when the profile read failed', () => {
    const view = build(months(2026, 5000), {
      profile: profileSource(null, 'error'),
    });
    expect(view).not.toBeNull();
    expect(view?.profile).toBeUndefined();
    expect(view?.ytd).toBeUndefined();
    expect(view?.projected).toBeUndefined();
    expect(view?.reliefs).toBeUndefined();
    expect(view?.relief_value).toBeUndefined();
    expect(view?.income_ytd?.salary).toBe(55_000);
  });

  it('leaves income out when the salary records failed to load', () => {
    const view = build([], { salaryLoaded: false });
    expect(view?.income_ytd).toBeUndefined();
    expect(view?.ytd).toBeUndefined();
    expect(view?.projected).toBeUndefined();
    expect(view?.relief_value).toBeUndefined();
    expect(view?.reliefs?.cap_room).toBeUndefined();
    expect(view?.reliefs?.cap_total).toBe(80_000);
  });

  it('leaves income out when the device year differs from the Singapore day', () => {
    vi.setSystemTime(new Date('2026-12-31T16:30:00Z'));
    const page = stats(months(2026, 5000));
    const view = buildTaxView({
      today: '2027-01-01',
      stats: { ...page, currentYear: 2026 },
      salaryLoaded: true,
      reliefs: [],
    });
    expect(view).toMatchObject({ income_year: 2027, ya: 2028 });
    expect(view?.income_ytd).toBeUndefined();
    expect(view?.projected).toBeUndefined();
    expect(view?.reliefs).toBeUndefined();
  });
});

describe('buildTaxView: reliefs and their value', () => {
  it('lists saved entries with catalogue labels and room for SRS and CPF top-ups', () => {
    reliefQuery = readyReliefs([
      { reliefKey: 'life_insurance', amount: 3000 },
      { reliefKey: 'srs', amount: 10_000 },
      { reliefKey: 'not_in_catalogue', amount: 999 },
    ]);
    const view = build(months(2026, 5000));
    expect(view?.reliefs?.items).toEqual([
      {
        key: 'life_insurance',
        label: 'Life Insurance Relief',
        claimed: 3000,
      },
      {
        key: 'cpf_top_up',
        label: 'CPF Cash Top-Up Relief',
        claimed: 0,
        cap: 8000,
        room: 8000,
      },
      {
        key: 'srs',
        label: 'SRS Relief',
        claimed: 10_000,
        cap: 15_300,
        room: 5300,
      },
    ]);
    // 60,000 projected: CPF 12,000, earned income relief 1,000, reliefs 13,000.
    expect(view?.reliefs?.cap_total).toBe(80_000);
    expect(view?.reliefs?.cap_room).toBe(80_000 - 26_000);
  });

  it('never publishes negative room', () => {
    reliefQuery = readyReliefs([
      { reliefKey: 'srs', amount: 20_000 },
      { reliefKey: 'cpf_top_up', amount: 9000 },
    ]);
    const view = build(months(2026, 5000));
    const room = Object.fromEntries(
      (view?.reliefs?.items ?? []).map((item) => [item.key, item.room])
    );
    expect(room).toEqual({ srs: 0, cpf_top_up: 0 });
    expect(view?.relief_value?.srs).toEqual({
      room: 0,
      tax_saved_if_filled: 0,
    });
  });

  it('prices filling the SRS room across a bracket with calculateTaxSummary itself', () => {
    const records = months(2026, 5000);
    const page = stats(records);
    const view = build(records);
    // 60,000 - 12,000 CPF - 1,000 earned income relief = 47,000 chargeable, 7 % marginal.
    expect(view?.projected).toMatchObject({ chargeable: 47_000, tax: 1040 });
    expect(view?.relief_value?.per_dollar_pct).toBe(7);
    const filled = calculateTaxSummary(
      page.estAnnualSalary,
      page.estAnnualBonus,
      2026,
      page.taxProfile,
      15_300,
      page.estSummary?.totalCpf,
      page.ytdOneTime
    );
    // 31,700 chargeable: the fill crosses the 40,000 and 30,000 bracket edges.
    expect(filled?.chargeableIncome).toBe(31_700);
    const saved = 1040 - (filled?.taxPayable ?? 0);
    expect(view?.relief_value?.srs).toEqual({
      room: 15_300,
      tax_saved_if_filled: r2(saved),
    });
    expect(saved).toBeCloseTo(780.5, 6);
    expect(saved).not.toBeCloseTo(15_300 * 0.07, 0);
    expect(view?.relief_value?.cpf_top_up).toEqual({
      room: 8000,
      tax_saved_if_filled: 525,
    });
  });

  it('is worth nothing once CPF and reliefs reach the 80,000 cap', () => {
    reliefQuery = readyReliefs([
      { reliefKey: 'child', amount: 40_000 },
      { reliefKey: 'parent', amount: 9000 },
      { reliefKey: 'life_insurance', amount: 5000 },
      { reliefKey: 'course_fees', amount: 5500 },
      { reliefKey: 'srs', amount: 5000 },
    ]);
    const view = build(months(2026, 20_000));
    expect(view?.reliefs?.cap_room).toBe(0);
    expect(view?.projected?.reliefs_allowed).toBe(80_000);
    expect(view?.projected?.marginal_rate_pct).toBeGreaterThan(0);
    expect(view?.relief_value).toEqual({
      per_dollar_pct: 0,
      srs: { room: 10_300, tax_saved_if_filled: 0 },
      cpf_top_up: { room: 8000, tax_saved_if_filled: 0 },
    });
  });

  it('caps the value of the room at the room left under the overall cap', () => {
    reliefQuery = readyReliefs([
      { reliefKey: 'child', amount: 40_000 },
      { reliefKey: 'parent', amount: 9000 },
    ]);
    const records = months(2026, 20_000);
    const page = stats(records);
    const view = build(records);
    const capRoom = view?.reliefs?.cap_room ?? 0;
    expect(capRoom).toBeGreaterThan(0);
    expect(capRoom).toBeLessThan(15_300);
    const filled = calculateTaxSummary(
      page.estAnnualSalary,
      page.estAnnualBonus,
      2026,
      page.taxProfile,
      49_000 + capRoom,
      page.estSummary?.totalCpf,
      page.ytdOneTime
    );
    expect(view?.relief_value?.srs?.tax_saved_if_filled).toBe(
      r2((page.estSummary?.taxPayable ?? 0) - (filled?.taxPayable ?? 0))
    );
  });

  it('omits reliefs and their value for a non-resident, and uses the flat rate it pays', () => {
    reliefQuery = readyReliefs([{ reliefKey: 'srs', amount: 5000 }]);
    const view = build(months(2026, 5000), {
      profile: profileSource({ ...RESIDENT, residencyStatus: 'non_resident' }),
    });
    expect(view?.profile).toEqual({ resident: false, nsman: false, age: 36 });
    expect(view?.reliefs).toBeUndefined();
    expect(view?.relief_value).toBeUndefined();
    // 60,000 at 15 % is more than the progressive tax, so 15 % applies at the margin.
    expect(view?.projected).toMatchObject({
      gross: 60_000,
      reliefs_allowed: 0,
      chargeable: 60_000,
      tax: 9000,
      marginal_rate_pct: 15,
    });
  });

  it('uses the progressive margin for a non-resident whose progressive tax is higher', () => {
    const view = build(months(2026, 80_000), {
      profile: profileSource({ ...RESIDENT, residencyStatus: 'non_resident' }),
    });
    expect(view?.projected?.chargeable).toBe(960_000);
    expect(view?.projected?.marginal_rate_pct).toBe(23);
  });

  it('stays well under 4 KB with every catalogue relief saved', () => {
    reliefQuery = readyReliefs(
      RELIEF_CATALOG.map((def) => ({
        reliefKey: def.key,
        amount: def.defaultAmount,
      }))
    );
    const view = build(months(2026, 12_345.67));
    expect(view?.reliefs?.items).toHaveLength(RELIEF_CATALOG.length);
    expect(RELIEF_CATALOG.length).toBeLessThanOrEqual(TAX_MAX_RELIEF_ITEMS);
    expect(Buffer.byteLength(JSON.stringify(view))).toBeLessThan(4096);
  });
});

describe('marginalRatePct', () => {
  it.each([
    [0, 0],
    [19_999, 0],
    [20_000, 2],
    [20_001, 2],
    [29_999, 2],
    [30_000, 3.5],
    [39_999, 3.5],
    [40_000, 7],
    [80_000, 11.5],
    [120_000, 15],
    [160_000, 18],
    [200_000, 19],
    [240_000, 19.5],
    [280_000, 20],
    [320_000, 22],
    [499_999, 22],
    [500_000, 23],
    [999_999, 23],
    [1_000_000, 24],
    [5_000_000, 24],
  ])('%d chargeable is taxed at %d %% at the margin', (chargeable, rate) => {
    expect(marginalRatePct(chargeable, 2026)).toBe(rate);
  });

  it('uses the older table before income year 2023', () => {
    expect(marginalRatePct(320_000, 2022)).toBe(22);
    expect(marginalRatePct(1_000_000, 2022)).toBe(22);
  });
});

describe('taxViewSchema', () => {
  const BASE = {
    v: 1,
    as_of: '2026-12-12',
    income_year: 2026,
    ya: 2027,
    estimate: true,
  };

  it('accepts the required keys alone, since absent means unknown', () => {
    expect(taxViewSchema.safeParse(BASE).success).toBe(true);
  });

  it('requires estimate to be the literal true', () => {
    const { estimate: _estimate, ...withoutEstimate } = BASE;
    expect(taxViewSchema.safeParse(withoutEstimate).success).toBe(false);
    expect(taxViewSchema.safeParse({ ...BASE, estimate: false }).success).toBe(
      false
    );
  });

  it('rejects unknown keys at every level', () => {
    expect(taxViewSchema.safeParse({ ...BASE, advice: 'buy' }).success).toBe(
      false
    );
    expect(
      taxViewSchema.safeParse({
        ...BASE,
        deadline: { date: '2026-12-31', days_left: 19, extra: 1 },
      }).success
    ).toBe(false);
    expect(
      taxViewSchema.safeParse({
        ...BASE,
        relief_value: { per_dollar_pct: 7, medisave: {} },
      }).success
    ).toBe(false);
  });

  it('bounds money, rates, days and the relief list', () => {
    const summary = {
      gross: 1,
      cpf_employee: 0,
      reliefs_auto: 0,
      reliefs_claimed: 0,
      reliefs_allowed: 0,
      chargeable: 1,
      tax: 0,
      effective_rate_pct: 0,
      marginal_rate_pct: 0,
    };
    const ok = (extra: object) =>
      taxViewSchema.safeParse({ ...BASE, ...extra }).success;
    expect(ok({ projected: summary })).toBe(true);
    expect(ok({ projected: { ...summary, tax: -1 } })).toBe(false);
    expect(ok({ projected: { ...summary, gross: 1_000_000_001 } })).toBe(false);
    expect(ok({ projected: { ...summary, marginal_rate_pct: 101 } })).toBe(
      false
    );
    expect(ok({ deadline: { date: '2026-12-31', days_left: -1 } })).toBe(false);
    expect(ok({ deadline: { date: '2026-12-31', days_left: 1.5 } })).toBe(
      false
    );
    const item = { key: 'srs', label: 'SRS Relief', claimed: 0 };
    expect(ok({ reliefs: { cap_total: 80_000, items: [item] } })).toBe(true);
    expect(
      ok({
        reliefs: {
          cap_total: 80_000,
          items: Array.from({ length: TAX_MAX_RELIEF_ITEMS + 1 }, () => item),
        },
      })
    ).toBe(false);
    expect(
      ok({
        reliefs: { cap_total: 80_000, items: [{ ...item, room: -5 }] },
      })
    ).toBe(false);
  });
});
