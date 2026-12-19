---
id: '222'
slug: product-simplification
area: feature
status: draft # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-19
approved: # YYYY-MM-DD, set on approval
shipped: # YYYY-MM-DD, set on impl merge
impl_pr: # link to impl PR, set on shipped
supersedes: # spec id, if applicable
constitution_satisfies:
  - '§1.1'
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.4'
  - '§2.6'
  - '§2.7'
  - '§3.1'
  - '§3.2'
  - '§3.4'
  - '§4.1'
  - '§5.1'
constitution_overrides: # SOFT only; HARD requires governance/ spec first
  - section: '§2.5'
    reason: 'Settings and the tab-less Home stay client components where they already are (TanStack Query hooks); no new client boundary beyond what the moved components already carry.'
---

# Spec 222: Product simplification (information architecture and per-page cuts)

## Problem

Fynfo has grown feature by feature into seven top-level nav items, an avatar menu with Profile, API callers and FAQ, and about 20 tabs and sub-views. A new user cannot tell where to start or where a number lives. The same data shows in several places: investments in Assets, Equity, the dashboard Investments tab and `/dashboard/investments`; dividends in Equity and the dashboard; snapshot entry at `/dashboard/entry` and in Assets; salary and savings figures feed the dashboard planner, the Assets planner and the Household overview. Expenses can be added three ways (quick add, capture page, PDF import) with no single front door. Settings are scattered over six places (recurring, card map, planner settings sheet, freedom assumptions, tax reliefs dialog, household member name) plus Profile and API callers.

Goal: a first-time user thinks "this is super easy and simple, and looks clean". Concretely: four nav items, one Add control per page, no page with more than one row of tabs, one Settings page, and every old URL still works.

This is an umbrella spec. It decides keep / merge / move / cut for every page and element, defines the target IA, and schedules child slices 222a to 222f. Each slice lands as its own commit batch.

## Constitution check

- Satisfies: `§1.1` (single-user wealth dashboard; household stays optional), `§2.1`/`§5.1` (no change to encryption, PIN or DEK behavior), `§2.2`/`§2.3` (no new mutation surface; moved UI keeps calling the same server actions), `§2.4` (pages compose features, no page-level fetching), `§2.6`/`§2.7` (barrel and named exports; moved components re-exported through their feature barrel), `§3.1`/`§3.2` (no new dependency), `§3.4` (file naming), `§4.1` (gates per slice).
- Overrides: `§2.5` SOFT, see frontmatter. No `HARD` rule is touched, so no `governance/` spec is needed.
- Builds on spec 220 shared primitives (`PageHeader`, `SectionHeader`, `PageViews`, `QueryContent`, stat cards in `src/components/widgets`); this spec adds no parallel primitives.
- Dependency: spec 221 (capture improvements, approved, in flight) owns the capture files. Slice 222e runs after it ships.

## Current-state inventory and decisions

K keep, M merge into target, V move to target, X cut. Targets use the new IA names below.

### Navigation and shell

| Page / area                                  | Element                                                                      | Decision | Target                                             | Reason                                                       |
| -------------------------------------------- | ---------------------------------------------------------------------------- | -------- | -------------------------------------------------- | ------------------------------------------------------------ |
| Navbar (`dashboard-navbar.tsx:25-31`)        | 7 items: Dashboard, Assets, Salary, Equity, Expenses, Household, Investments | M        | Home, Spending, Wealth, Income (+ Household later) | Seven peers hide the hierarchy; four match how people think. |
| Navbar                                       | RecordSearch                                                                 | K        | Navbar                                             | Fastest path once data exists.                               |
| Navbar                                       | Mobile menu sheet                                                            | K        | Navbar                                             | Shrinks with the item count.                                 |
| Avatar menu (`user-menu-dropdown.tsx:63-77`) | Profile                                                                      | M        | Settings                                           | One home for account and preferences.                        |
| Avatar menu                                  | API callers                                                                  | M        | Settings > Advanced                                | Power-user feature, not for the primary account menu.        |
| Avatar menu                                  | FAQ (`/#faq`)                                                                | V        | Settings > Help link                               | Marketing anchor, rarely needed in-app.                      |
| Avatar menu                                  | Theme toggle, logout                                                         | K        | Avatar menu                                        | Standard expectations.                                       |
| Avatar menu                                  | Settings entry                                                               | K (new)  | `/dashboard/settings`                              | Single entry point.                                          |
| Vault gate, PIN, privacy mask                | -                                                                            | K        | unchanged                                          | Zero-knowledge UX (`§2.1`) is out of scope.                  |

