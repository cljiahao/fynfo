import {
  calculateTax,
  calculateTaxSummary,
  estimateRecordedCpf,
  NON_RESIDENT_RATE,
  PERSONAL_RELIEF_CAP,
  RELIEF_CATALOG,
  type SalaryYtdStats,
  type TaxReliefData,
  type TaxSummary,
} from '@/features/salary';
import { taxViewSchema, type TaxView } from '@/lib/api-v1/view-schemas';
import { round2 as roundMoney } from '@/lib/money';

export {
  TAX_MAX_RELIEF_ITEMS,
  taxViewSchema,
  type TaxView,
} from '@/lib/api-v1/view-schemas';

type Summary = NonNullable<TaxView['projected']>;
type ReliefItem = NonNullable<TaxView['reliefs']>['items'][number];
type ReliefRoom = NonNullable<NonNullable<TaxView['relief_value']>['srs']>;

/** The reliefs with a contribution cap, whose unused room the view prices. */
const CAPPED_RELIEFS = ['srs', 'cpf_top_up'] as const;
type CappedRelief = (typeof CAPPED_RELIEFS)[number];

const DAY_MS = 86_400_000;
const shape = taxViewSchema.shape;

export type TaxStats = Pick<
  SalaryYtdStats,
  | 'profileState'
  | 'reliefState'
  | 'currentYear'
  | 'taxProfile'
  | 'currentYearRecords'
  | 'monthsRecorded'
  | 'ytdSalary'
  | 'ytdBonus'
  | 'ytdOneTime'
  | 'estAnnualSalary'
  | 'estAnnualBonus'
  | 'estSummary'
  | 'trueSummary'
>;

export interface TaxInputs {
  /** The Singapore calendar day, YYYY-MM-DD. */
  today: string;
  /** The salary page's figures for the same records, profile and reliefs. */
  stats: TaxStats;
  /** False when the salary records failed to load: the stats then describe no records. */
  salaryLoaded: boolean;
  /** The saved relief entries for the income year; undefined while unknown. */
  reliefs?: readonly TaxReliefData[];
}

function round2(value: number): number {
  // `|| 0` turns -0 into 0, which JSON cannot tell apart anyway.
  return roundMoney(value) || 0;
}

