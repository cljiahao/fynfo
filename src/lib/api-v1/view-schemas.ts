import { z } from 'zod';

// Plaintext schemas of the sealed views, shared by the publisher and the published
// JSON schemas in docs/api/v1.

export const PLANNING_MAX_MONEY = 1_000_000_000;
/** More goals than this omit the key rather than publishing a partial list. */
export const PLANNING_MAX_GOALS = 50;

const money = z.number().min(0).max(PLANNING_MAX_MONEY);
const months = z.number().min(0).max(120);

const cpfSchema = z.strictObject({
  oa: money,
  sa: money,
  ma: money,
  ra: money,
  srs: money,
  as_of: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});

const reservesSchema = z.strictObject({
  emergency_target: money,
  emergency_months: months,
  war_chest_target: money,
  war_chest_months: months,
  savings: money,
  bonds: money,
});

const goalSchema = z.strictObject({
  name: z.string().min(1).max(80),
  target: money,
  contributed: money,
  remaining: money,
  own_share: z.number().min(0).max(1),
  target_date: z.iso.date().nullable(),
});

/** The `planning` view's plaintext; every key but `v` and `as_of` is optional and absent means unknown. */
export const planningViewSchema = z.strictObject({
  v: z.literal(1),
  as_of: z.iso.date(),
  cpf: cpfSchema.optional(),
  reserves: reservesSchema.optional(),
  goals: z.array(goalSchema).max(PLANNING_MAX_GOALS).optional(),
  birth_year: z.number().int().min(1900).max(2100).optional(),
});

export type PlanningView = z.infer<typeof planningViewSchema>;

/** The ledger's expense categories, in the order the expenses page lists them. */
export const CASHFLOW_CATEGORIES = [
  'bills',
  'charity',
  'electronics',
  'entertainment',
  'food_drink',
  'gift',
  'groceries',
  'health',
  'insurance',
  'other',
  'shopping',
  'subscriptions',
  'transport',
  'travel',
] as const;

export type CashflowCategory = (typeof CASHFLOW_CATEGORIES)[number];

export const CASHFLOW_MONTHS = 12;
export const CASHFLOW_MAX_COMMITMENTS = 50;
/** Sealing roughly doubles the size, so this keeps the sealed text under its 65,536 limit. */
export const CASHFLOW_MAX_PLAINTEXT_BYTES = 32_000;
export const CASHFLOW_MAX_PCT = 1_000_000;

const signedMoney = z.number().min(-PLANNING_MAX_MONEY).max(PLANNING_MAX_MONEY);
const pct = z.number().min(-CASHFLOW_MAX_PCT).max(CASHFLOW_MAX_PCT);
const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const category = z.enum(CASHFLOW_CATEGORIES);

const byCategorySchema = z.strictObject(
  Object.fromEntries(
    CASHFLOW_CATEGORIES.map((name) => [name, signedMoney])
  ) as Record<CashflowCategory, typeof signedMoney>
);

const cashflowMonthSchema = z.strictObject({
  month: yearMonth,
  income: z
    .strictObject({
      gross: money,
      one_time: money,
      cpf_employee: money,
      net: money,
    })
    .optional(),
  spending: z
    .strictObject({
      total: signedMoney,
      insurance: signedMoney,
      by_category: byCategorySchema,
    })
    .optional(),
  savings_rate_pct: pct.optional(),
});

const commitmentSchema = z.strictObject({
  name: z.string().min(1).max(80),
  category,
  monthly: money,
  preferred_day: z.number().int().min(1).max(31),
  start_month: yearMonth,
  end_month: yearMonth.nullable(),
  this_month: z.enum(['confirmed', 'skipped', 'planned', 'due']),
});

/** The `cashflow` view's plaintext; every key but `v` and `as_of` is optional and absent means unknown. */
export const cashflowViewSchema = z.strictObject({
  v: z.literal(1),
  as_of: z.iso.date(),
  months: z.array(cashflowMonthSchema).length(CASHFLOW_MONTHS).optional(),
  totals_12m: z
    .strictObject({
      income_net: money,
      spending: signedMoney,
      insurance: signedMoney,
      savings_rate_pct: pct.optional(),
      months_counted: z.number().int().min(1).max(CASHFLOW_MONTHS),
    })
    .optional(),
  trend: z
    .strictObject({
      avg_12m: signedMoney,
      months_12m: z.number().int().min(1).max(CASHFLOW_MONTHS),
      avg_3m: signedMoney,
      months_3m: z.number().int().min(0).max(3),
      drift_pct: pct.optional(),
    })
    .optional(),
  anomalies: z
    .strictObject({
      month: yearMonth,
      categories: z
        .array(
          z.strictObject({
            category,
            amount: money,
            baseline_median: money,
            excess: money,
          })
        )
        .max(CASHFLOW_CATEGORIES.length),
    })
    .optional(),
  commitments: z
    .array(commitmentSchema)
    .max(CASHFLOW_MAX_COMMITMENTS)
    .optional(),
  owed_to_me: money.optional(),
  household: z
    .strictObject({ budgets_monthly: money, goals_monthly: money })
    .optional(),
});

export type CashflowView = z.infer<typeof cashflowViewSchema>;

/** More positions than this omit `positions` and `concentration`; market totals stay. */
export const PORTFOLIO_MAX_POSITIONS = 100;
/** The same plaintext budget as the cashflow view, under the 65,536-character sealed limit. */
export const PORTFOLIO_MAX_PLAINTEXT_BYTES = 32_000;
export const PORTFOLIO_MIN_PCT = -100;
export const PORTFOLIO_MAX_PCT = 10_000;