### Dashboard (`/dashboard`) and Entry (`/dashboard/entry`)

| Page / area | Element                                        | Decision | Target                                                  | Reason                                            |
| ----------- | ---------------------------------------------- | -------- | ------------------------------------------------------- | ------------------------------------------------- |
| Dashboard   | Tabs Overview / Investments / Review month     | X        | Home, single scroll                                     | Three tabs hide the core numbers.                 |
| Overview    | LatestRecords (assets, salary, expenses cards) | K        | Home stat cards (net worth, income, month spend)        | Core glance, trimmed to three.                    |
| Overview    | SalaryPlanner                                  | M        | Wealth > Overview "Monthly plan"                        | Allocation planning, not a glance.                |
| Overview    | FreedomCard                                    | K        | Home                                                    | The single motivating number.                     |
| Overview    | FirstRecordPrompt (only when no trades)        | M        | Home onboarding checklist (222f)                        | Checklist covers snapshot, salary, first expense. |
| Investments | InvestmentBreakdown, InvestmentAllocation      | M        | Wealth > Overview "Monthly plan"                        | Duplicates the Assets planner; one planner only.  |
| Investments | DividendSummary                                | M        | Wealth > Dividends                                      | Dividends live in one place.                      |
| Review      | MonthlyReview                                  | M        | Home card "Review last month" (opens a sheet)           | Keep the feature, drop the tab.                   |
| Header      | "Add Snapshot" button                          | M        | Home single Add menu (snapshot, expense, salary, trade) | One Add control instead of one per page.          |
| Entry       | Snapshot form page                             | M        | Dialog on Wealth, opened from Home Add menu             | One record form needs no route; route redirects.  |

### Assets (`/dashboard/assets`) and Equity (`/dashboard/equity`)

| Page / area | Element                                                                                                                                          | Decision | Target                                      | Reason                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------- | -------------------------------------------- |
| Assets      | Tab Overview: SummaryCards, line chart, CategoryBreakdown                                                                                        | M        | Wealth > Overview                           | Becomes the Wealth landing view.             |
| Assets      | Tab Snapshot history (SnapshotTable)                                                                                                             | M        | Wealth > History                            | Same data, clearer name.                     |
| Assets      | Planner pieces (DeployableCash, MarketDeployment, MonthlyInvestmentTable, Planner donut/flow/targets/results, PlanningScenarios, ScenarioDialog) | M        | Wealth > Overview "Monthly plan", collapsed | Keep capability, hide behind one disclosure. |
| Assets      | PlannerSettingsSheet, FreedomAssumptionsForm                                                                                                     | V        | Settings > Planner assumptions              | Settings belong in Settings.                 |
| Assets      | DividendCoverageSection                                                                                                                          | M        | Wealth > Dividends                          | Dividend topic.                              |
| Assets      | Second "Add Snapshot" button                                                                                                                     | X        | Wealth Add menu                             | Duplicate control.                           |
| Equity      | Tab Holdings (PortfolioSummary, HoldingsTable)                                                                                                   | M        | Wealth > Holdings & trades                  | One view for positions and trades.           |
| Equity      | Tab Trade history (TradeTable)                                                                                                                   | M        | Wealth > Holdings & trades, second section  | Not a separate tab.                          |
| Equity      | Tab Dividends (DistributionsSection, charts, scan dialog, DividendTable)                                                                         | M        | Wealth > Dividends                          | Single dividends home.                       |
| Equity      | YieldOnCostTable, DividendBreakdownPanel                                                                                                         | K        | Wealth > Dividends, below the fold          | Useful analysis, not first-view content.     |
| Equity      | "Add Trade", TradeFormDialog                                                                                                                     | K        | Wealth, shown on Holdings & trades          | Kept.                                        |

