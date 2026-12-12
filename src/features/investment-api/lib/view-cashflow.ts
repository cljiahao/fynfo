import {
  calcRecentAvgExpense,
  computeExpenseDriftPct,
  EXPENSE_TREND_WINDOW_MONTHS,
} from '@/features/assets';
import {
  buildExpenseAnomalyReview,
  buildExpenseChart,
  buildPersonGroups,
  EXPENSE_TYPES,
  isCountedInExpenseTotals,
  isSpendingRecord,
  ledgerEffect,
  type ExpenseData,
  type ExpenseType,
} from '@/features/expenses';
import {
  computeHouseholdPlan,
  type HouseholdPlanInput,
} from '@/features/household';
import {
  occurrenceState,
  singaporeToday,
  type RecurringBook,
} from '@/features/recurring-expenses';
import { estimateRecordedCpf, type SalaryData } from '@/features/salary';
import {
  CASHFLOW_MAX_COMMITMENTS,
  CASHFLOW_MAX_PLAINTEXT_BYTES,
  CASHFLOW_MONTHS,
  cashflowViewSchema,
  type CashflowView,
} from '@/lib/api-v1/view-schemas';

export {
  CASHFLOW_CATEGORIES,
  CASHFLOW_MAX_COMMITMENTS,
  CASHFLOW_MAX_PLAINTEXT_BYTES,
  cashflowViewSchema,
  type CashflowView,
} from '@/lib/api-v1/view-schemas';

type CashflowMonth = NonNullable<CashflowView['months']>[number];
type Income = NonNullable<CashflowMonth['income']>;
type Spending = NonNullable<CashflowMonth['spending']>;
type SalaryRecord = Pick<
  SalaryData,
  'id' | 'salary' | 'bonus' | 'lines' | 'oneTime' | 'total'
>;

const shape = cashflowViewSchema.shape;

function round2(value: number): number {
  // `|| 0` turns -0 into 0, which JSON cannot tell apart anyway.
  return Math.round(value * 100) / 100 || 0;
}

