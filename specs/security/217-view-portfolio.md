---
id: '217'
slug: view-portfolio
area: security
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-12
approved: 2026-12-12 # Clarence, in conversation: "approved 216-218, go with your suggestions"
shipped: 2026-12-13
impl_pr: https://github.com/cljiahao/fynfo/pull/112
supersedes:
depends_on: '215'
constitution_satisfies:
  - '§1.2'
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§5.1'
  - '§5.2'
  - '§6.3'
constitution_overrides: []
---

# Spec 217: The `portfolio` sealed view

## Problem

Atlas sees `holdings` in the summary as ticker, market and share count only (spec 207,
`toPublishedHoldings`). It cannot tell whether a position is up or down, how large it is against
the rest, how concentrated the book is, or how much the dividends pay. To advise on a buy or sell
it asks the owner for numbers the equity page already shows (`portfolio-summary.tsx`).

Depends on spec 215 shipping (views table, route, RPCs, registry, publisher, "Add preset scopes").

## Constitution check

- Satisfies: `§2.1` (sealed per caller in an unlocked session; prices are fetched by the existing
  `fetchStockPrices` server action, never by `/api/v1/*`), `§2.2` (no new route), `§2.3` (215's
  publish action: identity, then vault), `§5.1` (no new key material), `§5.2` (no new table),
  `§6.3` (additive migration), `§1.2` (figures and returns only; fynfo still makes no
  recommendation).
- Overrides: none.
- **Lifts a prior rule, for one scope only.** Spec 204 put "portfolio totals, CSPX or holdings
  data in the API" out of scope, spec 207 published share counts but no cost or value, and 215
  kept "no portfolio value or cost". This spec publishes cost basis, market value and P&L, but
  only to a caller the owner grants `view:portfolio:read`. The summary is unchanged and still
  carries no cost or value, so Ballast learns nothing new. Owner approval of this spec is the
  approval of that lift (Q1).

## Solution shape

### A. Plaintext

```
{ v: 1, as_of: YYYY-MM-DD,
  fx?:         { usd_sgd, fetched_at },
  prices?:     { oldest_quote_at?, complete: bool },
  positions?:  [{ ticker, market: 'SG'|'US', currency: 'SGD'|'USD', shares,
                  avg_cost, cost, price?, quote_at?, value?, unrealised?,
                  weight_pct?, dividends_12m_sgd?, yield_on_cost_pct? }],
  markets?:    { sg?: Market, us?: Market },
  totals_sgd?: { cost, value, unrealised },
  allocation?: { by_market_pct: { sg, us }, by_class?: { as_of: YYYY-MM,
                 stocks, etf, non_equity, crypto } },
  concentration?: { largest_ticker, largest_pct, top5_pct },
  dividends?:  { ttm_sgd, prior_ttm_sgd, change_pct?, avg_monthly_sgd,
                 forward_sgd, coverage_pct?, monthly_expenses_sgd? } }
Market = { cost, value?, unrealised?, realised, mwr_pct? }   // native currency
```

Every key is optional and absent means "unknown", never zero. Money is `-MAX_MONEY..MAX_MONEY`
(`publish-payload.ts`), `shares` as in `holdingSchema`, percentages finite and bounded
(`-100..10000`). `ticker` uses `toPublishedHoldings`' convention (SGX code for SG), so it lines
up with the summary's `holdings`; a name and its code are merged into one position the same way.

- **Positions and cost**: `computeHoldings(trades)` (`equity/lib/holdings.ts`); `avg_cost` is
  `avgBuyPrice` (average cost including buy fees), `cost = avg_cost × shares`, per-market totals
  from `investedBasis`. Native currency per `nativeCurrency(market)`.
