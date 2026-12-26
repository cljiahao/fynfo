---
id: '237'
slug: plan-into-home
area: feature
status: shipped
author: Claude Code
created: 2026-12-24
approved: 2026-12-24
shipped: 2026-12-26
impl_pr: 'direct to main, ad9fed9'
supersedes: # none; reverses spec 228 Q1 (Plan as its own page) and Q3 (Monthly, Freedom, Assumptions tabs)
constitution_satisfies:
  - '§1.1'
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.4'
  - '§2.6'
  - '§2.7'
  - '§3.2'
  - '§3.4'
  - '§4.1'
  - '§4.5'
constitution_overrides: # SOFT only; HARD requires governance/ spec first
  - section: '§2.5'
    reason: 'Home content and the Plan page are already client components (query hooks, tab state). The Home page file stays a Server Component and keeps its server prefetch.'
---

# Spec 237: Plan moves into Home

## Problem

Owner review, 2026-12-24. Home shows where the money stands and Plan shows what to do with it, on two pages. Within Plan, the planner and the investment breakdown share one long tab, two cards touch with no gap, and the Assumptions tab has no clear purpose.

## Constitution check

- Satisfies: `§1.1`, `§2.1`, `§2.2` and `§2.3` (one new server action, which follows the same auth, vault and Zod checks as the existing planner save), `§2.4`, `§2.6`, `§2.7`, `§3.2` (no new dependency), `§3.4`, `§4.1`, `§4.5` (plan tabs load their code on first open).
- Overrides: `§2.5` SOFT, see frontmatter. No `HARD` rule is touched.
- Reverses spec 228 Q1 and Q3, approved 2026-12-21.
- Must not undo specs 225, 226, 229, 230, 231 and 234 (Home loading).

## Findings (at `d55dc7c`)

- Home already prefetches on the server the five reads the planner needs: snapshots, salary, planner settings, expenses and household plan input. The Plan page fetches them from the browser. Inside Home the planner needs no extra read of these.
- Home is `force-dynamic` and reads `searchParams`. Changing its URL with `router.replace`, as other tabbed pages do, would run all five decrypting reads again on every tab switch.
- **What Assumptions feeds.** Two groups. Emergency fund and war chest months, expense buffer, insurance, tithe and allowance decide how the Monthly plan splits take-home, and so the investment budget Fynfo publishes for ballast and atlas. Real return, withdrawal rate and target year drive only the Freedom date. The two dividend settings drive only Freedom's dividend coverage.
- **Assumptions is a duplicate.** `SalaryPlanner` already contains `PlannerSettingsSheet`, and `FreedomCard` already contains `FreedomAssumptionsForm`.
- **The duplicate can lose edits.** `SalaryPlanner` copies the settings into its own state once and saves the whole group on any change, and `PageViews` keeps visited tabs mounted. Open Monthly plan, change emergency months in Assumptions, return and change anything: the old months are saved back. Reproduced on 2026-12-24 with a component test and an in-memory save layer; not checked in a browser. When Monthly plan is opened after the Assumptions save, the edit survives.
- The two cards touch because `QueryContent` wraps its children in a plain `div`, so the parent's `space-y-6` never reaches them.
- **The Freedom form has the same flaw.** `useFreedomAssumptions` saves the whole settings row from its cached copy, so saving it while a Monthly plan autosave is pending can write old plan settings back. Removing the tab alone does not fix this.
- A failed Monthly plan autosave shows nothing.
- `useExpensesOverride` keeps separate state per caller. Its value is in browser storage, but a tab already open does not see a change made in another.
- The publisher and `useInvestableBudgets` also read that hook. They see the value from when they mounted, so typing in the expenses field does not publish today. A live shared value would publish again after each change.
- `InvestmentBreakdown` renders nothing when there is nothing to invest.

## Solution shape

Home tabs: **Overview, Monthly plan, Investing, Freedom.** Navigation: Home, Spending, Wealth, Income, plus Household as now. Plan leaves the navigation.

### 237a. Planner pieces that stand alone (`src/features/assets`)

- `useExpensesOverride` becomes one shared store (`useSyncExternalStore`): an in-memory value seeded from the same storage key and updated even when the storage write fails, with a `storage` listener for other browser tabs and a null server snapshot. The figure stays in this browser only. The publisher and `useInvestableBudgets` keep reading the value once at mount, through a separate `useExpensesOverrideAtMount`, so what is published, and when, does not change.
- `InvestmentBreakdown` shows "Nothing to invest this month" when figures exist and the amount is zero or less, never while loading or after an error. An optional `onOpenPlan` adds an "Open monthly plan" button. It is a button, not a link, because a link would run the five server reads again.
- `FreedomCard` opens with its detail visible, since it has its own tab. Its three assumptions sit under "Your assumptions" with one sentence each on what they change. Plain text, not a link, says the two dividend settings are edited in the plan settings. `FreedomCardSkeleton` matches the open card.
- A new `saveFreedomAssumptions` action writes only the three freedom columns: an update of the owner's row, or an insert with today's defaults when there is none. A blank field still clears its value, and a missing column is handled as now. No migration.
- Monthly plan shows "Could not save" with a Retry button when its autosave fails.
- `PlannerSettingsSheet` stays in Monthly plan as the only editor of its group. Its button reads `Edit plan settings`, and the sheet opens with one sentence: these decide how your take-home is split and how much is left to invest.
- `FreedomSummaryLine` takes an optional `onOpen`. Without it the line keeps today's link, so 237a builds alone. Home passes it and opens the Freedom tab.

### 237b. Home tabs and retiring Plan