### Investments (`/dashboard/investments`)

| Page / area | Element          | Decision | Target              | Reason                                                           |
| ----------- | ---------------- | -------- | ------------------- | ---------------------------------------------------------------- |
| Investments | Journal timeline | V        | Settings > Advanced | Not a portfolio view; see "Journal finding".                     |
| Investments | Nav item         | X        | -                   | Name collides with Wealth; nothing user-facing remains under it. |

### Salary (`/dashboard/salary`)

| Page / area | Element                                      | Decision | Target                                  | Reason                                   |
| ----------- | -------------------------------------------- | -------- | --------------------------------------- | ---------------------------------------- |
| Salary      | Tab Records (SalaryTable)                    | M        | Income, main list                       | Primary content.                         |
| Salary      | Tab Trends (SalarySummaryCards, SalaryChart) | M        | Income, chart above the list            | Chart on the same page, not a tab.       |
| Salary      | Tab Tax & CPF (SalarySummary)                | M        | Income, collapsible "Tax & CPF" section | Inline, same page.                       |
| Salary      | TaxReliefsDialog                             | V        | Settings > Tax reliefs                  | Inputs to the tax estimate are settings. |
| Salary      | "Add Record", SalaryFormDialog               | K        | Income                                  | Kept.                                    |

### Expenses (`/dashboard/expenses`, `/capture`)

| Page / area | Element                                               | Decision | Target                                                | Reason                                                         |
| ----------- | ----------------------------------------------------- | -------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| Expenses    | ExpenseEntry tabs Spending / Transactions / Recurring | M        | Spending: Transactions main view, chart + owed on top | One list is the home of expenses.                              |
| Expenses    | ExpenseQuickAdd                                       | K        | Spending "Add expense" menu, "Manual"                 | One front door, three ways in.                                 |
| Expenses    | PDF statement import (import-review)                  | M        | Spending "Add expense" > "Import statement"           | Was a separate affordance; now a menu option.                  |
| Expenses    | Capture page, queue panel, confirm                    | K        | Route unchanged; "Apple Pay" menu option links to it  | Shortcut URL must not change; flow owned by spec 221.          |
| Expenses    | ExpenseChart                                          | K        | Spending header                                       | Month trend at a glance.                                       |
| Expenses    | OwedSummary                                           | K        | Spending, only when someone owes                      | Hide when zero.                                                |
| Expenses    | RecurringReview (tab)                                 | V        | Settings > Spending rules                             | Rules, not daily use; Spending shows a "recurring due" notice. |
| Expenses    | CardMapSettings (page bottom)                         | V        | Settings > Spending rules                             | Setting.                                                       |
| Expenses    | Merchant rules (`features/merchant-rules`)            | V        | Settings > Spending rules                             | Same group.                                                    |
| Expenses    | ExpenseAnomalyReview                                  | K        | Spending, inline banner only when anomalies exist     | Show only when relevant.                                       |

### Household, Profile, Settings, Admin