function shiftMonth(month: string, delta: number): string {
  const [year, number] = month.split('-').map(Number);
  const index = year * 12 + number - 1 + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The full calendar months before `currentMonth`, oldest first. */
export function cashflowWindow(currentMonth: string): string[] {
  return Array.from({ length: CASHFLOW_MONTHS }, (_, index) =>
    shiftMonth(currentMonth, index - CASHFLOW_MONTHS)
  );
}

/**
 * Employee CPF attributable to `month`: the year's recorded estimate up to and including the
 * month, minus the same up to the month before, so the annual AW ceiling and per-employer OW
 * ceilings apply as they do for the whole year. Null when either estimate is unknown or the
 * difference is negative (a later month's wages lowered an earlier bonus's AW allowance).
 */
export function monthlyEmployeeCpf(
  records: readonly SalaryRecord[],
  month: string
): number | null {
  const year = Number(month.slice(0, 4));
  const yearRecords = records.filter(
    (r) => r.id.slice(0, 4) === month.slice(0, 4)
  );
  const upTo = estimateRecordedCpf(
    yearRecords.filter((r) => r.id <= month),
    year
  );
  const before = estimateRecordedCpf(
    yearRecords.filter((r) => r.id < month),
    year
  );
  if (upTo === null || before === null) return null;
  const increment = upTo - before;
  return increment >= 0 ? increment : null;
}

export function buildIncome(
  records: readonly SalaryRecord[],
  month: string
): Income | null {
  const record = records.find((r) => r.id === month);
  if (!record) return null;
  const cpf = monthlyEmployeeCpf(records, month);
  if (cpf === null) return null;
  const income = {
    gross: round2(record.total),
    one_time: round2(record.oneTime),
    cpf_employee: cpf,
    net: round2(record.total - cpf),
  };
  return shape.months.unwrap().element.shape.income.safeParse(income).success
    ? income
    : null;
}

/** Signed personal cents per month and category, as the expenses chart counts them. */
function spendingCents(expenses: readonly ExpenseData[]) {
  const months = new Map<string, Map<ExpenseType, number>>();
  let first: string | null = null;
  for (const expense of expenses) {
    if (!isSpendingRecord(expense)) continue;
    const key = expense.date.slice(0, 7);
    if (first === null || key < first) first = key;
    const types = months.get(key) ?? new Map<ExpenseType, number>();
    types.set(
      expense.type,
      (types.get(expense.type) ?? 0) + Math.round(ledgerEffect(expense) * 100)
    );
    months.set(key, types);
  }
  return { months, first };
}

export function buildSpending(
  cents: ReturnType<typeof spendingCents>,
  month: string
): Spending | null {
  // Before the first spending record ever the month is unknown; after it, a quiet month is 0.
  if (cents.first === null || month < cents.first) return null;
  const types = cents.months.get(month);
  const byCategory = Object.fromEntries(
    EXPENSE_TYPES.map((type) => [type, (types?.get(type) ?? 0) / 100])
  ) as Spending['by_category'];
  const totalCents = EXPENSE_TYPES.filter(isCountedInExpenseTotals).reduce(
    (sum, type) => sum + (types?.get(type) ?? 0),
    0
  );
  return {
    total: totalCents / 100,
    insurance: byCategory.insurance,
    by_category: byCategory,
  };
}

function savingsRate(
  net: number,
  spending: number,
  insurance: number
): number | undefined {
  if (!(net > 0)) return undefined;
  const rate = round2(((net - spending - insurance) / net) * 100);
  const parsed = shape.months
    .unwrap()
    .element.shape.savings_rate_pct.safeParse(rate);
  return parsed.success ? rate : undefined;
}

function buildTotals(months: readonly CashflowMonth[]) {
  const counted = months.filter((m) => m.income && m.spending);
  if (counted.length === 0) return null;
  const incomeNet = round2(counted.reduce((s, m) => s + m.income!.net, 0));
  const spending = round2(counted.reduce((s, m) => s + m.spending!.total, 0));
  const insurance = round2(
    counted.reduce((s, m) => s + m.spending!.insurance, 0)
  );
  const rate = savingsRate(incomeNet, spending, insurance);
  return {
    income_net: incomeNet,
    spending,
    insurance,
    ...(rate !== undefined ? { savings_rate_pct: rate } : {}),
    months_counted: counted.length,
  };
}

function buildTrend(expenses: ExpenseData[], now: Date) {
  const recentAvg = calcRecentAvgExpense(expenses, now, 12);
  if (recentAvg.monthsUsed === 0) return null;
  const recentShort = calcRecentAvgExpense(
    expenses,
    now,
    EXPENSE_TREND_WINDOW_MONTHS
  );
  const drift = computeExpenseDriftPct({
    override: null,
    recentAvg,
    recentShort,
  });
  return {
    avg_12m: round2(recentAvg.average),
    months_12m: recentAvg.monthsUsed,
    avg_3m: round2(recentShort.average),
    months_3m: recentShort.monthsUsed,
    ...(drift !== null ? { drift_pct: round2(drift) } : {}),
  };
}

function buildAnomalies(
  expenses: readonly ExpenseData[],
  currentMonth: string
) {
  const month = shiftMonth(currentMonth, -1);
  const review = buildExpenseAnomalyReview(expenses, month, currentMonth);
  if (review.status !== 'ready') return null;
  return {
    month,
    categories: review.suggestions.map((s) => ({
      category: s.category,
      amount: s.selectedTotalCents / 100,
      baseline_median: s.baselineMedianCents / 100,
      excess: s.excessCents / 100,
    })),
  };
}

/**
 * Templates that apply this month. Confirmed occurrences are already ledger expenses, so these
 * describe what is fixed and are never added to spending. Null when there are too many to list.
 */
export function buildCommitments(
  book: RecurringBook | null,
  currentMonth: string,
  today: string
): CashflowView['commitments'] | null {
  const templates = book?.payload.templates ?? [];
  const commitments = templates.flatMap((template) => {
    const definition = template.definition;
    if (
      template.archived ||
      !definition.enabled ||
      currentMonth < definition.startMonth ||
      (definition.endMonth !== null && currentMonth > definition.endMonth)
    )
      return [];
    const state = occurrenceState(template, currentMonth, today);
    if (state === 'inactive') return [];
    return [
      {
        name: definition.name.slice(0, 80),
        category: definition.category,
        monthly: definition.cents / 100,
        preferred_day: definition.preferredDay,
        start_month: definition.startMonth,
        end_month: definition.endMonth,
        this_month: state,
      },
    ];
  });
  return commitments.length > CASHFLOW_MAX_COMMITMENTS ? null : commitments;
}

/** Unsettled split shares others owe the owner; names are not published. */
export function buildOwedToMe(expenses: ExpenseData[], now: Date): number {
  const owed = buildPersonGroups(expenses, now).reduce(
    (sum, group) => sum + group.totalOwed,
    0
  );
  return Math.max(0, round2(owed));
}

/** The owner's share of household budgets and goals, before personal savings offset them. */
export function buildHousehold(
  input: HouseholdPlanInput,
  now: Date
): CashflowView['household'] | null {
  if (input.state !== 'ready') return null;
  const plan = computeHouseholdPlan(input, { surplus: 0, now });
  return {
    budgets_monthly: Math.max(0, round2(plan.budgetsMonthly)),
    goals_monthly: Math.max(0, round2(plan.goalsMonthly)),
  };
}

export interface CashflowInputs {
  now: Date;
  /** Undefined while loading or after a failed read. */
  salary?: readonly SalaryRecord[];
  /** Undefined while loading or after a failed read. */
  expenses?: readonly ExpenseData[];
  /** Undefined while loading or after a failed read; null when no rulebook exists yet. */
  rulebook?: RecurringBook | null;
  /** Undefined while loading or after a failed read. */
  household?: HouseholdPlanInput;
}

function keep<K extends keyof typeof shape>(
  key: K,
  value: unknown
): Partial<Record<K, unknown>> {
  if (value === null || value === undefined) return {};
  return shape[key].safeParse(value).success
    ? ({ [key]: value } as Record<K, unknown>)
    : {};
}

function plaintextBytes(view: CashflowView): number {
  return new TextEncoder().encode(JSON.stringify(view)).length;
}

/**
 * Builds the `cashflow` view over the 12 full Singapore months before today. Each key is
 * checked on its own, so one bad input leaves only its key out. Returns null until at least
 * one key is known, so an empty view never replaces a complete one.
 */
export function buildCashflowView(input: CashflowInputs): CashflowView | null {
  const { now } = input;
  const asOf = singaporeToday(now);
  const currentMonth = asOf.slice(0, 7);
  const window = cashflowWindow(currentMonth);

  // Invalid history must not look like valid spending, so every ledger-derived key needs
  // the same validation the expenses chart applies.
  const expenses =
    input.expenses && buildExpenseChart([...input.expenses], now) !== null
      ? [...input.expenses]
      : null;
  const cents = expenses ? spendingCents(expenses) : null;

  const months: CashflowMonth[] = window.map((month) => {
    const income = input.salary ? buildIncome(input.salary, month) : null;
    const spending = cents ? buildSpending(cents, month) : null;
    const rate =
      income && spending
        ? savingsRate(income.net, spending.total, spending.insurance)
        : undefined;
    return {
      month,
      ...(income ? { income } : {}),
      ...(spending ? { spending } : {}),
      ...(rate !== undefined ? { savings_rate_pct: rate } : {}),
    };
  });
  const anyMonth = months.some((m) => m.income || m.spending);

  const view = {
    v: 1 as const,
    as_of: asOf,
    ...keep('months', anyMonth ? months : null),
    ...keep('totals_12m', anyMonth ? buildTotals(months) : null),
    ...keep('trend', expenses ? buildTrend(expenses, now) : null),
    ...keep(
      'anomalies',
      expenses ? buildAnomalies(expenses, currentMonth) : null
    ),
    ...keep(
      'commitments',
      input.rulebook !== undefined
        ? buildCommitments(input.rulebook, currentMonth, asOf)
        : null
    ),
    ...keep('owed_to_me', expenses ? buildOwedToMe(expenses, now) : null),
    ...keep(
      'household',
      input.household ? buildHousehold(input.household, now) : null
    ),
  };
  if (Object.keys(view).length === 2) return null;
  const parsed = cashflowViewSchema.safeParse(view);
  if (!parsed.success) return null;
  if (plaintextBytes(parsed.data) <= CASHFLOW_MAX_PLAINTEXT_BYTES)
    return parsed.data;
  // Commitments are the only key whose size the owner controls; drop them before giving up.
  const rest: CashflowView = { ...parsed.data };
  delete rest.commitments;
  if (Object.keys(rest).length === 2) return null;
  return plaintextBytes(rest) <= CASHFLOW_MAX_PLAINTEXT_BYTES ? rest : null;
}
