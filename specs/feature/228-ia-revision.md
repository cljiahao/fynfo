---
id: '228'
slug: ia-revision
area: feature
status: shipped
author: Claude Code
created: 2026-12-21
approved: 2026-12-21
shipped: 2026-12-22
impl_pr: 'direct to main, 50c3337, 886acef, dee1819, 05c703b, 29036fe, 74705ef, 7fd9363, 638b8f7, f205ff4, f9e9b98, 7d9279e, 5d01283'
supersedes: # none; partially reverses decisions of spec 222 (see "What this reverses in 222")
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
    reason: 'Domain pages stay client components where they already are (TanStack Query hooks, PageViews state). The new Plan page and the Wealth journal tab add no client boundary beyond what the moved components already carry.'
---

# Spec 228: Information architecture revision (organise by domain)

## Problem

Spec 222 cut seven nav items to four and moved every setting into one Settings page. Using the result, the owner (2026-12-21, 15 screenshots) finds the product still confusing, and questions the consolidation logic itself. Verified against `main` at `f666c57`:

- Settings groups things by object type ("a setting"), so a spending rule, a tax relief and a planner assumption are far from the page that uses them. Settings has eight sections (`src/app/dashboard/settings/sections.ts:1-10`), double the four-item limit that keeps a choice list scannable.
- Domain pages were collapsed into one long scroll (Spending: chart, owed, transactions; Income: chart, table, accordion; Wealth: planner accordion inside Overview) instead of tabs, and the monthly planner pollutes Wealth.
- Two Settings sections render with a large empty gap at the top, existing tax reliefs are hidden behind an Edit button, the Household section duplicates the Household page, and the journal renders raw JSON.
- Home shows numbers with no color meaning and a "Review last month" card whose purpose is unclear.

Goal: one rule a user can predict. **Each domain page owns its data, its views (one row of tabs) and its own settings; Settings keeps only account-wide items.** Every page reads the same way and fits one screen except tables and pagination.

## Constitution check

- Satisfies: `§1.1` (single-user dashboard; household stays optional), `§2.1` and `§5.1` (no encryption, PIN or DEK change; display-name finding below keeps all new data out of plaintext), `§2.2` and `§2.3` (no new mutation surface; moved UI keeps calling the same server actions), `§2.4` (pages compose features; the journal tab reads through a feature hook, not page-level fetching), `§2.6` and `§2.7` (barrel and named exports), `§3.1` and `§3.2` (no new dependency), `§3.4` (file naming), `§4.1` (gates per slice).
- Overrides: `§2.5` SOFT, see frontmatter. No `HARD` rule is touched, so no `governance/` spec is needed.
- Builds on spec 220 shared primitives (`PageHeader`, `SectionHeader`, `PageViews`, `QueryContent`, `StatCard`, `EmptyState`, `DataTable`, `PaginationControls` in `src/components/widgets/`). This spec adds no parallel primitives.
- If the owner picks a display-name option that adds a column (Open question 5, option B or C), that needs a forward-only migration (`§6.3`) and separate approval; it is not part of this spec's default path.
- A page-structure standard is proposed below. Recording it in `DESIGN.md` or any standards document is a governance edit that needs a separate owner OK and is out of scope here. No `DESIGN.md` exists in the repository at `f666c57`, so there is currently no design document to conflict with or to update.

## Investigation findings

Paths relative to the repo root; line numbers at `f666c57`.

### Navigation and routes

- Nav items: Home, Spending, Wealth, Income (`src/components/layout/dashboard-navbar.tsx:26-29`); Household is appended only when `useHousehold()` returns data (`dashboard-navbar.tsx:44-48`, item at `:35-37`). A user with no household has no nav path to the Household page, but that page already renders `HouseholdSetup` when no household exists (`src/features/household/components/household-overview.tsx:57-65`).
- `PAGE_ROUTES` already has `WEALTH`, `INCOME`, `SPENDING`, `SETTINGS`, `PROFILE`, `API_CALLERS`, `EXPENSE_CAPTURE` (`src/lib/constants/routes.ts:6-14`); `PROFILE` and `API_CALLERS` are legacy keys.
- Redirects from 222 that must keep working: `assets` (`src/app/dashboard/assets/page.tsx:12-13`), `equity` (`equity/page.tsx:16-18`), `entry` (`entry/page.tsx:13`), `salary` (`salary/page.tsx:14-18`), `expenses` (`expenses/page.tsx:23-24`), `profile` (`profile/page.tsx:5`), `investments` and `settings/api-callers` to `settings?section=advanced` (`investments/page.tsx:5`, `settings/api-callers/page.tsx:5`), Home `?view=investments` to Wealth (`(overview)/home-views.ts:17-18`). Capture route `/dashboard/expenses/capture` is a Shortcut URL and never moves (`routes.ts:9`).

### Pages and views