| Page / area | Element                                             | Decision | Target                                                   | Reason                                          |
| ----------- | --------------------------------------------------- | -------- | -------------------------------------------------------- | ----------------------------------------------- |
| Household   | Nav item                                            | M        | Appears only once a household exists (created or joined) | Most users never use it.                        |
| Household   | HouseholdSetup (create/join)                        | V        | Settings > Household                                     | Discovery in Settings; nav appears once set up. |
| Household   | Overview, goals list, goal detail, `/spending` view | K        | Unchanged routes                                         | Recently redesigned (spec 175); not touched.    |
| Household   | HouseholdLocked state                               | K        | unchanged                                                | Vault UX.                                       |
| Profile     | ProfileForm                                         | M        | Settings > Profile                                       | One page.                                       |
| Profile     | ExportDataCard, backup passphrase dialog            | M        | Settings > Data                                          | Backup and export together.                     |
| Profile     | MemberNameCard                                      | V        | Settings > Household                                     | Household-only setting.                         |
| Settings    | `/settings/api-callers` page, callers list          | V        | Settings > Advanced                                      | Power-user.                                     |
| Admin       | `/dashboard/admin`, `/admin/ocr-dump`               | K        | Unchanged, admin-only, not in nav                        | `ADMIN_EMAILS` gate untouched.                  |

## Proposed IA and route map

Nav: **Home**, **Spending**, **Wealth**, **Income**, and **Household** only when the user has one. Avatar: Settings, theme, logout. Search stays in the navbar.

New routes are canonical. Old routes redirect (server `redirect()` in the old page file, preserving `?view=`), owned by the slice that owns that page.

| Old route                                        | New route                              | Notes                                                                                |
| ------------------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------ |
| `/dashboard`                                     | `/dashboard` (Home)                    | Same URL. `?view=investments` goes to Wealth; `?view=review` opens the review sheet. |
| `/dashboard/entry`                               | `/dashboard/wealth?add=snapshot`       | Opens the snapshot dialog.                                                           |
| `/dashboard/assets`                              | `/dashboard/wealth`                    | `?view=history` maps to History.                                                     |
| `/dashboard/equity`                              | `/dashboard/wealth?view=holdings`      | `?view=trades` maps to holdings; `?view=dividends` stays.                            |
| `/dashboard/investments`                         | `/dashboard/settings?section=advanced` | Journal timeline.                                                                    |
| `/dashboard/salary`                              | `/dashboard/income`                    | `?view=tax` scrolls to Tax & CPF.                                                    |
| `/dashboard/expenses`                            | `/dashboard/spending`                  |                                                                                      |
| `/dashboard/expenses/capture`                    | unchanged                              | Apple Pay Shortcut URL (`PAGE_ROUTES.EXPENSE_CAPTURE`) never moves.                  |
| `/dashboard/profile`                             | `/dashboard/settings`                  |                                                                                      |
| `/dashboard/settings/api-callers`                | `/dashboard/settings?section=advanced` |                                                                                      |
| `/dashboard/household/**`, `/dashboard/admin/**` | unchanged                              |                                                                                      |

`PAGE_ROUTES` gains `WEALTH`, `INCOME`, `SPENDING`, `SETTINGS`; old keys stay until 222f so imports compile throughout.

## Journal finding

`/dashboard/investments` is the read side of the API-callers feature, not a portfolio view. Evidence: `src/app/dashboard/investments/page.tsx:2` imports `getJournalTimeline` and `TimelineList` from `@/features/investment-api`, the same feature that owns `callers-list.tsx` and `actions/journal-keys.ts`. `src/app/api/v1/journal/route.ts:8-33` accepts signed `journal:append:*` events (plan, sell_flag, verdict, decision) from API callers, and `actions/journal-read.ts` decrypts them for the timeline. It holds no holdings data. Decision: it belongs in Settings > Advanced beside API callers. If the owner uses it regularly, see Open questions.

## Target layouts

Mobile first at 375px: single column, no horizontal scroll, tables use their existing stacked rows, at most one `PageViews` row of up to four short labels.