/** Drops keys whose value is undefined, so absent stays absent in the JSON. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined)
  ) as T;
}

/** Whole days from `day` to 31 December of its year, both on the same calendar. */
export function daysLeftInYear(day: string): number {
  const year = Number(day.slice(0, 4));
  return Math.round(
    (Date.UTC(year, 11, 31) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS
  );
}

/**
 * Tax on the next dollar of chargeable income, in percent, defined through `calculateTax` so it
 * always agrees with the bracket table.
 */
export function marginalRatePct(chargeable: number, year: number): number {
  return round2(
    (calculateTax(chargeable + 1, year) - calculateTax(chargeable, year)) * 100
  );
}

/** The rate `calculateTaxSummary` applied: a non-resident pays the flat rate when it is higher. */
function summaryMarginalPct(summary: TaxSummary, year: number): number {
  const progressive = marginalRatePct(summary.chargeableIncome, year);
  if (!summary.isNonResident) return progressive;
  const flatApplied =
    summary.grossAnnual * NON_RESIDENT_RATE >=
    calculateTax(summary.chargeableIncome, year);
  return flatApplied ? round2(NON_RESIDENT_RATE * 100) : progressive;
}

/** CPF plus reliefs as `calculateTaxSummary` caps them. */
function allowedReliefs(summary: TaxSummary, year: number): number {
  if (summary.isNonResident) return 0;
  const cap = year >= 2017 ? PERSONAL_RELIEF_CAP : Infinity;
  return Math.min(summary.totalCpf + summary.taxReliefs, cap);
}

function toSummary(summary: TaxSummary, year: number): Summary {
  return {
    gross: round2(summary.grossAnnual),
    cpf_employee: round2(summary.totalCpf),
    reliefs_auto: round2(summary.earnedIncomeRelief + summary.nsmanRelief),
    reliefs_claimed: round2(summary.additionalReliefs),
    reliefs_allowed: round2(allowedReliefs(summary, year)),
    chargeable: round2(summary.chargeableIncome),
    tax: round2(summary.taxPayable),
    effective_rate_pct: round2(summary.effectiveRate * 100),
    marginal_rate_pct: summaryMarginalPct(summary, year),
  };
}

function reliefCap(key: CappedRelief): number {
  return RELIEF_CATALOG.find((def) => def.key === key)?.defaultAmount ?? 0;
}

function isCapped(key: string): key is CappedRelief {
  return (CAPPED_RELIEFS as readonly string[]).includes(key);
}

/** Each saved catalogue relief, plus the capped ones with nothing saved, in catalogue order. */
function buildItems(reliefs: readonly TaxReliefData[]): ReliefItem[] {
  return RELIEF_CATALOG.flatMap((def) => {
    // The salary page reads the first saved entry per key; so does the view.
    const saved = reliefs.find((r) => r.reliefKey === def.key);
    if (!isCapped(def.key)) {
      return saved
        ? [{ key: def.key, label: def.label, claimed: round2(saved.amount) }]
        : [];
    }
    const cap = reliefCap(def.key);
    const claimed = saved?.amount ?? 0;
    return [
      {
        key: def.key,
        label: def.label,
        claimed: round2(claimed),
        cap: round2(cap),
        room: round2(Math.max(0, cap - claimed)),
      },
    ];
  });
}

/**
 * What filling `room` of a capped relief saves on the projected year: the projection's tax less
 * the same `calculateTaxSummary` call with that much more relief, so a bracket crossed counts.
 */
function roomValue(
  stats: TaxStats,
  projected: TaxSummary,
  room: number,
  capRoom: number
): ReliefRoom | undefined {
  const filled = calculateTaxSummary(
    stats.estAnnualSalary,
    stats.estAnnualBonus,
    stats.currentYear,
    stats.taxProfile,
    projected.additionalReliefs + Math.min(room, capRoom),
    projected.totalCpf,
    stats.ytdOneTime
  );
  if (filled === null) return undefined;
  return {
    room: round2(room),
    tax_saved_if_filled: round2(
      Math.max(0, projected.taxPayable - filled.taxPayable)
    ),
  };
}

/**
 * Builds the `tax` view from the salary page's year-to-date figures and the saved reliefs.
 * Returns null while the profile or the reliefs are still loading. Figures that need an input
 * that failed, or that the CPF table cannot price, are left out rather than shown as zero.
 */
export function buildTaxView(input: TaxInputs): TaxView | null {
  const { today, stats, salaryLoaded } = input;
  if (stats.profileState === 'loading' || stats.reliefState === 'loading')
    return null;
  const year = Number(today.slice(0, 4));
  // The salary page's year comes from the device clock; near midnight on 31 December it can
  // differ from the Singapore day, and then its figures describe another year.
  const sameYear = stats.currentYear === year;
  const profileKnown = stats.profileState !== 'error';
  const nonResident = stats.taxProfile.residencyStatus === 'non_resident';
  const birthYear = stats.taxProfile.birthYear;

  const incomeKnown = salaryLoaded && sameYear;
  const recordedCpf = incomeKnown
    ? estimateRecordedCpf(stats.currentYearRecords, year)
    : null;
  const summariesKnown = incomeKnown && profileKnown;
  const est = summariesKnown ? stats.estSummary : null;
  const ytd = summariesKnown ? stats.trueSummary : null;

  const reliefsKnown =
    sameYear &&
    profileKnown &&
    !nonResident &&
    stats.reliefState === 'ready' &&
    input.reliefs !== undefined;
  const items =
    reliefsKnown && input.reliefs ? buildItems(input.reliefs) : null;
  const capRoom =
    est === null
      ? undefined
      : round2(
          Math.max(0, PERSONAL_RELIEF_CAP - (est.totalCpf + est.taxReliefs))
        );
  const projected = est === null ? undefined : toSummary(est, year);

  let reliefValue: TaxView['relief_value'];
  if (items !== null && est !== null && projected && capRoom !== undefined) {
    const value = (key: CappedRelief) => {
      const room = items.find((item) => item.key === key)?.room;
      return room === undefined
        ? undefined
        : roomValue(stats, est, room, capRoom);
    };
    reliefValue = defined({
      // Once CPF and reliefs reach the overall cap, another dollar of relief saves nothing.
      per_dollar_pct: capRoom === 0 ? 0 : projected.marginal_rate_pct,
      srs: value('srs'),
      cpf_top_up: value('cpf_top_up'),
    });
  }

  const view: Record<string, unknown> = {
    v: 1,
    as_of: today,
    income_year: year,
    ya: year + 1,
    estimate: true,
    deadline: { date: `${year}-12-31`, days_left: daysLeftInYear(today) },
    profile: profileKnown
      ? defined({
          resident: !nonResident,
          nsman: stats.taxProfile.isNsman,
          age: birthYear === null ? undefined : year - birthYear,
        })
      : undefined,
    income_ytd: incomeKnown
      ? defined({
          months_recorded: stats.monthsRecorded,
          salary: round2(stats.ytdSalary),
          bonus: round2(stats.ytdBonus),
          one_time: round2(stats.ytdOneTime),
          cpf_employee: recordedCpf === null ? undefined : round2(recordedCpf),
        })
      : undefined,
    ytd: ytd === null ? undefined : toSummary(ytd, year),
    projected,
    reliefs:
      items === null
        ? undefined
        : defined({
            cap_total: PERSONAL_RELIEF_CAP,
            cap_room: capRoom,
            items,
          }),
    relief_value: reliefValue,
  };
  // Each optional key is checked on its own, so one bad figure leaves only its key out.
  const required = new Set(['v', 'as_of', 'income_year', 'ya', 'estimate']);
  const checked = Object.fromEntries(
    Object.entries(view).filter(
      ([key, value]) =>
        value !== undefined &&
        (required.has(key) ||
          shape[key as keyof typeof shape].safeParse(value).success)
    )
  );
  const parsed = taxViewSchema.safeParse(checked);
  return parsed.success ? parsed.data : null;
}