const portfolioPct = z.number().min(PORTFOLIO_MIN_PCT).max(PORTFOLIO_MAX_PCT);
const share = z.number().min(0).max(100);
const isoInstant = z.iso.datetime({ offset: true });

const portfolioPositionSchema = z.strictObject({
  ticker: z.string().min(1).max(20),
  market: z.enum(['SG', 'US']),
  currency: z.enum(['SGD', 'USD']),
  shares: z.number().positive().finite(),
  avg_cost: money,
  cost: money,
  price: money.optional(),
  quote_at: isoInstant.optional(),
  value: money.optional(),
  unrealised: signedMoney.optional(),
  weight_pct: share.optional(),
  dividends_12m_sgd: money.optional(),
  yield_on_cost_pct: portfolioPct.optional(),
});

/** One market's figures in its own currency (SGD for SG, USD for US). */
const portfolioMarketSchema = z.strictObject({
  cost: money,
  value: money.optional(),
  unrealised: signedMoney.optional(),
  realised: signedMoney,
  mwr_pct: portfolioPct.optional(),
});

/** The `portfolio` view's plaintext; every key but `v` and `as_of` is optional and absent means unknown. */
export const portfolioViewSchema = z.strictObject({
  v: z.literal(1),
  as_of: z.iso.date(),
  fx: z
    .strictObject({
      usd_sgd: z.number().positive().max(1_000),
      fetched_at: isoInstant,
    })
    .optional(),
  prices: z
    .strictObject({
      oldest_quote_at: isoInstant.optional(),
      complete: z.boolean(),
    })
    .optional(),
  positions: z
    .array(portfolioPositionSchema)
    .max(PORTFOLIO_MAX_POSITIONS)
    .optional(),
  markets: z
    .strictObject({
      sg: portfolioMarketSchema.optional(),
      us: portfolioMarketSchema.optional(),
    })
    .optional(),
  totals_sgd: z
    .strictObject({ cost: money, value: money, unrealised: signedMoney })
    .optional(),
  allocation: z
    .strictObject({
      by_market_pct: z.strictObject({ sg: share, us: share }).optional(),
      by_class: z
        .strictObject({
          as_of: yearMonth,
          stocks: signedMoney,
          etf: signedMoney,
          non_equity: signedMoney,
          crypto: signedMoney,
        })
        .optional(),
    })
    .optional(),
  concentration: z
    .strictObject({
      largest_ticker: z.string().min(1).max(20),
      largest_pct: share,
      top5_pct: share,
    })
    .optional(),
  dividends: z
    .strictObject({
      ttm_sgd: money,
      prior_ttm_sgd: money,
      change_pct: portfolioPct.optional(),
      avg_monthly_sgd: money,
      forward_sgd: money,
      coverage_pct: portfolioPct.optional(),
      monthly_expenses_sgd: money.optional(),
    })
    .optional(),
});

export type PortfolioView = z.infer<typeof portfolioViewSchema>;

/** The salary page's relief catalogue has seven entries; one item each at most. */
export const TAX_MAX_RELIEF_ITEMS = 7;

const ratePct = z.number().min(0).max(100);

const taxSummarySchema = z.strictObject({
  gross: money,
  cpf_employee: money,
  reliefs_auto: money,
  reliefs_claimed: money,
  reliefs_allowed: money,
  chargeable: money,
  tax: money,
  effective_rate_pct: ratePct,
  marginal_rate_pct: ratePct,
});

const reliefRoomSchema = z.strictObject({
  room: money,
  tax_saved_if_filled: money,
});

/**
 * The `tax` view's plaintext: fynfo's estimate of the owner's Singapore resident income tax
 * from owner-entered data, not tax advice. Every key but `v`, `as_of`, `income_year`, `ya` and
 * `estimate` is optional and absent means unknown.
 */
export const taxViewSchema = z.strictObject({
  v: z.literal(1),
  as_of: z.iso.date(),
  income_year: z.number().int().min(2000).max(2100),
  ya: z.number().int().min(2001).max(2101),
  estimate: z.literal(true),
  deadline: z
    .strictObject({
      date: z.iso.date(),
      days_left: z.number().int().min(0).max(365),
    })
    .optional(),
  profile: z
    .strictObject({
      resident: z.boolean(),
      nsman: z.boolean(),
      age: z.number().int().min(0).max(150).optional(),
    })
    .optional(),
  income_ytd: z
    .strictObject({
      months_recorded: z.number().int().min(0).max(12),
      salary: money,
      bonus: money,
      one_time: money,
      cpf_employee: money.optional(),
    })
    .optional(),
  ytd: taxSummarySchema.optional(),
  projected: taxSummarySchema.optional(),
  reliefs: z
    .strictObject({
      cap_total: money,
      cap_room: money.optional(),
      items: z
        .array(
          z.strictObject({
            key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
            label: z.string().min(1).max(80),
            claimed: money,
            cap: money.optional(),
            room: money.optional(),
          })
        )
        .max(TAX_MAX_RELIEF_ITEMS),
    })
    .optional(),
  relief_value: z
    .strictObject({
      per_dollar_pct: ratePct,
      srs: reliefRoomSchema.optional(),
      cpf_top_up: reliefRoomSchema.optional(),
    })
    .optional(),
});

export type TaxView = z.infer<typeof taxViewSchema>;