- **Prices**: `useStockPrices(tickers, holdingMarkets(holdings))` → `fetchStockPrices` in
  `equity/actions/price-actions.ts`, Yahoo Finance chart endpoint, cached 300 s, quote time from
  `regularMarketTime` (`asOf`). `price` comes from `holdingPrice`, which rejects a quote in the
  wrong currency. A position without a usable quote keeps `cost` but omits `price`, `value`,
  `unrealised` and `weight_pct`. `prices.complete` is false whenever any position lacks a quote;
  `oldest_quote_at` is the oldest provider time, as the equity page shows it. Quotes are
  delayed; staleness is reported, never hidden, and Atlas must read `quote_at`.
- **Market value and unrealised P&L**: `marketValue(rows, prices)` per market, exactly as
  `PortfolioSummary`; `value` absent for a market if any of its quotes is missing, so a partial
  total never looks complete.
- **MWR**: `verifiedIRR(buildCashFlows(trades, rows, prices, market))` from `equity/lib/mwr.ts`,
  per market in native currency, annualised percent; absent when `verifiedIRR` returns `null`
  or the market's value is unknown. Like the equity page, it excludes dividends and FX moves;
  no combined SGD MWR is published, because mixing currencies in one IRR is not something
  fynfo computes today.
- **Realised P&L** (new): no function exists. A new pure `realisedPnl(trades)` in
  `equity/lib/holdings.ts` replays the same ordered average-cost walk as `computeHoldings`
  (proceeds minus sell fees minus the proportional cost removed) and returns per-market,
  lifetime, native-currency totals. A test asserts that for every trade list, cost still held
  plus cost sold equals total bought, so the two walks cannot drift.
- **FX**: `useExchangeRate('USD', 'SGD')` → `fetchExchangeRate` (Yahoo `USDSGD=X`, spot, one
  rate), checked with `validExchangeRate`. Used only for `totals_sgd`, `weight_pct`, allocation,
  concentration and dividend SGD figures (`toSGD`). No FX → those keys absent; native per-market
  figures still published. All USD dividends convert at today's spot rate, as the dividends tab
  already does; this is stated in the docs.
- **Allocation**: `by_market_pct` from the SGD-converted values. `by_class` is the latest
  snapshot's `INVESTMENT_CATEGORIES` via `sumByCategory` (owner-entered, dated by the snapshot
  month), because trades carry no asset class; it is labelled as snapshot data and never mixed
  with live values. Bonds, savings and pension are not in it (planning and networth cover them).
- **Concentration** (new, trivial): largest position and the top 5 as a percent of
  `totals_sgd.value`; absent unless every position has a value.
- **Dividends**: `useDividends()` with `dividendSummary` (`trailing12m`),
  `trailingTwelveMonthChange`, `averageMonthlyTTM`, `forwardEstimate` and per-ticker
  `topTickerShares(…, limit = positions)` for `dividends_12m_sgd` and `yield_on_cost_pct`
  (`equity/lib/dividend-breakdown.ts`, `dividend-metrics.ts`). Coverage is
  `computeDividendCoverage({ ttmMonthlyAvg, monthlyExpenses })`
  (`assets/lib/dividend-coverage.ts`) with `monthlyExpenses` =
  `override ?? round(calcRecentAvgExpense(expenses, now, 12).average)`, the same expense figure
  `derivePersonalSurplus` uses for the summary; that figure is published beside it. The freedom
  card instead divides by planner living cost (expenses + buffer + household budgets), which the
  publisher cannot rebuild without the planner component (Q3).
- **Size**: at most `MAX_PRICE_TICKERS` (100) positions, about 300 bytes each worst case, plus
  fixed keys: under 40 KB plaintext, inside the 65,536-character `sealed` CHECK. More than 100
  positions omits `positions` and `concentration` but keeps market totals. Tested.

### B. Files

- `src/lib/api-v1/views.ts` gains `'portfolio'`; its strict plaintext schema goes in `src/lib/api-v1/view-schemas.ts` (where 215 put the registry and `planning`).
- `src/features/investment-api/lib/view-portfolio.ts` (new): pure `buildPortfolioView(inputs)`.
- `src/features/equity/lib/holdings.ts`: new `realisedPnl`; barrel exports for it,
  `buildCashFlows`, `verifiedIRR`, `nativeCurrency`, `trailingTwelveMonthChange`,
  `forwardEstimate`, `topTickerShares`, `toSGD`. No behaviour change to existing functions.