- `DashboardOverview` renders the page header and `PageViews`. Overview holds exactly today's content. Everything stays inside `OverviewReadProvider`.
- Monthly plan renders `SalaryPlanner`. Investing renders `InvestmentBreakdown` and `InvestmentAllocation` from `usePlannerValues`, with the normal 24px gap. Freedom renders `FreedomCard`. Only the planner-values hand-off in `MonthlyPlan` goes; Investing keeps the budgets state that passes from the breakdown to the allocation card.
- Each plan tab shows a skeleton while loading and a retry card when a read fails. A failed background refetch keeps the cards on screen, so unsaved edits survive.
- Investing and Freedom use saved settings, so they follow a Monthly plan change once its autosave lands, about a second later.
- The three plan tabs mount on first open, so prices, trades and exchange rates gain no new request until Investing or Freedom is opened. They load through `next/dynamic` wrapper files next to the page, which import from the feature barrels; no deep imports (`§2.6`). Home already imports the assets barrel, so this may save little: measure, and keep the wrappers only if they help.
- **Tab switches use `window.history.replaceState`**, which Next.js syncs with `useSearchParams`, so no server request is made.
- Tab ids: `overview` (no parameter), `plan`, `investing`, `freedom`. `investing`, not `investments`, because `?view=investments` already redirects to Wealth and must keep doing so.
- `loading.tsx` gains a tab row of the same height, so the bar causes no layout shift.
- The Home add menu and onboarding text say Monthly balance, matching spec 236.
- Redirects: `/dashboard/plan` with no view, `monthly`, `assumptions` or an unknown view goes to `/dashboard?view=plan`; `/dashboard/plan?view=freedom` goes to `/dashboard?view=freedom`; Settings `?section=planner` goes to `/dashboard?view=plan`. `/dashboard?view=plan`, `investing` and `freedom` render Home and never redirect. `PAGE_ROUTES.PLAN` stays for the redirect.
- `plan/page.tsx` becomes the redirect. Everything else in `src/app/dashboard/plan/` is deleted, including `loading.tsx` and `plan-views.ts`; the tab ids and link helper live in `home-views.ts`.

## Files

| Slice | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 237a  | `src/features/assets/hooks/{use-expenses-override,use-investable-budgets}.ts`, the override read in `src/features/investment-api/hooks/use-publish-on-unlock.ts`, the assets barrels, `src/features/assets/components/{investment-breakdown,freedom-card,freedom-assumptions-form,freedom-summary-line,planner-settings-sheet,salary-planner}.tsx`, `src/features/assets/components/freedom-card-skeleton.tsx`, `src/features/assets/hooks/use-freedom-inputs.ts`, `src/features/assets/actions/planner-actions.ts`, `test/features/privacy/planner-debounce-visibility.test.tsx`, their tests in `test/features/assets/` except those listed under 237b, `test/features/investment-api/publish-on-unlock.test.tsx` |
| 237b  | `src/app/dashboard/(overview)/**`, `src/app/dashboard/plan/**`, `src/app/dashboard/settings/redirects.ts`, `src/components/layout/dashboard-navbar.tsx`, `test/pages/{plan,planner,home,settings}*`, `test/components/layout/dashboard-navbar.test.tsx`, `test/features/assets/{monthly-plan-workflows,dashboard-prefetch,overview-workflows}.test.tsx`                                                                                                                                                                                                                                                                                                                                                             |

237b needs 237a.

## Out of scope

- Planner, freedom and budget calculations, and what Fynfo publishes.
- What Overview shows, beyond the tab bar and the wording above.
- `OverviewPrefetch`, the hydration signal, the publisher gate and unlock.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] After a vault unlock, the browser fetches none of the five prefetched keys, and the publisher still releases on `signal`
- [ ] Home content still appears within 2.3s to 3.3s of unlock, measured as in spec 225; layout shift no worse than the baseline taken just before 237b
- [ ] Switching Home tabs sends no page (RSC) request. Within the five-minute fresh window, first opening a tab reads none of the five keys; after it, the normal stale refetch applies
- [ ] First-load JavaScript for `/dashboard` stays within the `§4.5` budget; before and after recorded
- [ ] Tests: each redirect; `?view=investments` still goes to Wealth; an unknown view opens Overview; back and reload keep the tab
- [ ] Tests: an expenses change in Monthly plan updates Investing and Freedom while they are open; a settings change does so after it saves; zero to invest shows the message
- [ ] Test: saving Freedom while a plan autosave is pending keeps both changes; a failed autosave shows the message and Retry works
- [ ] Tests: storage that throws still lets the expenses field work
- [ ] Test: changing the expenses figure sends no publish; the next unlock publishes the new figure as today
- [ ] Assumptions no longer exists as a tab, and each setting has exactly one editor
- [ ] Manual at 375px and 1280px, light and dark: four tabs in one scrolling row; 24px between the investment cards; no sideways page scroll

## Risk & reversibility

- **Data**: one new partial write to an existing table; it touches fewer columns than today's save.
- **Blast radius**: Home is the landing page, so a mistake is seen on every unlock. The main risk is bringing back the refetching fixed in specs 225 to 234; hence the network and timing checks.
- **Reversibility**: a plain git revert; no data or schema change. Old Plan links work either way.
- **Backout plan**: revert 237b to restore the Plan page; 237a can stay.

## Open questions

- [x] Q1: Move Plan into Home as Monthly plan, Investing and Freedom, reversing spec 228? — Owner: Clarence — A: Recommended yes. (owner approved 2026-12-24)
- [x] Q2: Remove the Assumptions tab, since both groups are already edited where they are used? — Owner: Clarence — A: Recommended yes. (owner approved 2026-12-24)
