---
id: 220
slug: ui-standardization
area: refactor
status: shipped
author: Claude (Sonnet 5.5)
created: 2026-12-17
approved: 2026-12-17 # Clarence, in conversation: "Keep narrow, approve"
shipped: 2026-12-18
impl_pr: 'main commits (no PRs, direct to main): S1 da956b2, S2 b0bb83b, S3-household bd08419, S3-equity-salary b71466e+a08e8ff, S3-assets 963c192, S3-import-review-merchant ed829fd+8542213, S3-expenses 13db18b, S3-misc 998fd50'
supersedes:
constitution_satisfies:
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§3.1'
  - '§3.2'
  - '§4.1'
  - '§4.4'
constitution_overrides: []
---

# Spec 220: UI standardization onto shared components

## Problem

Dashboard pages and features repeat the same UI patterns by hand instead of reusing `src/components/ui`, `src/components/widgets` and `src/components/layout`. The visible result is drift: page and section headings use different sizes and weights, empty states look different per feature, two confirm-delete dialogs behave differently (one is an `AlertDialog` that focuses Cancel first; the other is a plain `Dialog`), tables are re-implemented in 14 places with the same `w-full text-sm` markup, and a few raw `<button>`/`<input>` elements bypass the `Button`/`Input` primitives. Fixing one pattern means touching many files, and new features copy whichever variant they find first.

An earlier read-only audit listed more findings than exist. Every finding below was re-verified by grep against `main` at `9d01105`. Findings that did not hold are listed under "Audit findings dropped or corrected" so they are not re-raised.

### Verified findings (file:line, paths relative to `src/` unless absolute)

- **Raw page headings.** `app/dashboard/investments/page.tsx:23` (`<h1>`), `:25` (`<h2>`); `features/household/components/goal-detail.tsx:264` (`<h1>`); `features/import-review/components/ocr-dump.tsx:281` (`<h1>`, rendered by `app/dashboard/admin/ocr-dump/page.tsx`). `PageHeader` (`components/widgets/page-header.tsx`) is the only `<h1>` that follows the spec 062 scale.
- **Pages with no `PageHeader`.** `app/dashboard/entry/page.tsx` (renders `SnapshotForm` directly) and `app/dashboard/investments/page.tsx`. Overview and household already use `PageHeader` inside `dashboard-overview.tsx`, `household-overview.tsx` and `household-spending-view.tsx`.
- **Mixed `<h2>` styling** (non-marketing, non-auth): `text-lg font-medium` at `investments/page.tsx:25`; `text-lg font-semibold` at `features/assets/components/first-record-prompt.tsx:34`, `features/expenses/components/capture-confirm.tsx:132,149`, `features/review/components/monthly-review.tsx:56`; `text-base font-semibold` at `features/household/components/goal-activity.tsx:37`, `goal-detail.tsx:403`; `text-xl font-semibold` at `components/layout/dashboard-error.tsx:29`; bare `font-semibold` at `features/household/components/goal-card.tsx:81`, `household-setup.tsx:52,80`, `shared-spending.tsx:108,141`, `features/overview/components/latest-records.tsx:238`, `features/recurring-expenses/components/recurring-review.tsx:49`.
- **Duplicate confirm dialog.** `features/household/components/confirm-delete-dialog.tsx` (an `AlertDialog` wrapper; props `confirmLabel`, `onConfirm: () => void`, `pending`) duplicates `components/widgets/confirm-delete-dialog.tsx` (a `Dialog` wrapper; props `isPending`, `onConfirm: () => Promise<void>`, `notice`, `disabled`). Household callers: `goal-detail.tsx:59,447`, `goal-list.tsx:13,52`, `shared-spending.tsx:34,588`. Widget callers: `features/assets/components/snapshot-table.tsx:16,123`, `features/equity/components/dividend-table.tsx`, `features/equity/components/trade-table.tsx`, `features/salary/components/salary-table.tsx`. The household file is the only `alert-dialog` consumer outside `components/ui`.
- **Raw `<table>` (14 sites in 13 files, no shared table).** `features/assets/components/freedom-card.tsx:275`, `market-allocation-table.tsx:209`, `monthly-investment-table.tsx:53`, `snapshot-table.tsx:215,257`; `features/equity/components/dividend-scan-dialog.tsx:238`, `dividend-table.tsx:107`, `holdings-table.tsx:49`, `trade-table.tsx:122`, `yield-on-cost-table.tsx:151`; `features/expenses/components/expense-anomaly-review.tsx:73`, `expense-table.tsx:169`, `split-dialog.tsx:228`; `features/salary/components/salary-table.tsx:158`. There is no `components/ui/table.tsx`.
- **Ad-hoc empty states** (hand-built `border-dashed` blocks or one-line text instead of `EmptyState`): `features/household/components/goal-detail.tsx:87,369`, `goal-list.tsx:72`, `goal-savings-list.tsx:54`, `household-overview.tsx:46,115`, `household-spending-view.tsx:42,91`; plain text at `features/household/components/category-budget-bars.tsx:63`, `goal-activity.tsx:43`, `features/assets/components/planning-scenarios.tsx:181`, `category-breakdown-content.tsx:64` (`CardDescription`), `features/investment-api/components/callers-list.tsx:292`, `timeline-list.tsx:18`, `features/merchant-rules/components/merchant-rule-manager.tsx:192`, `features/admin/components/marketing-trend-chart-content.tsx:39`.
- **Raw `<button>` (8 sites in 7 files).** `features/assets/components/planner-flow.tsx:91`; `features/expenses/components/editable-expense-row.tsx:408`, `expense-type-select.tsx:136`, `split-dialog.tsx:143,155,211`; `features/household/components/household-year-table.tsx:56`; `features/salary/components/salary-summary.tsx:144`, `salary-table.tsx:176`.
- **Raw `<input>` (5 sites, excluding `ui/input.tsx` and `widgets/pagination-controls.tsx`).** `features/import-review/components/statement-row-card.tsx:346`, `statement-source-form.tsx:145`; `features/merchant-rules/components/merchant-rule-manager.tsx:410`; `features/recurring-expenses/components/recurring-occurrence-editor.tsx:217`, `recurring-template-editor.tsx:152`. A raw `<input>` may be legitimate for `type="file"`, `"checkbox"` or `"radio"`; each site is classified in its slice before changing.
- **Direct number formatting outside `lib/utils/currency.ts`.** `features/admin/components/stat-cards.tsx:5` (`Intl.NumberFormat('en-SG')`), `features/assets/components/market-allocation-table.tsx:284`, `features/equity/components/holdings-table.tsx:82`, `features/expenses/components/expense-anomaly-review.tsx:34`, `features/review/components/budget-reserve-worksheet.tsx:35`. `features/equity/components/portfolio-summary.tsx:114,125` format dates, not money, and are left alone.

- **Hand-rolled chips (no `components/ui/badge.tsx`).** `features/assets/components/dividend-coverage-section.tsx:71-74`, `features/expenses/components/editable-expense-row.tsx:335`, `expense-quick-add.tsx:440`, `features/household/components/goal-card.tsx:101`, `goal-status-chip.tsx:16` (5 sites in 5 files).
- **Inline spinner (no shared Spinner or loading button).** 25 `animate-spin` uses in 17 files: `components/widgets/confirm-delete-dialog.tsx:56`; `features/assets/components/market-allocation-table.tsx:180`, `snapshot-form.tsx:152,486`; `features/auth/components/email-login-form.tsx:96`, `vault-unlock-flow.tsx:191,366`; `features/equity/components/dividend-form.tsx:295,326`, `dividend-scan-dialog.tsx:194,296`, `holdings-table.tsx:155`, `trade-form.tsx:525`; `features/expenses/components/editable-expense-row.tsx:478`; `features/import-review/components/import-progress-overlay.tsx:36`; `features/investment-api/components/callers-dialogs.tsx:184,273,351`, `callers-list.tsx:221,270`; `features/profile/components/export-data-card.tsx:47`, `profile-form.tsx:166`; `features/salary/components/salary-form.tsx:202,352`, `tax-reliefs-dialog.tsx:193`.
- **Native `<select>` (14 sites in 9 files; `components/ui/select.tsx` exists).** `features/expenses/components/capture-confirm.tsx:211`, `card-map-settings.tsx:87`; `features/household/components/shared-spending.tsx:304`; `features/import-review/components/statement-review.tsx:998,1047`, `statement-row-card.tsx:417,520`, `statement-source-form.tsx:94,123`; `features/merchant-rules/components/merchant-rule-manager.tsx:321,353,388`; `features/recurring-expenses/components/recurring-occurrence-editor.tsx:183`, `recurring-template-editor.tsx:124`.
- **Native `type="date"` (16 sites in 12 files).** `features/equity/components/dividend-form.tsx:257`, `trade-form.tsx:310`; `features/expenses/components/capture-confirm.tsx:228`; `features/household/components/add-contribution-dialog.tsx:180`, `add-goal-item-dialog.tsx:264`, `edit-payment-dialog.tsx:124`, `goal-editor-dialog.tsx:369,476`, `record-payment-dialog.tsx:131`, `shared-spending.tsx:324,505,521`; `features/import-review/components/statement-row-card.tsx:410`, `statement-source-form.tsx:198,215`; `features/recurring-expenses/components/recurring-occurrence-editor.tsx:153`. `components/ui/calendar.tsx` and `popover.tsx` exist, and a feature-local picker exists (`features/expenses/components/quick-add-date-field.tsx:15`, used by the quick-add flow); there is no shared date field.
- **Raw checkboxes (4 sites; `components/ui/checkbox.tsx` exists).** `features/import-review/components/statement-row-card.tsx:347`, `features/merchant-rules/components/merchant-rule-manager.tsx:411`, `features/recurring-expenses/components/recurring-occurrence-editor.tsx:218`, `recurring-template-editor.tsx:153`.
- **Tables without an overflow wrapper (no `overflow-x-auto`/`overflow-auto` in file).** `features/equity/components/dividend-table.tsx:107`, `yield-on-cost-table.tsx:151`, `dividend-scan-dialog.tsx:238`; `features/expenses/components/split-dialog.tsx:228`.
- **Missing route boundaries.** `loading.tsx` exists for overview, assets, entry, equity, expenses, profile, salary, `household/spending` and `household/goals/[goalId]`, but not for `app/dashboard/household/` (root), `investments/`, `admin/` or `settings/api-callers/`. The only `error.tsx` is `app/dashboard/error.tsx`.
- **Loading padding mismatch.** `app/dashboard/(overview)/loading.tsx:5`, `entry/loading.tsx:5` and `profile/loading.tsx:5` use `px-6 py-8`, while their pages use `px-4 py-6 sm:px-6 sm:py-8` (`dashboard-overview.tsx:99`, `entry/page.tsx:12`, `profile/page.tsx:9`). `entry/loading.tsx` also matches the page width; `profile/loading.tsx:5` uses `max-w-site` while `profile/page.tsx:9` uses `max-w-3xl`.
- **Inconsistent container widths.** `entry/page.tsx:12` uses `max-w-content`; `profile/page.tsx:9` and `settings/api-callers/page.tsx:6` use `max-w-3xl`; every other dashboard page uses `max-w-site`.
- **Household root spacing.** `app/dashboard/household/page.tsx:5` has no `space-y-*` on its wrapper; it renders a single child, so this is a consistency item, not a visible bug.

### Checked and fine (no work)

- Recharts is reached only through `lib/recharts.tsx`; there is a single sonner `Toaster`; no hard-coded page hrefs; no `<div onClick>`; every shared widget in `components/widgets` has at least one consumer.
- Hard-coded palette colours (hex, or Tailwind palette classes such as `text-red-500`, `bg-white`) in app code outside marketing and `public-navbar.tsx`: a grep over `features`, `components/widgets`, `components/layout` and `app/dashboard` finds none; the single hit, `ring-background` at `features/household/components/goal-members.tsx:45`, is a semantic token. Arbitrary values such as `h-[300px]` are layout sizes, not colours, and are left alone.
- Skeleton duplication: `equity/loading.tsx` and `salary/loading.tsx` already just render `EquitySkeleton`/`SalarySkeleton`; there is nothing to dedupe.
- `aria-pressed` toggles at `features/assets/components/snapshot-form.tsx:291` and `features/expenses/components/expense-entry.tsx:64` are mode/category selectors, not on/off switches, so no `ui/switch.tsx` is needed.

### What already exists and is reused, not rebuilt

- **Amount masking** is `features/privacy` (`useAmountVisibility`, `FinancialValue`, `HIDDEN_FINANCIAL_VALUE`), already consumed across assets, equity and household. No new masking mechanism is created.
- **KPI cards**: `StatCard` is already used by `features/assets/components/summary-cards.tsx`, `features/equity/components/dividend-summary.tsx`, `features/salary/components/salary-summary-cards.tsx`, `features/admin/components/stat-cards.tsx`.
- **Palette colors** outside tokens live only in marketing and `lib/recharts.tsx` (documented exception from spec 063).

## Constitution check

- Satisfies: `§2.4` (pages stay thin; S2 adds headers only, no data fetching in pages), `§2.5` (shared widgets stay Server-Component compatible unless they need hooks; any `'use client'` is justified in its slice), `§2.6` (consumers import from `@/components/widgets` and feature barrels; no deep imports), `§2.7` (named exports), `§3.1` and `§3.2` (no new dependency, no banned library), `§4.1` and `§4.4` (`pnpm check`, `pnpm test:ci`, `pnpm build` green per slice).
- Overrides: none.
- No `HARD` rule is touched. No server action, crypto path, schema, RLS policy or migration changes (`§2.1` to `§2.3` and `§5` untouched).

### Decisions inherited from specs 061-063 (not reopened here)

- 061: semantic token system in `src/app/globals.css`; categorical chart palettes (`CATEGORY_COLORS`, `EXPENSE_TYPE_COLORS`, `CPF_COLORS`) stay raw by design; the vault-unlock flow keeps its bespoke dark palette; marketing is untouched.
- 062: `StatCard` and `PageHeader` visual design is final; `portfolio-summary` stays a custom card (loading/error plus breakdown rows). This spec does not change either component's appearance.
- 063: radius standardisation (`rounded-lg` vs `rounded-xl`) is deferred to a browser-verified pass and stays out of scope here.

## Solution shape

One umbrella spec, implemented as slices. Each slice is its own commit (and branch if parallelised), has a disjoint file set, and leaves `main` green. S1 lands first; S2 and every S3 slice depend only on S1 and are otherwise independent.

No new dependencies. `@tanstack/react-table` is not in `package.json` (only `@tanstack/react-query` 5.97.0), so `DataTable` is a presentational wrapper around semantic `<table>` markup, not a table engine.

### S1 - shared primitives

Files: `src/components/widgets/index.ts`, `src/components/widgets/confirm-delete-dialog.tsx`, new `src/components/widgets/data-table.tsx`, new `src/components/widgets/section-header.tsx`, new `src/components/ui/table.tsx`, new `src/components/ui/badge.tsx`, new `src/components/ui/spinner.tsx`, `src/lib/utils/currency.ts`, and colocated tests for each.

- **ConfirmDeleteDialog (unified).** Keep the widget at `widgets/confirm-delete-dialog.tsx` and make it a superset of the household variant: keep `isPending`, add optional `confirmLabel` (default `"Delete"`), relax `onConfirm` to `() => void | Promise<void>`. Build it on `ui/dialog`. Cancel comes before the confirm button, so it takes initial focus and Enter cannot confirm a destructive delete by accident (the property the household variant documents). The dialog keeps a local in-flight state, so confirm is disabled until an async `onConfirm` settles and the dialog cannot close mid-delete. Existing widget callers need no edits because the prop changes are additive or relaxed. Deleting the household duplicate is done in S3-household, which owns its callers.
- **`ui/table.tsx`.** shadcn-style `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`, with a horizontally scrollable wrapper and existing semantic tokens only.
- **DataTable.** Presentational wrapper in `widgets/data-table.tsx` over the `ui/table` primitives. Props: `columns` (`header`, `cell`, optional `className`, optional `align`), `rows`, `getRowKey`, `empty` (an `EmptyState` node shown when `rows` is empty), `caption` (visually hidden, for a11y), `className`. Minimal scope (see Open questions): header, rows, empty state, responsive horizontal overflow. No sorting, sticky headers, selection or pagination. Features with custom row markup (editable rows in `expense-table.tsx`, two tables in `snapshot-table.tsx`) may use the `ui/table` primitives directly instead of `DataTable`, but must not use raw `<table>`.
- **SectionHeader.** `widgets/section-header.tsx` renders `<h2>` (optional `id`, `description`, `action`) at one scale, `text-base font-semibold`; `level="subsection"` renders `<h3>` at `text-sm font-semibold`. `PageHeader` stays the only `<h1>` source and is unchanged.
- **Badge.** `ui/badge.tsx` (shadcn-style, `cva` variants mapped to existing semantic tokens: default, secondary, outline, gain, loss, brand) replacing the five hand-built chips. Call sites migrate in their owning S3 slice.
- **Spinner.** `ui/spinner.tsx` wraps `Loader2` with `animate-spin` and size variants; `Button` is not changed, call sites render `<Spinner />` inside `Button`. Call sites migrate in their owning S3 slice. A `LoadingButton` is not added (see Open questions).
- **Money display.** No `MoneyText` component. Money formatting stays in `lib/utils/currency.ts` and masking stays in `FinancialValue` from `@/features/privacy`. S1 adds only `formatCount(n: number): string` (grouped integer, `en-SG`) beside the existing formatters, with unit tests, for the share-count and stat-count call sites. No widget imports `@/features/privacy` (see Open questions).

### S2 - page shells

Files: `src/app/dashboard/investments/page.tsx`, `src/app/dashboard/entry/page.tsx`, `src/app/dashboard/profile/page.tsx`, `src/app/dashboard/settings/api-callers/page.tsx`, `src/app/dashboard/household/page.tsx`, `src/app/dashboard/(overview)/loading.tsx`, `src/app/dashboard/entry/loading.tsx`, `src/app/dashboard/profile/loading.tsx`, `src/components/layout/dashboard-error.tsx`, plus new `loading.tsx` and `error.tsx` files under `household/`, `investments/`, `admin/` and `settings/api-callers/`.

- `investments/page.tsx`: the `:23` `<h1>` becomes `PageHeader` (title "Investments"); the `:25` `<h2>` becomes `SectionHeader`.
- `entry/page.tsx`: add `PageHeader` above `SnapshotForm`. If `SnapshotForm` already renders its own visible title, the title is removed in `src/features/assets/components/snapshot-form.tsx`, and that file is then owned by S2 and excluded from S3-assets. Exact header copy is proposed in the impl PR body for owner review.
- `dashboard-error.tsx:29`: `<h2>` becomes `SectionHeader`.
- Add `loading.tsx` for `app/dashboard/household/`, `investments/`, `admin/` and `settings/api-callers/`, each rendering `Skeleton`s with the same wrapper as its page.
- Add route-level `error.tsx` for `household/`, `investments/`, `admin/`, `settings/api-callers/` that reuse `components/layout/dashboard-error.tsx` the way `app/dashboard/error.tsx` does (confirmed at impl time; `error.tsx` must be a Client Component, justified under `§2.5`).
- Fix loading wrapper padding in `(overview)/loading.tsx:5`, `entry/loading.tsx:5`, `profile/loading.tsx:5` to match their pages.
- `entry`, `profile` and `settings/api-callers` pages and their `loading.tsx` files use the one narrow container class `max-w-content`; each loading wrapper matches its page. `household/page.tsx:5` gains `space-y-6` only if it matches the other pages after review.
- `QueryContent` is adopted only where a page already has a loading/error branch to replace; it is not forced onto pages without one.

### S3 - per-feature migrations (partitioned by folder; each depends on S1)

Each S3 slice applies, inside its own files only: raw `<table>` to `DataTable` or `ui/table`; raw `<button>` to `Button`; raw `<input>` to `Input` (file, checkbox and radio inputs are listed in the commit message body and left, or moved to `Checkbox` where one fits); hand-built empty blocks to `EmptyState`; `<h1>`/`<h2>` to `PageHeader`/`SectionHeader`; direct dialog markup to `ConfirmDeleteDialog`; direct number formatting to `currency.ts` or `formatCount`; native `<select>` to `ui/select`; raw checkboxes to `ui/checkbox`; hand-built chips to `Badge`; inline `Loader2 animate-spin` to `Spinner`; tables missing an overflow wrapper gain one through `ui/table`. Native `type="date"` inputs stay as they are. Paths are under `src/features/`.

| Slice                     | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S3-assets                 | `assets/components/`: `freedom-card.tsx`, `market-allocation-table.tsx`, `monthly-investment-table.tsx`, `snapshot-table.tsx`, `planner-flow.tsx`, `first-record-prompt.tsx`, `planning-scenarios.tsx`, `category-breakdown-content.tsx`, `dividend-coverage-section.tsx`, `snapshot-form.tsx` (spinners only; skipped if S2 owns it)                                                                                                                                                                                    |
| S3-expenses               | `expenses/components/`: `expense-table.tsx`, `expense-anomaly-review.tsx`, `split-dialog.tsx`, `editable-expense-row.tsx`, `expense-type-select.tsx`, `capture-confirm.tsx`; `recurring-expenses/components/`: `recurring-occurrence-editor.tsx`, `recurring-template-editor.tsx`, `recurring-review.tsx`; also `expenses/components/card-map-settings.tsx`, `expense-quick-add.tsx`                                                                                                                                     |
| S3-household              | `household/components/`: `goal-detail.tsx`, `goal-list.tsx`, `shared-spending.tsx`, `goal-card.tsx`, `goal-activity.tsx`, `goal-savings-list.tsx`, `household-overview.tsx`, `household-spending-view.tsx`, `household-setup.tsx`, `household-year-table.tsx`, `category-budget-bars.tsx`, `goal-status-chip.tsx`, `add-contribution-dialog.tsx`, `add-goal-item-dialog.tsx`, `edit-payment-dialog.tsx`, `goal-editor-dialog.tsx`, `record-payment-dialog.tsx`; deletes `household/components/confirm-delete-dialog.tsx` |
| S3-import-review-merchant | `import-review/components/`: `statement-row-card.tsx`, `statement-source-form.tsx`, `statement-review.tsx`, `ocr-dump.tsx`, `import-progress-overlay.tsx`; `merchant-rules/components/merchant-rule-manager.tsx`                                                                                                                                                                                                                                                                                                         |
| S3-equity-salary          | `equity/components/`: `dividend-scan-dialog.tsx`, `dividend-table.tsx`, `holdings-table.tsx`, `trade-table.tsx`, `yield-on-cost-table.tsx`, `dividend-form.tsx`, `trade-form.tsx`; `salary/components/`: `salary-table.tsx`, `salary-summary.tsx`, `salary-form.tsx`, `tax-reliefs-dialog.tsx`                                                                                                                                                                                                                           |
| S3-misc                   | `overview/components/latest-records.tsx`, `review/components/monthly-review.tsx`, `review/components/budget-reserve-worksheet.tsx`, `investment-api/components/callers-list.tsx`, `investment-api/components/timeline-list.tsx`, `investment-api/components/callers-dialogs.tsx`, `admin/components/stat-cards.tsx`, `admin/components/marketing-trend-chart-content.tsx`, `profile/components/export-data-card.tsx`, `profile/components/profile-form.tsx`, `auth/components/email-login-form.tsx` (spinner only)       |

Notes: `goal-detail.tsx:264` is the one in-feature `<h1>`. It becomes `PageHeader` only if the surrounding layout allows (back link and actions slot into `action`); otherwise the `<h1>` stays and the commit message body says why. `ocr-dump.tsx:281` is an admin-only debug view; only its heading is migrated. `features/auth/components/vault-unlock-flow.tsx` (including its two spinners) and everything under `features/marketing/` are excluded.

## Out of scope

- Behaviour, data, copy (other than the new `entry` page header text), routing, and layout/grid structure.
- Server actions, crypto, keystore, schema, RLS, migrations, API routes.
- New dependencies, including `@tanstack/react-table`.
- Sorting, sticky headers, row selection, virtualization or pagination inside `DataTable`.
- Marketing/storefront palette and components; `features/auth/components/vault-unlock-flow.tsx`; categorical chart palettes; `lib/recharts.tsx`.
- Radius standardisation (spec 063 deferral), dark-mode re-audit (spec 028 closed), motion.
- `portfolio-summary.tsx` stays a custom card (spec 062). The user menu is unchanged (see dropped findings).
- Rewriting tests that assert behaviour unrelated to the swapped markup.
- Filter and date-range controls, chart card and legend patterns, inline error text, icon-only buttons without `aria-label`, and `router.push` versus `PAGE_ROUTES`: deferred to a follow-up spec.

## Acceptance

Every slice:

- [x] `pnpm format:check`, `pnpm lint` (max-warnings=0), `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [x] No `any`, `console.log`, `@ts-ignore` or `eslint-disable`; named exports only; imports through `@/components/widgets` and feature barrels
- [x] Diff contains only files listed for the slice
- [ ] Manual (owner manual check pending; not a merge gate, as with prior UI specs): spot check each migrated surface at 375px and desktop, light and dark
- [x] Spec hash matches at implementation commit time

Per slice:

- [x] **S1**: new unit tests for `DataTable` (rows, empty state, caption, column alignment), `SectionHeader` (both levels, id passthrough), unified `ConfirmDeleteDialog` (Cancel focused on open, Enter on Cancel does not confirm, double click confirms once, cannot close while pending, pending disables confirm, `notice` rendered, custom `confirmLabel`) and `formatCount`, `Badge` (variants) and `Spinner`. Existing widget tests pass unchanged. `src/components/ui/table.tsx`, `badge.tsx` and `spinner.tsx` exist.
- [x] **S2**: every dashboard route folder with a `page.tsx` has a `loading.tsx` (listed by `find src/app/dashboard -name page.tsx`), `household/`, `investments/`, `admin/` and `settings/api-callers/` have an `error.tsx`, and padding classes in `loading.tsx` match their page. `grep -n "<h1\|<h2" src/app/dashboard/investments/page.tsx src/app/dashboard/entry/page.tsx src/components/layout/dashboard-error.tsx` returns nothing; both pages render `PageHeader`.
- [x] **S3-assets**: no `<table`, `<button`, `<h1`, `<h2` under `src/features/assets/components` (apart from `snapshot-form.tsx` if S2 owns it); `rg "toLocaleString|Intl.NumberFormat" src/features/assets` returns nothing.
- [x] **S3-expenses**: no `<table`, `<button`, `<h2` under `src/features/expenses/components` and `src/features/recurring-expenses/components`; remaining `<input` are file/checkbox/radio only, each listed in the commit message body; `rg "toLocaleString|Intl.NumberFormat" src/features/expenses` returns nothing.
- [x] **S3-household**: no `<h2` and no `border-dashed` under `src/features/household/components`, and no `<h1` except one kept per the S3 note; `confirm-delete-dialog.tsx` is deleted there and `rg "from './confirm-delete-dialog'" src/features/household` returns nothing; `rg "alert-dialog" src --glob '!src/components/ui/**'` returns nothing.
- [x] **S3-import-review-merchant**: no text-like raw `<input` and no `<h1` under `src/features/import-review/components` and `src/features/merchant-rules/components`.
- [x] **S3-equity-salary**: no `<table`, `<button` under `src/features/equity/components` and `src/features/salary/components`; `holdings-table.tsx` share counts use `formatCount`.
- [x] **S3-misc**: no `<h2` in the listed files; `rg "toLocaleString|Intl.NumberFormat" src/features/review src/features/admin` returns nothing.
- [x] Umbrella close-out after all slices: `rg "<table" src --glob '!src/components/ui/**'` returns nothing; `rg "<select" src` returns nothing; `rg "animate-spin" src --glob '!src/components/ui/spinner.tsx' --glob '!src/features/auth/components/vault-unlock-flow.tsx'` returns nothing; `rg "<h1" src --glob '!src/components/widgets/page-header.tsx' --glob '!src/features/marketing/**'` returns only documented exceptions.

Test expectations: existing feature tests that query by role or text pass without edits. Where a swap changes a role (for example a hand-built dialog to `AlertDialog`), the test is updated in the same slice and the commit message calls it out. No snapshot tests are added.

## Risk & reversibility

- **Blast radius**: dashboard visuals across assets, expenses, household, equity, salary, import-review and merchant-rules. No data, auth, crypto or server code is touched. Highest risk: `expense-table.tsx` (`table-fixed` with a mobile block layout at `:169`) and `snapshot-table.tsx` (two tables) lose responsive behaviour if forced into `DataTable`; both may use the `ui/table` primitives directly. Second risk: moving household dialogs onto the unified one must keep Cancel-first focus, which the unified dialog does through button order on `ui/dialog` (its role becomes `dialog` instead of `alertdialog`; household tests are updated in S3-household if they query `alertdialog`).
- **Reversibility**: each slice is one commit and `git revert <sha>` restores it. S1's changes to the widget dialog are backward compatible, so S1 can stay while any S3 slice is reverted.
- **Backout plan**: revert the offending slice commit; slices share no files, so no cascading reverts are needed. If the unified dialog proves wrong, revert S3-household and S1 together; household dialogs moving onto the unified dialog must keep Cancel-first focus.

## Audit findings dropped or corrected

- Dropped: "overview and household pages have no widget use". Overview uses `PageHeader` in `app/dashboard/(overview)/dashboard-overview.tsx`; household uses it in `household-overview.tsx` and `household-spending-view.tsx`. Only `entry` and `investments` lack it.
- Dropped: "`summary-cards.tsx` and `freedom-card.tsx` are custom KPI cards". `summary-cards.tsx` already uses `StatCard` (`:5,49,99,106`); `freedom-card.tsx` is a `Card` with an assumptions table, not a KPI tile (its table is in S3-assets).
- Dropped: direct `AlertDialog` use in `assets/scenario-dialog`, `expenses/editable-expense-row`, `household/goal-card` and `goal-detail`. The only `alert-dialog` consumer outside `components/ui` is `household/components/confirm-delete-dialog.tsx`.
- Dropped: `assets/components/asset-bar-chart-content.tsx:118` as an ad-hoc empty state; it already renders `EmptyState`. `assets/components/planner-household.tsx:67` is a list item ("Nothing to set aside.") inside a plan summary, not an empty-state block.
- Dropped: "about 17 rounded-full chips across 9 files": only 5 chip sites in 5 files are chips; other `rounded-full` hits are progress bars, avatars, dots and the marketing navbar CTA.
- Dropped: "about 39 hard-coded colour or arbitrary values across 22 files": no hard-coded palette colours exist outside marketing (see "Checked and fine"); the arbitrary-value hits are layout sizes.
- Dropped: skeleton duplication in equity and salary (loading files already delegate), and `ui/switch.tsx` (no on/off toggle exists).
- Dropped: "two user menus". `components/layout/user-menu.tsx` is a 23-line server wrapper that fetches the user and renders the client `user-menu-dropdown.tsx`; they are one component split server/client.
- Corrected: "~30 files call `toLocaleString`/`Intl.NumberFormat`" is 5 files formatting numbers outside `currency.ts` (listed above) plus 2 date formats. "No masked-amount component" is wrong: `FinancialValue` and `useAmountVisibility` exist in `@/features/privacy`, so `MoneyText` is not built.
- Corrected: raw `<button>` is 8 sites in 7 files, raw `<input>` is 5 sites in 5 files (not ~8 and ~13), raw `<table>` is 14 sites in 13 files.
- Added: raw tables in `dividend-scan-dialog.tsx`, `holdings-table.tsx`, `yield-on-cost-table.tsx`, `expense-anomaly-review.tsx`, `market-allocation-table.tsx`, `monthly-investment-table.tsx`; household ad-hoc empty states; the household/widget `ConfirmDeleteDialog` prop mismatch; the S3-misc folders (overview, review, investment-api, admin).

## Open questions

- [x] Q: Keep the marketing palette separate from app tokens (proposed: yes, consistent with specs 061 and 063)? - Owner: Clarence - A: Yes, marketing palette stays separate from app tokens.
- [x] Q: One umbrella spec with phased slices (proposed) or one spec per slice? - Owner: Clarence - A: One umbrella spec with phased slices.
- [x] Q: Is `DataTable` minimal (header, rows, empty state, responsive overflow; proposed) or are sticky headers and sortable columns in scope? - Owner: Clarence - A: Minimal (header, rows, empty state, responsive overflow); no sticky headers or sorting.
- [x] Q: May `src/components/widgets` import `@/features/privacy`, or does masking stay a feature-level concern with widgets receiving already-masked nodes (proposed)? - Owner: Clarence - A: No. Widgets do not import `@/features/privacy`; masking stays feature-level.
- [x] Q: Is S4 (shared `Badge` primitive) worth doing now, or deferred until chips are needed outside the current files? - Owner: Clarence - A: Build now in S1 (S4 is folded into S1).
- [x] Q: Promote `QuickAddDateField` (a feature-local calendar picker) to a shared date field and replace the 16 native `type="date"` inputs, or keep native date inputs (better on mobile, no code)? Not migrated until answered. - Owner: Clarence - A: Keep native `type="date"` inputs; no shared date field. Date inputs are out of scope for every slice.
- [x] Q: Add a `LoadingButton` (button plus spinner plus disabled-while-pending) or only a `Spinner`? Proposed: `Spinner` only. - Owner: Clarence - A: `Spinner` only; no `LoadingButton`.
- [x] Q: Should form pages (`entry`, `profile`, `settings/api-callers`) keep narrower widths than `max-w-site`? Proposed: normalise to `max-w-site`. - Owner: Clarence - A: Yes, they keep a narrower width, unified to the existing `max-w-content` class (1000px, `globals.css`) instead of `max-w-site`.
- [x] Q: Not yet audited, so not in any slice: filter and date-range controls, chart card and legend patterns, inline error text, icon-only buttons without `aria-label`, and `router.push` versus `PAGE_ROUTES`. Audit before this spec is approved, or defer to a follow-up spec? - Owner: Clarence - A: Deferred to a follow-up spec; out of scope for 220.
- [x] Q: Should the `entry` page get a new `PageHeader` with new copy, or is the form's own title the intended header? - Owner: Clarence - A: Yes, new `PageHeader`; copy is proposed in the impl commit message and builder report for owner review.

## Amendments

- 2026-12-17: `ConfirmDeleteDialog` stays on `ui/dialog` (owner decision; `AlertDialog` broke 10 existing tests).
- 2026-12-18 close-out: all slices on main; Acceptance rg checks re-run on main and hit only the exceptions below.
  - `formatCount` is en-SG with up to 3 decimals, not a grouped integer.
  - "impl PR body" means the commit body (no PRs in this repo; direct to main).
  - S3-expenses landed in reduced scope (owner decision 2026-12-17) without `capture-confirm.tsx`, `expense-quick-add.tsx` and `capture-queue-panel.tsx`, which spec 221 owns. Deferred to a follow-up after 221: `capture-confirm.tsx` `<h2` (two) and `<select`, `capture-queue-panel.tsx` `<h2`.
  - Kept as-is (owner-accepted): household `goal-card.tsx` `<h2` and `goal-detail.tsx` `<h1`; `latest-records.tsx` raw `<button>` (popover trigger wrapping a block); native checkboxes in the recurring editors and import-review, plus the import-review file input; assets raw `<tfoot>` (no `TableFooter` in `ui/table`); `toLocaleDateString` in planning-scenarios.
  - `src/features/household/components/goal-burn-up-chart-content.tsx` uses `border-dashed` at two sites (~:145, ~:240) as dashed-line legend swatches for the burn-up chart, not as empty states; the S3-household "no border-dashed" check targets ad-hoc empty states, so these stay.
  - Accepted visual deltas: `Badge` is `rounded-full`, the "behind" chip loses its tint, `ui/table` cells use `p-2` padding, `DataTable` `column.className` styles the `th`, plus low nits in S3-assets and S3-expenses (table header and padding, last desktop row border, Button restyles).
  - Owner manual browser check (375px and desktop, light and dark, migrated surfaces) is still pending.