- `src/features/assets/index.ts`: export `computeDividendCoverage`, `INVESTMENT_CATEGORIES`.
- `use-publish-on-unlock.ts`: build `portfolio` once trades, dividends, prices and FX settle
  (a failed price or FX read publishes the view with those keys absent, not nothing). Dedup key
  leaves out prices, so 5-minute quote polling (`useStockPrices`) does not republish every tick:
  the view republishes when the `day` key rolls over or trades or dividends change (Q4).
- `actions/publish-views.ts` accepts `portfolio?`; `callers-schemas.ts`: `atlas` gains
  `view:portfolio:read`; `invest-api-rpc.ts`: `SCOPE` gains it.
- Migration `20261212000217_invest_view_portfolio.sql`: recreate `invest_views_view_check` with
  every view shipped so far plus `'portfolio'`; add `view:portfolio:read` to both scope CHECKs,
  `invest_api_create_caller` and `invest_api_add_caller_scopes`. No RPC body change.
- Docs: `docs/api/v1.md` documents the shape, the price source and delay, the spot-FX rule,
  native-currency MWR, and that `by_class` is snapshot data.

## Out of scope

- Changing the summary's `holdings`, `computeHoldings` semantics, MWR maths or the price source.
- Historical FX, FX-adjusted or dividend-inclusive returns, time-weighted return, benchmarks.
- Positions outside the trade log (snapshot-only assets, CPF, SRS investments, bonds).
- Per-trade or per-lot detail, broker names, tax lots; realised P&L by year.
- Any buy/sell signal from fynfo (`§1.2`).

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [ ] Builder tests: per-market cost, value, unrealised and MWR equal what `PortfolioSummary`
      computes for the same trades and prices; one missing quote drops that market's `value`
      and sets `complete: false`; no FX drops every SGD key but keeps native figures; a
      wrong-currency quote is treated as missing; tickers match `toPublishedHoldings`.
- [ ] `realisedPnl` tests: partial and full sells, sell fees, fractional residue, same-day buy
      and sell order; cost-conservation invariant against `computeHoldings`.
- [ ] Dividend figures equal `dividendSummary`/`trailingTwelveMonthChange`/`forwardEstimate`;
      coverage equals `computeDividendCoverage` with the summary's expense figure.
- [ ] Schema strictness and bounds; 100-position worst case seals to ≤ 65,536 characters;
      101 positions omits `positions`.
- [ ] Migration and route tests as in 216 for `portfolio` / `view:portfolio:read`; the
      summary plaintext is byte-for-byte unchanged for the same inputs.
- [ ] Manual: the opened view matches the equity page's cards and dividends tab.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: a stolen Atlas key reveals the full equity book with cost and value until
  revoked. This is the largest widening so far; Ballast is unaffected.
- **Stale or wrong prices**: Yahoo quotes can be delayed or missing; absent-not-zero and
  `quote_at` keep that visible. A wrong advice risk sits with the caller reading stale data.
- **Reversibility**: code is a git revert; the migration only widens CHECKs and lists.
- **Backout plan**: revert the impl PR; re-register Atlas to withdraw the scope.

## Open questions

Resolved 2026-12-12 by Clarence ("approved 216-218, go with your suggestions"):

- [x] Q1: Lift the 204/207/215 "no cost or value" rule for callers granted
      `view:portfolio:read` only? — A: yes, scoped to view:portfolio:read only.
- [x] Q2: Publish realised P&L (needs the new `realisedPnl`), or leave it for a later spec? — A: yes, lifetime realised P&L per market.
- [x] Q3: Dividend coverage against measured spending (the summary's figure) rather than the
      freedom card's planner living cost? — A: measured spending (the summary's figure).
- [x] Q4: Republish cadence for prices: daily plus on trade/dividend change? — A: daily, plus whenever trades or dividends change.
- [x] Q5: Approve the migration under AGENTS.md §5? — A: yes.