- **Home** composes `OnboardingChecklist`, `LatestRecords`, `FreedomCard`, `ReviewMonthCard` (`src/app/dashboard/(overview)/dashboard-overview.tsx:14-16,84,108,153,156`). Deltas in `LatestRecords` are plain text with an arrow glyph and no color (`src/features/overview/components/latest-records.tsx:105-124`, rendered in `text-muted-foreground` at `:321`). The arrow is shown even when amounts are masked (`:105,111-114`).
- **Review last month** is a card with a sentence and an "Open review" button that opens a sheet (`src/features/review/components/review-month-card.tsx:26-41`). It reads income, spending and asset change for a month: three domains, so it has no natural home on any single domain page, which is why it looks arbitrary on Home.
- **Spending** is one scroll: header with Add menu (Manual / Import statement / Apple Pay), then `ExpenseChart` and `OwedSummary` stacked in a `space-y-6` column, then the transactions table (`src/app/dashboard/spending/spending-view.tsx:41-77`, `src/features/expenses/components/expense-entry.tsx:21-26,68,141`). The Apple Pay item is a plain link to the capture route (`spending-view.tsx:62-64`). Merchant rules are reached from the Import panel via `MerchantRulesButton` (`expense-entry.tsx:135`) and again from Settings, a duplicate entry.
- **Income** is one scroll with an accordion for Tax & CPF; its only mention of reliefs is a link to Settings (`src/app/dashboard/income/income-view.tsx:85-87,96-107`). View state is a `?view=tax` flag handled by `incomeHref` (`src/app/dashboard/income/income-views.ts:6-22`).
- **Wealth** already uses `PageViews` with `?view=` (`src/app/dashboard/wealth/wealth-view.tsx:130-135`, `wealth-views.ts:3-24`): overview, holdings, dividends, history. The Monthly plan accordion sits inside Overview (`wealth-view.tsx:152-158`, component `src/app/dashboard/wealth/monthly-plan.tsx`).
- **Settings** sections: Profile, Spending rules, Planner assumptions, Tax reliefs, Household, Data, Advanced, Help (`src/app/dashboard/settings/sections.ts:1-10`), switched by `?section=` (`settings/page.tsx:46-56,90-108`).
- **PageViews** is a button group with `aria-pressed`, mounts a panel on first view and keeps visited panels mounted (`src/components/widgets/page-views.tsx:21-68`); it supports controlled `value` and `onValueChange`, so URL-addressable state needs no change to it.

### Cause of the empty top gap (Spending rules, Tax reliefs, Household)

`Card` is `flex flex-col gap-6 ... py-6` (`src/components/ui/card.tsx:9-12`) and these sections put a `CardContent` with an extra `pt-6` inside it (`settings/_sections/spending-rules-section.tsx:15`, `tax-reliefs-section.tsx:26`, `household-section.tsx:27`). The Card already pads 24px at the top, so the extra `pt-6` doubles it. The pattern is copied from card layouts that have a `CardHeader` above the content, and these sections have none. Fix: drop `pt-6` (or drop the Card wrapper when the content is a list), not a token change.

### Why existing reliefs are hidden

`TaxReliefsSection` renders only an "Edit tax reliefs" button plus a dialog (`settings/_sections/tax-reliefs-section.tsx:24-65`). Current values appear only inside the dialog (`TaxReliefsDialog` props `earnedIncomeRelief`, `nsmanRelief` at `:63-68`). Nothing lists them.

### Why the journal renders raw JSON

`TimelineList` prints `event.payload` inside `<pre>` (`src/features/investment-api/components/timeline-list.tsx:44-46`). `payload` is the opened sealed-box plaintext as a `string | null` (`src/features/investment-api/actions/journal-read.ts:34-65`, `journal-group.ts:7`). The server never parses it: the append API accepts an opaque `sealed` string (`src/lib/api-v1/schemas.ts:46`, route `src/app/api/v1/journal/route.ts:18-33`). So there is no per-event-type payload contract in the repo; any formatter must be generic (parse JSON, render keys and values, fall back to text) and must not invent field names. It is rendered by an async server component in Settings (`settings/_sections/journal-timeline.tsx`), which a client-side `PageViews` tab cannot host directly; the Wealth tab needs a query hook over `getJournalTimeline`.

### Display name: storage and zero-knowledge

- The household display name is sealed under `K_h` in `household_members.display_name` (`src/features/household/actions/member-name-actions.ts:17-20`, read by `decryptMemberNames` in `src/features/household/lib/member-names.ts`). `MemberNameCard` renders nothing when the household is locked (`src/features/household/components/member-name-card.tsx:19-21`).
- **Prefill from Google already exists.** `defaultDisplayName` takes `user_metadata.full_name`, falling back to the email local part (`member-names.ts:30-40`); `seedOwnDisplayName` reads it through `supabase.auth.getUser()` server-side and seals it under `K_h` when the row has none (`member-names.ts:48-58`), called on household load (`household-actions.ts:113-117`). The user menu uses the same field (`src/components/layout/user-menu.tsx:18`). No dependency is needed. The remaining problem is only that the name lives on a separate Settings > Household card.
- Profile data is plaintext columns `birth_year`, `is_nsman`, `residency_status` in `users_profile` (`src/features/profile/actions/profile-actions.ts:13,33-40`). Adding a `display_name` column there would add a new plaintext, user-editable personal field and needs a forward-only migration (`§6.3`).
- Finding on `§2.1`/`§5.1`: `§2.1` lists amounts, tickers, salary figures and account identifiers as the encrypted class, and a name is not in that list; the Google name is also already plaintext in Supabase auth metadata. A plaintext column is therefore arguably permitted but adds a new field, and `K_h` sealing already covers the only place the name is used for sharing. The spec's default path adds no column: the Profile section shows the display name field (the existing `MemberNameField`, sealed under `K_h`) when a household exists and is unlocked, otherwise a read-only line showing the account name from auth metadata with a link to Household. Prefill stays as implemented.

## UX critique (impeccable)

Method: the impeccable critique playbook (`critique.md` and `critique-rubric.md`, v4.9.2) applied to code only. The app needs a vault PIN, so no page was run; browser detector evidence (Assessment B) was not collected and sub-agent isolation was not available, so this is a single-context code review and its scores are provisional until the owner reviews the live pages. Surfaces: Home, Spending, Income, Wealth, Settings, Household. Scale is 0-4 per Nielsen heuristic.

### Heuristic scores (whole dashboard, current state, /40)

| #   | Heuristic                      | Score | Key issue                                                                                                                                |
| --- | ------------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Visibility of system status    | 3     | Skeletons and `QueryContent` states are good; Home deltas have arrows but no color, so good vs bad is not visible.                       |
| 2   | Match with the real world      | 2     | "Planner assumptions", "Advanced" and "Spending rules" in Settings read as system terms; "Review last month" does not say what it gives. |
| 3   | User control and freedom       | 3     | Dialogs and `?add=` close cleanly; Apple Pay in the Add menu navigates away from the page with no return cue.                            |
| 4   | Consistency and standards      | 1     | Wealth uses tabs, Spending and Income scroll, Settings uses a side list; the same kind of grouping has three patterns.                   |
| 5   | Error prevention               | 3     | Locked-vault and masked-amount guards exist (`canReveal`); reliefs hidden behind Edit invite blind edits.                                |
| 6   | Recognition rather than recall | 1     | Reliefs, rules and planner inputs are not visible where used; the user must remember which Settings section holds what.                  |
| 7   | Flexibility and efficiency     | 3     | Record search, `?add=` deep links and Home Add menu are good for repeat use.                                                             |
| 8   | Aesthetic and minimalist       | 2     | Doubled Card padding gaps, raw `<pre>` JSON, long single scrolls, a card on Home with no clear purpose.                                  |
| 9   | Error recovery                 | 3     | `DashboardError` with retry is consistent; journal shows "could not open" per event without a reason.                                    |
| 10  | Help and documentation         | 2     | Help is a link to the marketing FAQ; Apple Pay setup guidance is split between the capture page and the Add menu.                        |
|     | **Total**                      | 24/40 | Acceptable: significant improvements needed. Consistency (4) and recognition (6) are the weakest, which is exactly the IA problem.       |

### Cognitive load (rubric checklist, failures per surface)

| Surface   | Failed items                                                                                                    | Load        |
| --------- | --------------------------------------------------------------------------------------------------------------- | ----------- |
| Settings  | Minimal choices (8 sections), chunking (more than 4), hidden navigation (settings far from use), working memory | 4, high     |
| Spending  | Single focus (chart, owed, table, add panels in one scroll), progressive disclosure                             | 2, moderate |
| Wealth    | Minimal choices (Add, Edit, tabs, accordion plan on Overview), grouping (planner mixed into net worth)          | 2, moderate |
| Income    | Visual hierarchy (summary, chart, table, accordion in sequence), recognition (reliefs elsewhere)                | 2, moderate |
| Home      | Visual hierarchy (cards read as equal weight, no semantic color), single focus (review card)                    | 2, moderate |
| Household | Grouped well after spec 175; only the discovery gap (no nav entry before setup)                                 | 1, low      |

### Findings mapped to decisions

| ID  | Sev | Finding                                                                                                                                | Decision rows   |
| --- | --- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| C1  | P1  | Three page patterns (tabs, long scroll, side list) for the same job. Fix with one standard: `PageViews` + `?view=`.                    | D4, D5, D8      |
| C2  | P1  | Settings is organised by object type; related settings are far from their page (hidden navigation, working-memory load).               | D6, D7, D10-D13 |
| C3  | P1  | Existing reliefs only inside an Edit dialog (recognition failure).                                                                     | D12             |
| C4  | P2  | Raw `<pre>` JSON for journal payloads (minimalist design).                                                                             | D15             |
| C5  | P2  | Doubled card padding leaves an empty band at the top of two sections (CSS cause above).                                                | D10, D12        |
| C6  | P2  | Deltas have no semantic color, so Home gives no good/bad cue (visual hierarchy). `text-gain`/`text-loss` and `StatCard` tones exist.   | D1              |
| C7  | P2  | Review card has no stated purpose and mixes three domains.                                                                             | D2              |
| C8  | P2  | Apple Pay in the Add menu is setup plus a review queue, not an add action; it mixes jobs inside one control.                           | D3              |
| C9  | P2  | Planner pollutes Wealth Overview; Freedom card sits on Home while its inputs live in Settings (assets and planner are different jobs). | D6, D7, D11     |
| C10 | P2  | Household Settings section duplicates the Household page; the nav entry only appears after setup (discovery gap).                      | D13             |
| C11 | P3  | Advanced mixes two unrelated things with weak labels and no explanation; after the journal moves it is a single list.                  | D14             |
| C12 | P3  | Masked mode still shows direction arrows; once color is added the direction must not leak while amounts are hidden.                    | D1              |

### Strengths to keep

- Server-driven redirects with `?view=` preserved, and `?add=` deep links (`spending-views.ts:16-21`).
- `PageViews` panel mounting keeps hidden tabs from running queries (`page-views.tsx:7-12`).
- Zero-knowledge UX (reveal gate, privacy masks) is consistent across cards.

### Personas (red flags)

- Confused first-timer: cannot guess whether a tax relief is a "setting" or an "income" item; sees no result of editing reliefs until reopening the dialog.
- Distracted mobile user (375px): long single scrolls hide Transactions below the chart; tab rows keep it one tap away.
- Alex, impatient power user: wants Add and Plan inputs one tap from the data; today Planner assumptions cost three navigations.

### Impeccable guidance versus Fynfo conventions

No `DESIGN.md` exists, so the governing rules here are `AGENTS.md` section 4, the shipped tokens and spec 220/222. Points where impeccable's generic advice differs, and the call made:

- Impeccable favours at most 5 top-level nav items and 4 sibling choices per group; this spec follows it (5 nav items with Plan, 4 Settings sections).
- Impeccable generally prefers progressive disclosure for secondary content (spec 222's accordions). Owner feedback and the "no hidden values" finding (C3) outweigh it for reliefs and the planner: values are shown, edit actions are secondary.
- Impeccable would build new semantic color or typography tokens; Fynfo rule (spec 222 out of scope, this spec's brief) is no new colors, so the existing `gain`/`loss` tokens are used and nothing is added.
- Where any impeccable rule conflicts with a future `DESIGN.md`, `DESIGN.md` wins; none exists today, so nothing is overridden.

## Page-structure standard (proposed)

Applies to every dashboard domain page (Spending, Income, Wealth, Plan; Household keeps its goal-based layout):

1. One `PageHeader` with title, optional description, and at most one contextual Add control.
2. Views are `PageViews` tabs, one row, at most five labels. View state is the `?view=` query param, parsed by a per-page `parse<Page>View` that falls back to the default. Add and edit dialogs use `?add=` and `?edit=` as today.
3. Page scroll is minimal: each tab fits about one viewport at 1280x800, except tables and pagination, which may scroll. A view that does not fit splits into another tab.
4. No empty header gap: a `Card` with no `CardHeader` must not wrap content in a `CardContent` with `pt-6`; use content padding that matches `Card`'s own `py-6`, or no Card.
5. Values are shown before any edit control; edit is a secondary action next to the value.
6. Domain settings sit on the domain page (a tab or a sheet); Settings holds account-wide items only.
7. Semantic color only from existing tokens (`gain`, `loss`, `warning`); while amounts are hidden, direction cues are neutral.
8. Recording this standard in `DESIGN.md` or a standards document needs a separate owner OK and is not part of any slice here.

## Decision table

D1-D15 are the owner feedback points 1-15 in order. `K` keep, `M` move, `R` revert a 222 decision, `N` new.

| ID  | Feedback                                                           | Element                                     | Decision | Target                                                                                                                                                                                                 | Reason                                                                                                                |
| --- | ------------------------------------------------------------------ | ------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| D1  | 1: At a glance feels dull                                          | `LatestRecords` deltas                      | N        | Color deltas with `text-gain` / `text-loss` (and `StatCard` tones where the glance uses it); spending up reads as `loss`, income and assets up as `gain`; neutral when zero or when amounts are hidden | Tokens exist (`stat-card.tsx:18-21`, `badge.tsx:12-13`); no new colors. Direction must not leak under the mask (C12). |
| D2  | 2: Review last month unclear on Home                               | `ReviewMonthCard`                           | M        | Recommend: removed from Home; opened from a "Review month" button in the Spending Overview tab (Open question 2)                                                                                       | Cross-domain card with no stated reason on Home; Spending owns the spend side of the review.                          |
| D3  | 3: Why is Apple Pay in the Add menu                                | Add menu item "Apple Pay"                   | M        | Menu keeps Manual and Import statement. Apple Pay setup and Shortcut link live in Spending > Rules; a "Review captured (n)" banner appears on Spending only when the capture queue has items           | Apple Pay is a setup plus a review queue, not an add action. Capture route stays (Shortcut URL).                      |
| D4  | 4: chart and owed side by side                                     | `ExpenseChart`, `OwedSummary`               | R        | Spending > Overview: two columns on `lg`, one column below; owed card shown only when non-zero                                                                                                         | Reverts 222's stacked column; the owner liked the pairing.                                                            |
| D5  | 5: Spending as tabs, tabs as the standard                          | Spending page                               | R        | `PageViews` tabs: Overview / Transactions / Rules, `?view=`; standard above                                                                                                                            | Reverts 222's "no tabs, single scroll" for Spending, Income and Home sections.                                        |
| D6  | 6: Wealth polluted by planner                                      | `MonthlyPlan` accordion in Wealth Overview  | M        | Plan page (Open question 1), removed from Wealth                                                                                                                                                       | Planning allocates future income; Wealth reports what exists. Reverses 222's "planner under Wealth".                  |
| D7  | 7: planner on Home; combine freedom and planner                    | `FreedomCard`, `MonthlyPlan`                | M        | Recommend: Plan page with tabs Monthly plan / Freedom / Assumptions; Home keeps a one-line freedom summary that links to Plan (Open questions 1 and 3)                                                 | Both read the same assumptions; one place removes the cross-page jump. Home stays a glance.                           |
| D8  | 8: Income SPA-like                                                 | Income page                                 | R        | Tabs: Salary / Tax & CPF, `?view=` (existing `?view=tax` kept); Salary tab fits one screen plus table pagination                                                                                       | Reverts 222's accordion Tax & CPF.                                                                                    |
| D9  | 9: Settings nav confusing; display name in Profile, Google prefill | Settings sections; `MemberNameCard`         | M        | Four sections: Profile, Data, Advanced, Help. Profile gains the display name (existing field, prefilled from auth metadata as today)                                                                   | Account-wide items only. Prefill needs no new code or plaintext (see findings).                                       |
| D10 | 10: Spending rules under Spending, top gap                         | `SpendingRulesSection`                      | R        | Spending > Rules tab (merchant rules) with Apple Pay setup; padding fixed                                                                                                                              | Reverts 222's move to Settings. Gap cause: `pt-6` inside `Card` `py-6` (`spending-rules-section.tsx:15`).             |
| D11 | 11: Planner assumptions with the planner                           | `PlannerSection`                            | R        | Plan > Assumptions tab                                                                                                                                                                                 | Reverts 222's move to Settings.                                                                                       |
| D12 | 12: Tax reliefs under Income, listed, no top gap                   | `TaxReliefsSection`                         | R        | Income > Tax & CPF tab: reliefs listed with amounts and an inline Edit action (dialog kept); profile-incomplete state keeps its link to Profile                                                        | Reverts 222's move to Settings. Values are visible without pressing Edit (C3); gap fixed (C5).                        |
| D13 | 13: Settings > Household duplicates Household                      | `HouseholdSection`                          | R        | Removed from Settings. Profile shows a "Household" row linking to `PAGE_ROUTES.HOUSEHOLD` (which already holds `HouseholdSetup`)                                                                       | One owner for household. Keeps a discovery path while the nav item stays hidden until a household exists.             |
| D14 | 14: API callers fine; Advanced can be better                       | `AdvancedSection`                           | K        | Keep API callers in Settings > Advanced; Advanced becomes API callers only with a one-line purpose, empty-state copy, and a docs link (`docs/api/v1.md` content, if user-facing); no double padding    | The journal leaves (D15), so the section loses its mixed content; layout and clarity improve.                         |
| D15 | 15: Journal raw JSON, belongs in Wealth                            | `JournalTimeline`, `TimelineList`           | M        | Wealth > Journal tab; payload rendered as formatted cards (generic key/value rendering, text fallback, "could not open" with reason kept)                                                              | Journal records investment plans and verdicts; reverses 222's Journal-to-Advanced decision.                           |
| -   | -                                                                  | Nav                                         | N        | Nav: Home, Spending, Wealth, Income, Plan (if Open question 1 picks a Plan page); Household conditional as today                                                                                       | Five items stays within the rubric's limit.                                                                           |
| -   | -                                                                  | Capture route and queue                     | K        | `/dashboard/expenses/capture` unchanged                                                                                                                                                                | Shortcut URL (`routes.ts:9`).                                                                                         |
| -   | -                                                                  | Onboarding checklist, Home Add menu, search | K        | Unchanged                                                                                                                                                                                              | Not in feedback.                                                                                                      |
| -   | -                                                                  | Vault gate, PIN, privacy mask               | K        | Unchanged                                                                                                                                                                                              | `§2.1`, `§5.1`.                                                                                                       |

## What this reverses in 222, and what it keeps

Reversed, because the owner's use shows they hurt discovery and consistency:

- 222 "Settings holds everything": spending rules, planner assumptions, tax reliefs and household setup go back to their domain. Reason: recognition and consistency findings C1, C2, C3; settings are inputs to a domain and are used while looking at that domain.
- 222 "no page with tabs except Wealth, single scroll elsewhere": Spending and Income get `PageViews` tabs. Reason: the long scroll buried Transactions and the Tax view; tabs keep one concern per screen and give a single standard.
- 222 "chart above owed above transactions": chart and owed return to a side-by-side pair.
- 222 "Monthly plan collapsed inside Wealth": the planner leaves Wealth.
- 222 "Journal timeline under Settings > Advanced": the journal moves to Wealth.

Kept:

- Four-plus-conditional-Household nav and the Home/Spending/Wealth/Income names; the avatar menu (Settings, theme, logout).
- The single Settings page, with a smaller section list and `?section=`; Profile, Data, Advanced, Help.
- Contextual Add per page and the global Add on Home; snapshot dialog via `?add=snapshot`; `?add=` deep links.
- Onboarding checklist, anomaly banner, redirects of every old URL (extended below), the capture route, and zero data or encryption change.
- API callers in Settings > Advanced (owner confirmed).

## Target IA and URL scheme

Nav: **Home**, **Spending**, **Wealth**, **Income**, **Plan** (pending Open question 1), **Household** only when a household exists. Avatar: Settings, theme, logout.

| Page      | Route                    | Tabs (`?view=`)                                                     | Add control                 | Notes                                                                                                                                 |
| --------- | ------------------------ | ------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Home      | `/dashboard`             | none (glance)                                                       | Global Add menu             | Onboarding checklist, three glance cards with colored deltas, freedom summary line to Plan. No "Review last month" card (D2).         |
| Spending  | `/dashboard/spending`    | `overview` (default), `transactions`, `rules`                       | Add expense: Manual, Import | Overview: chart beside owed, anomaly banner, capture-queue banner, "Review month" button. Rules: merchant rules plus Apple Pay setup. |
| Income    | `/dashboard/income`      | `salary` (default), `tax`                                           | Add record                  | Salary: summary cards, chart, table. Tax & CPF: estimate, reliefs listed with inline Edit, profile link.                              |
| Wealth    | `/dashboard/wealth`      | `overview` (default), `holdings`, `dividends`, `history`, `journal` | Add: Snapshot, Trade        | Overview: summary cards, net-worth chart, category breakdown; no planner.                                                             |
| Plan      | `/dashboard/plan`        | `monthly` (default), `freedom`, `assumptions`                       | none                        | Planner, freedom projection and the assumptions that feed both (Open questions 1 and 3).                                              |
| Household | `/dashboard/household/*` | unchanged                                                           | unchanged                   | Owns create/join, member name edit (also surfaced in Profile), goals, invites.                                                        |
| Settings  | `/dashboard/settings`    | `?section=` `profile` (default), `data`, `advanced`, `help`         | none                        | Profile: personal details, display name, Household row. Advanced: API callers.                                                        |

### Redirects (all handled in server `redirect()` in the old page or route, preserving other params)

| Old URL                                                                                                                       | New URL                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `/dashboard/settings?section=spending-rules`                                                                                  | `/dashboard/spending?view=rules`                                                                                 |
| `/dashboard/settings?section=planner`                                                                                         | `/dashboard/plan?view=assumptions`                                                                               |
| `/dashboard/settings?section=tax-reliefs`                                                                                     | `/dashboard/income?view=tax`                                                                                     |
| `/dashboard/settings?section=household`                                                                                       | `/dashboard/household`                                                                                           |
| `/dashboard/settings?section=advanced` journal links                                                                          | `/dashboard/wealth?view=journal` (the `investments` redirect repointed); API callers stay on `?section=advanced` |
| `/dashboard/income?view=tax`                                                                                                  | unchanged (Tax & CPF tab); `?view=salary` or none is the default                                                 |
| `/dashboard/spending` (no view)                                                                                               | Overview tab                                                                                                     |
| `/dashboard/investments`                                                                                                      | `/dashboard/wealth?view=journal`                                                                                 |
| `/dashboard/expenses/capture`                                                                                                 | unchanged                                                                                                        |
| All other 222 redirects (`assets`, `equity`, `entry`, `salary`, `expenses`, `profile`, `settings/api-callers`, Home `?view=`) | unchanged, except `settings/api-callers` stays on Advanced                                                       |

`PAGE_ROUTES` gains `PLAN` (if adopted). `PROFILE` and `API_CALLERS` stay until a cleanup slice proves no importers remain.

## Solution shape

All slices are UI and routing only. No migration in the default path, no dependency, no change to encrypted payloads or to who can call which action. Moved components keep their actions, hooks and tests (import updates only).

### Off-limits until spec 230 lands

No slice may touch `src/features/auth/components/vault-unlock-flow.tsx`, `src/features/auth/components/vault-lock-context.tsx`, `src/features/auth/hooks/use-idle-lock.ts`, `src/features/investment-api/hooks/use-publish-on-unlock.ts` or `src/app/dashboard/layout.tsx`. The Wealth journal tab imports from the `investment-api` barrel but must not edit `use-publish-on-unlock.ts` or the barrel's export of it; if the barrel has to change, the slice lands after 230. Slices that touch the dashboard shell or navbar wait for 230 only if they need `layout.tsx`.

### Slices

Each slice owns the listed files; two slices never share a file, including `routes.ts` (only slice 228a edits it). Slices run in order; later slices only read earlier files.

| Slice                        | Scope                                                                                                                                                                        | Files owned                                                                                                                                                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 228a Foundations             | `PAGE_ROUTES.PLAN` key; shared `parse*View` helper pattern (each page owns its own parser); semantic delta helper for Home. No behavior change.                              | `src/lib/constants/routes.ts`, `src/features/overview/lib/delta-tone.ts` (new)                                                                                                                                                     |
| 228b Home polish             | Colored deltas, masked-neutral rule, freedom summary line, remove Review card from Home, repoint `?view=review` to Spending.                                                 | `src/features/overview/components/latest-records.tsx`, `src/app/dashboard/(overview)/dashboard-overview.tsx`, `src/app/dashboard/(overview)/home-views.ts`, `src/features/review/components/review-month-card.tsx`                 |
| 228c Spending tabs           | Tabs, side-by-side chart and owed, Rules tab with merchant rules and Apple Pay setup, capture-queue banner, "Review month" button, Add menu without Apple Pay; padding fix.  | `src/app/dashboard/spending/**`, `src/features/expenses/components/expense-entry.tsx`, `expense-chart.tsx`, `owed-summary.tsx`, `src/features/merchant-rules/**`, `src/app/dashboard/expenses/page.tsx`                            |
| 228d Income tabs and reliefs | Tabs, inline reliefs list with Edit, retire Tax reliefs Settings section.                                                                                                    | `src/app/dashboard/income/**`, `src/app/dashboard/salary/page.tsx`, `src/features/salary/**`                                                                                                                                       |
| 228e Wealth journal          | Journal tab with formatted cards and query hook; remove Monthly plan from Overview; repoint `investments` redirect.                                                          | `src/app/dashboard/wealth/**` (except `monthly-plan.tsx`, moved by 228f), `src/features/investment-api/components/**`, `src/features/investment-api/hooks/use-journal-timeline.ts` (new), `src/app/dashboard/investments/page.tsx` |
| 228f Plan page               | `/dashboard/plan` with Monthly / Freedom / Assumptions (or merged view per Open question 3); adopts `monthly-plan.tsx`; nav item; Home freedom link target.                  | `src/app/dashboard/plan/**` (new), `src/app/dashboard/wealth/monthly-plan.tsx`, `src/features/assets/**`, `src/components/layout/dashboard-navbar.tsx`                                                                             |
| 228g Settings and Profile    | Settings reduced to Profile, Data, Advanced, Help; display name and Household row in Profile; Advanced layout; redirects for retired sections; remove retired section files. | `src/app/dashboard/settings/**`, `src/features/profile/**`, `src/features/household/components/member-name-card.tsx`, `src/features/household/components/member-name-field.tsx`                                                    |

Notes on file ownership: 228c owns the merchant-rules feature files and 228g owns `settings/**` including `_sections/spending-rules-section.tsx`, `planner-section.tsx` and `tax-reliefs-section.tsx` (deleted there once their destinations ship); 228g runs last so those deletions follow the destination slices. Until 228g, the redirects for `?section=` retired values are not active and the old sections keep working, so each earlier slice ships green on its own. 228b to 228e may run in parallel only if their owned files stay disjoint; 228f and 228g are sequential.

## Test plan

- Redirect tests (server page tests, as in 222): every row of the redirect table, including preserved `?add=` and `?view=` params; `/dashboard/expenses/capture` renders unchanged and `PAGE_ROUTES.EXPENSE_CAPTURE` value is asserted.
- Page tests per slice: each `parse<Page>View` falls back to the default for unknown values; tabs render in `PageViews` with `aria-pressed`; switching a tab updates `?view=` and keeps `?add=`.
- Home: delta tone helper (up/down/zero/hidden) including the spending-up-is-loss rule; masked mode renders neutral and no arrow.
- Spending: Overview renders chart and owed in one grid; owed hidden when zero; Add menu has exactly Manual and Import; Rules tab shows the Apple Pay link to `PAGE_ROUTES.EXPENSE_CAPTURE`.
- Income: Tax tab lists reliefs without opening the dialog; hidden-amounts state asks to reveal before edit.
- Journal: formatter test over JSON object, nested JSON, non-JSON text, null payload ("could not open"); no `dangerouslySetInnerHTML`.
- Settings: four sections; `?section=` retired values redirect; Profile shows the display name field when the household is unlocked and the read-only account name otherwise.
- Moved components keep their existing tests (import updates only). Gates per slice: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build`.
- Manual (owner, 375px and desktop): each tab fits one screen except tables; no empty band at the top of any section; delta colors readable in light and dark; masked mode neutral.

## Out of scope

- Any change to encryption, PIN, DEK, `K_h`, recovery key, vault unlock or idle-lock flows (spec 230 owns those files).
- Capture flow, OCR, import logic and dedup (specs 221, 223, 214); the capture route and its queue UI.
- New dependencies, new design tokens or colors, typography.
- A migration or a plaintext display-name column (only if the owner picks Open question 5 B or C, under a separate approval).
- Recording the page-structure standard in `DESIGN.md` or any standards document (governance edit, separate owner OK).
- Household feature changes beyond removing the Settings duplicate and adding the Profile link; admin pages; `/api/v1/*` behavior.
- Deleting features. Everything is moved or merged; only duplicated UI and the Review card placement change.

## Acceptance

- [ ] Per slice: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green (`/next-verify`).
- [ ] Redirect tests cover every row in the redirect table and every 222 redirect still passes.
- [ ] Spending, Income, Wealth and Plan each use `PageViews` with `?view=`; no page has more than one tab row; Settings has four sections.
- [ ] Home deltas use `gain`/`loss` tokens and are neutral when amounts are hidden.
- [ ] Existing reliefs are visible on Income > Tax & CPF without pressing Edit.
- [ ] The journal renders as formatted cards on Wealth > Journal; no `<pre>` JSON.
- [ ] No Card in the changed pages has the doubled top padding.
- [ ] No file listed under "Off-limits until spec 230 lands" is modified.
- [ ] No new `any`, `console.log`, `eslint-disable`, dependency or migration.
- [ ] Manual owner check at 375px and desktop as in the test plan.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: navigation, bookmarks and where settings live. No data, encryption or schema change in the default path, so no data-loss path.
- **Main risks**: broken bookmarks and `?section=` links (redirect tests); the Apple Pay Shortcut URL (explicitly unchanged); the journal payload shape being unknown (generic formatter with text fallback); the async server journal component needing a client query hook; five nav items and a Plan page the owner has not yet chosen; direction leaking under masking (neutral-when-hidden rule); reversing 222 may feel like churn.
- **Reversibility**: each slice is UI and routing and reverts with one `git revert`; old route keys and the old Settings sections stay until 228g.
- **Backout plan**: revert the offending slice commit, which removes its redirects with it. No migration to roll back.

## Open questions

- [ ] Q1: Where does the Plan live? Options: (A, recommended) its own `/dashboard/plan` page and nav item; (B) a section on Home under the glance cards; (C) a tab under Wealth. A keeps Home a glance and Wealth clean; B matches the owner's first instinct but lengthens Home; C re-creates the pollution. Owner: Clarence. A: A (own /dashboard/plan page and nav item)
- [ ] Q2: Where does "Review last month" go? Options: (A, recommended) a button in Spending > Overview opening the existing sheet; (B) an Income tab; (C) removed. Owner: Clarence. A: A (button in Spending > Overview)
- [ ] Q3: Merge the freedom calculator and the monthly planner into one view? Options: (A, recommended) one Plan page with tabs Monthly plan / Freedom / Assumptions sharing one assumptions store; (B) one scrolling view with both side by side on desktop; (C) keep separate surfaces. Owner: Clarence. A: A (one Plan page, tabs Monthly plan / Freedom / Assumptions, shared assumptions store)
- [ ] Q4: Where does Apple Pay setup live? Options: (A, recommended) Spending > Rules tab (setup and Shortcut link) plus a conditional "Review captured" banner; (B) Settings > Advanced; (C) keep it in the Add menu. Owner: Clarence. A: A (Spending > Rules tab plus conditional Review captured banner)
- [ ] Q5: Display-name approach? (A, recommended) no new storage: show the existing `K_h`-sealed household name field in Profile when a household exists and is unlocked, read-only account name from auth metadata otherwise; Google prefill already works. (B) account-level name in a new column encrypted under the DEK (migration, separate approval). (C) plaintext column in `users_profile` (migration, new plaintext personal field; not recommended). Owner: Clarence. A: A (no new storage)
- [ ] Q6: Should the Household nav item become always visible to fix discovery, instead of the Profile row (D13)? Spec 222 hid it by owner decision. Owner: Clarence. A: Keep the Profile Household row; nav item stays hidden until a household exists
- [ ] Q7: Do your investment tools write a fixed JSON shape for each journal event type (plan, sell flag, verdict, decision)? If yes, share it so the Journal tab can show labeled fields instead of the generic key/value rendering. Owner: Clarence. A: Unanswered; ship the generic labeled key/value rendering, refine later if the owner shares the shapes
- [ ] Q8: Is the page-structure standard acceptable as stated, and do you want it recorded in `DESIGN.md` (a separate governance edit)? Owner: Clarence. A: Unanswered; the standard applies to this spec's pages; DESIGN.md is not edited (separate governance edit)