- **Home**: header + one Add menu (Snapshot, Expense, Salary, Trade). Three stat cards (Net worth, This month's spending, Income this month). FreedomCard. "Review last month" card. Onboarding checklist on top until done. No tabs.
- **Spending**: header + Add expense menu (Manual, Import statement, Apple Pay). Month chart, OwedSummary only when non-zero, anomaly banner when relevant, "N recurring due" notice linking to Settings. Transactions table with the existing toolbar.
- **Wealth**: Add menu (Snapshot, Trade). Tabs: Overview (summary cards, net-worth chart, category breakdown, collapsed "Monthly plan"), Holdings & trades, Dividends, History.
- **Income**: header + Add record. Summary cards and salary chart, Records table, collapsible "Tax & CPF". No tabs.
- **Household**: unchanged pages; nav item shown when the household query returns a household.
- **Settings**: section list on desktop, stacked sections on mobile, deep-linkable with `?section=`. Sections: Profile; Spending rules (recurring, card map, merchant rules); Planner assumptions (planner settings, freedom assumptions); Tax reliefs; Household (create/join, member name); Data (export/backup); Advanced (API callers, Journal timeline); Help (FAQ link).

## Onboarding

Home shows a checklist card while any of three are missing: first snapshot, first salary record, first expense. Each row has one button that opens the relevant add dialog and ticks when data exists. The card hides when all are done and can be dismissed earlier (dismissal in `localStorage`, no schema change). Empty states on Wealth, Income and Spending reuse the same prompt for their area. This replaces `FirstRecordPrompt`, follows spec 072's principle of first value from one entry, and does not change the vault/PIN flow.

## What is cut and what stays reachable

- Cut as navigation: the Investments nav item, the `/dashboard/entry` and Profile and API callers pages, all dashboard tabs, the equity and salary tab strips, the Assets/Salary/Equity/Expenses nav labels.
- Cut as duplicate UI: the dashboard Investments tab planner (same numbers live in Wealth), the dashboard DividendSummary, the second "Add Snapshot" button, standalone `FirstRecordPrompt`.
- No data or capability is deleted. Every dialog, planner input, report and setting above stays reachable within two clicks from the new nav or Settings. Old URLs redirect.

## Solution shape

Six ordered slices. Each is shippable and green on its own. File ownership does not overlap; `routes.ts` and the navbar are append-only for later slices.

| Slice                                | Scope                                                                                                                                                                              | Files owned                                                                                                                                                                                                                                                                              |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 222a Settings + avatar               | New Settings page with all sections; avatar menu becomes Settings / theme / logout; profile, api-callers and investments routes redirect. Components are re-hosted, not rewritten. | `src/app/dashboard/settings/**`, `src/app/dashboard/profile/page.tsx`, `src/app/dashboard/investments/page.tsx`, `src/components/layout/user-menu-dropdown.tsx`, `src/lib/constants/routes.ts` (adds `SETTINGS`), `src/features/profile/**`, `src/features/investment-api/index.ts`      |
| 222b Home                            | Tab-less Home, stat cards, FreedomCard, review card, Add menu; `/dashboard/entry` becomes a redirect. Planner and Investments tab content leave Home.                              | `src/app/dashboard/(overview)/**`, `src/app/dashboard/entry/**`, `src/features/overview/**`, `src/features/review/**`                                                                                                                                                                    |
| 222c Wealth                          | `/dashboard/wealth` with four tabs; absorbs assets, equity, planner disclosure, dividend summary; old routes redirect.                                                             | `src/app/dashboard/wealth/**` (new), `src/app/dashboard/assets/**`, `src/app/dashboard/equity/**`, `src/features/assets/**` (except `first-record-prompt.tsx`), `src/features/equity/**`, `routes.ts` (adds `WEALTH`)                                                                    |
| 222d Income                          | `/dashboard/income` with chart and Tax & CPF inline; `salary` redirects.                                                                                                           | `src/app/dashboard/income/**` (new), `src/app/dashboard/salary/**`, `src/features/salary/**`, `routes.ts` (adds `INCOME`)                                                                                                                                                                |
| 222e Spending (after spec 221 ships) | `/dashboard/spending`, Transactions-first, Add expense menu; recurring, card map and merchant rules re-hosted in the Settings sections from 222a. Capture flow untouched.          | `src/app/dashboard/spending/**` (new), `src/app/dashboard/expenses/page.tsx`, `src/features/expenses/components/{expense-entry,expense-chart,owed-summary,card-map-settings}.tsx`, `src/features/recurring-expenses/**`, `src/features/merchant-rules/**`, `routes.ts` (adds `SPENDING`) |
| 222f Nav + onboarding                | Final four-item nav with conditional Household; onboarding checklist; remove dead route keys and `FirstRecordPrompt`.                                                              | `src/components/layout/dashboard-navbar.tsx`, `src/features/onboarding/**` (new), `src/features/assets/components/first-record-prompt.tsx`, `routes.ts` (cleanup), docs                                                                                                                  |

Until 222f the nav keeps its seven items; their hrefs resolve through the redirects, so slices a to e never edit the navbar.

Not touched by any slice: `src/features/expenses/components/{capture-confirm,expense-quick-add,capture-queue-panel,capture-copy-link,capture-shortcut-help}.tsx`, capture lib and actions (spec 221), `src/app/dashboard/expenses/capture/**`, household routes and components, admin. No data model change, no migration, no encryption-touching path.

## Out of scope

- Capture flow redesign (spec 221), OCR/import logic, dedup.
- Encryption, PIN, DEK, `K_h`, recovery key behavior; any migration; any new dependency.
- Visual re-skin, new colors or typography.
- Household feature changes beyond hiding the nav item and moving setup and member name to Settings.
- Marketing and admin pages, `/api/v1/*` behavior.
- Deleting features. Everything is merged or moved; only duplicated UI is cut.

## Acceptance

- [ ] Per slice: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green (`/next-verify`).
- [ ] Redirect tests: every old route in the route map redirects to its target including `?view=` params; `/dashboard/expenses/capture` is unchanged and renders.
- [ ] Component tests: Settings renders each section and honors `?section=`; Home has no tabs and shows the checklist only when data is missing; Household nav item hidden with no household and shown with one.
- [ ] Moved components keep their existing tests (import updates only).
- [ ] No page has more than one tab row or more than one primary Add control.
- [ ] Manual (owner, per slice, 375px and desktop): every moved item reachable within two clicks; empty account sees the checklist, populated account does not.
- [ ] No new `any`, `console.log`, `eslint-disable`; no new dependency.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: all navigation and bookmarks. No data, encryption or schema is touched, so no data-loss path.
- **Main risks**: broken bookmarks (redirect tests); the Apple Pay Shortcut URL (explicitly unchanged); conflicts with spec 221 (Spending last, capture files excluded); hidden-by-default content (planner, Tax & CPF) hurting discoverability for the owner; redirects dropping query params (tests cover).
- **Reversibility**: each slice is pure UI and routing and reverts with one `git revert`; old route keys stay in `PAGE_ROUTES` until 222f.
- **Backout plan**: revert the offending slice commit, which removes its redirects with it. No migration to roll back.

## Open questions

- [ ] Q: Is the Journal timeline (`/dashboard/investments`) used regularly? If yes, make it a Wealth tab instead of Settings > Advanced? — Owner: Clarence — A:
- [ ] Q: Is one Home Add menu enough, or keep per-page Add buttons too? — Owner: Clarence — A:
- [ ] Q: Is a collapsed "Monthly plan" on Wealth acceptable, or do you use the planner often enough that it should stay open or be its own tab? — Owner: Clarence — A:
- [ ] Q: Hide the Household nav item until a household exists (discovery via Settings only), or always show it? — Owner: Clarence — A:
- [ ] Q: Names "Wealth" and "Income" versus keeping "Assets" and "Salary"? — Owner: Clarence — A:
- [ ] Q: Do you use recurring expenses often enough that they should stay inside Spending instead of Settings? — Owner: Clarence — A:
- [ ] Q: Is "Review month" used? Keep as a Home card (draft) or demote to Spending? — Owner: Clarence — A:
- [ ] Q: Is a `localStorage` checklist dismissal acceptable (not synced across devices), given a stored flag would need a migration outside this spec? — Owner: Clarence — A:
