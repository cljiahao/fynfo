---
id: '236'
slug: wealth-journal-income-clarity
area: feature
status: shipped
author: Claude Code
created: 2026-12-24
approved: 2026-12-24
shipped: 2026-12-26
impl_pr: 'direct to main, ad9fed9'
supersedes: # none; replaces the generic journal rendering of spec 228 and its inline reliefs card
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
constitution_overrides: # SOFT only; HARD requires governance/ spec first
  - section: '§2.5'
    reason: 'Wealth and Income are already client views (query hooks, tab state). No new client boundary at page level.'
---

# Spec 236: Clearer Wealth tabs, a readable journal, one place for tax reliefs

## Problem

Owner review, 2026-12-24. Wealth has two histories, monthly balances under a tab called History and trades under a card called Trade History, and nothing says which is which. The Journal prints every field an investment tool sends, so the one line that matters, what to buy, is buried. Income > Tax & CPF offers three ways to edit the same reliefs and shows them three times.

## Constitution check

- Satisfies: `§1.1`, `§2.1` (journal entries are opened in the unlocked session exactly as today), `§2.2` (no new mutation), `§2.4`, `§2.6`, `§2.7`, `§3.2` (no new dependency), `§3.4`, `§4.1`.
- Overrides: `§2.5` SOFT, see frontmatter. No `HARD` rule is touched.

## Findings (at `d55dc7c`)

- The two histories hold different things. A snapshot is one total per category per month, typed by the owner, covering everything including savings and pension. A trade is one buy or sell of one stock. Net worth reads snapshots; holdings, dividends and deployment read trades. Neither can replace the other.
- The journal accepts four event types: plan, sell flag, verdict and decision. The owner's screenshot shows a decision from atlas. No journal write was found in the local ballast or acciaux source, so the tab's description, "Plans, sell flags and verdicts", probably names things that never arrive.
- `formatJournalPayload` renders any JSON generically. The screenshot's entry has Schema, Week, As of, Caps, Cap sources, and Decisions with Ticker, Market, Kind, Action, Amount, Reasons and Sources.
- The exact JSON keys were not seen, only labels. `humanizeKey` in `format-journal-payload.ts` maps every spelling (`amount_sgd`, `amountSgd`) to one label (`Amount sgd`), so matching on that label does not depend on the raw spelling.
- Its week, 2026-W51, ended on the Sunday it was written. A rule of "same ISO week" would retire it within hours.
- `SalarySummary` already lists every relief in the breakdown of each column and has its own `TaxReliefsDialog`. `TaxReliefsList` repeats both.

## Solution shape

### 236a. Wealth names and Journal

Labels change, URLs do not (`?view=history`, `holdings` and `journal` keep working).

| Now               | New         | One-line description on the page            |
| ----------------- | ----------- | ------------------------------------------- |
| Overview          | Overview    | unchanged                                   |
| History           | Balances    | What you had in every account, once a month |
| Holdings & trades | Investments | The stocks you own, and each buy and sell   |
| Dividends         | Dividends   | unchanged                                   |
| Journal           | Decisions   | What to do this week, and past decisions    |

- Tab order: Overview, Balances, Investments, Dividends, Decisions. Whole-wealth views first, stock views after.
- Card titles: History becomes Monthly balances; Trade History becomes Trades. The Add menu reads Monthly balance and Trade.
- Visible wording on the monthly table and form: `Snapshot` becomes `Monthly balance` in titles, buttons, labels, the empty state and messages (`Edit snapshot` to `Edit monthly balance`, `Delete Snapshot` to `Delete monthly balance`, `Add Monthly Snapshot` to `Add monthly balance`, `Refresh history` to `Refresh balances`). Code names, query keys and URLs keep `snapshot`. The marketing page and chart empty state are not changed.

Decisions tab:

- **To do** at the top: one card per actionable decision in the newest decision entry, if that entry is at most seven calendar days old in Singapore time, by the entry's own date. The newest entry always wins; its ISO week is not used. Example shape: `Buy META`, then market and amount (Singapore dollars, from the `Amount sgd` field), then the first reason cut to two lines.
- `Why` opens the remaining reasons and the source links. Sources become links only when they are valid `http` or `https` URLs, opened with `rel="noopener noreferrer"`.
- Schema, caps, cap sources and kind are not shown. Dates read like `20 Dec 2026`, in Singapore time.
- Nothing actionable in the newest entry: "Nothing to do this week." Newest entry older than seven days: "No decision in the last 7 days", with its date.
- **Past decisions** below: one line per entry (date, then `Buy META` or `No action`), newest first, ten at a time, opening to the same detail. Plans, sell flags and verdicts, if any ever arrive, are in the same list by date, titled with their type and ticker. Every row opens to its detail; the old date-grouped regions go.
- Actionable means action `buy` or `sell`, in any letter case. Any other action is listed as no action, with its own word shown.
- A Zod schema in `src/features/investment-api/lib/decision-view.ts` reads the payload leniently. Keys are compared by their `humanizeKey` label, so the raw spelling does not matter: unknown fields are ignored and missing optional ones omitted. Any entry that does not match, and every non-decision event, uses today's generic view behind `Details`. If the newest decision entry is unreadable or does not match, the top says "The latest decision could not be summarised" with `Details`. It never falls back to an older entry, and never says there is nothing to do.
- Every ticker, amount and reason is masked while amounts are hidden, as now. Source links are not rendered as links while hidden, because an address can carry the ticker.
- Fynfo cannot know whether the owner acted, so the card says nothing about done or not done.

What atlas should send (proposal only; atlas is another repository and needs its own scope):

- Fynfo works with what atlas sends today, so nothing blocks on this.
- Worth adding: `summary`, one plain sentence of at most 140 characters per decision. Fynfo shows it in place of the first reason when present.
- Worth stopping: more than three reasons per decision. Caps and cap sources can stay for audit; Fynfo hides them.

### 236b. One place for tax reliefs

- `TaxReliefsList` and both `+ Reliefs` buttons go. One quiet line sits above the two columns: `Tax reliefs`, the total, and an `Edit` button that opens the existing dialog.
- The breakdown in each column stays and is where reliefs are read.
- The total is reliefs before the statutory cap. When the estimate is unavailable but profile and reliefs have loaded, the line still shows with Edit and reads `Total unavailable`; `SalarySummary` offers no way to edit in that case today, and the removed card did.
- Loading, error, incomplete-profile and unsupported states come from `SalarySummary`, which already has them. For a non-resident the line says no personal reliefs apply and has no Edit button. While amounts are hidden the total is masked and Edit does nothing, as now.

## Amendment 1 (approved 2026-12-24)

Origin: owner, 2026-12-24. NSman relief belongs with the tax reliefs, not on the Settings main tab. (owner approved 2026-12-24)

### 236b: NSman moves into the reliefs dialog

- The NSman checkbox leaves Settings > Profile and becomes an editable row in `TaxReliefsDialog`, replacing the read-only `NSMan Relief` line. Earned income relief stays automatic from birth year. Birth year and tax residency stay in Settings > Profile. The setting is moved, not deleted: `is_nsman` stays on the profile because the tax estimate, the investment view and backup/restore read it.
- Two narrow saves on `users_profile`, so neither form can overwrite the other: the profile form writes only `birth_year` and `residency_status`, a new action writes only `is_nsman`. Both keep the Zod check and the signed-in user check the profile save has today (`requireDbContext`, §2.2). Open, not covered by this approval: whether to add a vault check. The profile save has none today (these columns are not encrypted), and this amendment adds none. No migration. Backup and restore keep the field.
- The new save refreshes the profile query, so the estimate follows.
- The dialog's total follows the checkbox at once. Confirm saves only what changed. If either save fails the dialog stays open with the entered values and an error, and Confirm can be retried. While amounts are hidden the checkbox is disabled and nothing saves.
- Non-residents see no reliefs in the dialog, as today, so no NSman row either.
- The FAQ in `src/features/marketing/constants.ts` stops saying NSman status comes from the profile.

### Replaces

- In 236b, "opens the existing dialog": the dialog gains the NSman row and the save behaviour above.
- In Constitution check, "`§2.2` (no new mutation)": there is one new server action.
- In Risk & reversibility, "display only" for 236b: it now writes `is_nsman`. There is still no schema change, and a revert needs no data change.

### Files added to 236b

`src/features/salary/components/tax-reliefs-dialog.tsx`, `src/features/profile/{components/profile-form.tsx,actions/profile-actions.ts,hooks/*,schemas.ts,types.ts,index.ts}`, `src/features/marketing/constants.ts`, `test/features/profile/**`, `test/features/privacy/profile-salary-submit-visibility.test.tsx`, `test/features/salary/tax-reliefs-dialog.test.tsx`, `test/features/query-refresh.test.tsx`.

### Acceptance added

- [ ] Tests: saving the profile form leaves `is_nsman` untouched, and saving NSman leaves birth year and residency untouched, in both orders
- [ ] Tests: a failed save keeps the dialog open
- [ ] Tests: hidden amounts block the NSman save
- [ ] Tests: restore still round-trips `is_nsman`
- [ ] Settings shows no NSman control

## Files

| Slice | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 236a  | `src/app/dashboard/wealth/**`, `src/features/assets/components/{snapshot-table,snapshot-form}.tsx`, `src/features/equity/components/trade-table.tsx`, `src/features/investment-api/components/{journal-tab,timeline-list,journal-fields}.tsx`, new `src/features/investment-api/{components/decision-card.tsx,lib/decision-view.ts}`, `test/pages/wealth-*`, `test/features/investment-api/{timeline,journal-masking}*`, `test/features/privacy/equity-visibility.test.tsx`, `test/features/equity/{equity-ui,trade-history-currency}.test.tsx`, `test/features/assets/snapshot-*`, `test/features/privacy/snapshot-draft-visibility.test.tsx`, `test/features/privacy/zero-value-cells.test.tsx`, the failed-reads test, new tests |
| 236b  | `src/app/dashboard/income/**`, `src/features/salary/components/{salary-summary,tax-reliefs-list,index}*`, `test/pages/income-*`, `test/features/salary/tax-reliefs-list.test.tsx`, `test/features/salary/salary-interactions.test.tsx`, `test/features/privacy/salary-relief-visibility.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Independent of each other.

## Out of scope

- Merging or migrating snapshots and trades. Any change to `/api/v1/*`, sealing, or what Fynfo publishes.
- Changing atlas. Placing, tracking or confirming trades.
- Relief rules and tax calculations.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Tests: snake case and camel case keys give the same card
- [ ] After deploy, the owner confirms the newest real entry shows as a card and not the generic view
- [ ] Old Wealth links land on the renamed tabs
- [ ] Tests, with invented figures: buy and sell cards; no action; older than seven days; two recent entries; newest entry unreadable or of unknown shape shows the notice and no cards; non-http source is plain text; everything masked when amounts are hidden
- [ ] Tax & CPF has exactly one control that opens the reliefs dialog; tests cover resident, non-resident, hidden, loading, error and an unsupported estimate
- [ ] Manual at 375px and 1280px, light and dark: the to-do card fits one phone screen; tabs scroll in one row; no sideways page scroll

## Risk & reversibility

- **Blast radius**: display only. The worst case is a decision summarised wrongly; `Why` and `Details` keep the full text one tap away.
- **Reversibility**: a plain git revert per slice; no data or schema change.
- **Backout plan**: revert the slice's commits.

## Open questions

- [x] Q1: Keep both under Wealth, renamed Balances and Investments, instead of splitting them into two pages? — Owner: Clarence — A: Recommended yes. (owner approved 2026-12-24)
- [x] Q2: Rename Journal to Decisions and show only what to do, with the reasons one tap away? — Owner: Clarence — A: Recommended yes. (owner approved 2026-12-24)
