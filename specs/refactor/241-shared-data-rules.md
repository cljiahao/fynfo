---
id: '241'
slug: shared-data-rules
area: refactor
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-26
approved: 2026-12-26 # YYYY-MM-DD, set on approval
shipped: 2026-12-27
impl_pr: https://github.com/cljiahao/fynfo/commit/f56170f76b5e8a7c077abc45192bfbf9a4350131
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.6'
  - '§2.7'
  - '§3.1'
  - '§4.1'
  - '§4.2'
constitution_overrides: []
---

# Spec 241: One shared function for each data rule

## Problem

The same data rules (cents, amount text, currency, merchant names, category names, dates, money
display) are written out many times, and some copies disagree. A change in one place does not reach
the others: the expense paste box and the capture route read the same category differently, and a
typed `1,200` is silently cleared.

Owner, 2026-12-26: "look into the other parts of the code to ensure its reusing same functions so
that when we change something it uses the same rules or functions. like the currency or the price
extraction etc." and "ok, draft the spec once the check is done". This authorises the draft only.

Builds on spec 240 (tolerant capture amount text). 240 lands first. Line numbers below are at
`c6d36f5`; recheck them after 240. Paths are under `src/` unless shown otherwise.

## Constitution check

- Satisfies: `§2.1` (pure functions on already-decrypted values; no payload or crypto change),
  `§2.6` (shared helpers in `src/lib`, which imports nothing from features), `§2.7`, `§3.1` (no
  dependency), `§4.1`, `§4.2`.
- Overrides: none. No migration, no API or stored-format change.

## Solution shape

### Shared modules

| Module                                    | Exports                                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `lib/amount-text.ts` (new)                | `amountFromText(text): number` = `Number(text.replaceAll(',', ''))`                                                  |
|                                           | 240's tolerant parser and currency-token table, moved from `lib/capture-fields.ts`, names and behaviour as 240 lands |
|                                           | `parseTypedNumber(text, currency?: 'SGD' \| 'USD'): number \| null` for typed fields                                 |
| `lib/money.ts` (new)                      | `toCents(amount)` = `Math.round(amount * 100)`; `fromCents(cents)`; `round2(value)` = `toCents(value) / 100`         |
| `lib/merchant-name.ts`                    | `normalizeMerchant(value): string`: NFC, trim, collapse spaces, lower case, NFC                                      |
| `lib/dates.ts` (new)                      | `localToday(now?)`, `localMonth(now?)`, `singaporeToday(now?)`, `singaporeMonth(now?)`                               |
|                                           | `ISO_DATE` (date or timestamp), `ISO_DAY` (date only)                                                                |
| `lib/utils/currency.ts`                   | `formatAmount(n)` `1,200.00`; `formatSGDCode(n)` `SGD 1,200.00`; `formatSGDCents(cents)` (exact, BigInt)             |
| `features/expenses/lib/category.ts` (new) | `resolveCategory(text): ExpenseType \| null` (needs the feature's types, so not in `lib`)                            |

`fromCents` is used only where a file is already being edited; `/ 100` carries no rule.

### Part A: no visible change

Write the helper tests first. For each family, compare the old expression with the helper over the
listed edge inputs, then replace.

| Copy                         | Where (`features/`)                                                                                                                                                                                                                                                                                                                                                                        | Differences and result                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cents                        | four local `toCents`: `household/components/goal-summary.tsx:51`, `household/lib/{goal-stats.ts:184,shared-spending.ts:32,spending-stats.ts:9}`                                                                                                                                                                                                                                            | identical                                                                                                                                                                                           |
| inline `Math.round(x * 100)` | `expenses`: `components/split-dialog.tsx`, `lib/{capture-inbox,expense-anomalies,expense-chart,split-amounts}.ts`; `import-review/lib/saved-matches.ts`; `investment-api/lib/view-cashflow.ts:121`; `profile/lib/export-validation.ts`; `review/lib/{budget-reserve,monthly-review}.ts`                                                                                                    | identical; percentages are not cents and stay                                                                                                                                                       |
| two decimals                 | `investment-api/lib/{view-cashflow.ts:48,view-portfolio.ts:54,view-tax.ts:61}`, `overview/lib/glance.ts:33`, `equity/lib/dividend-scan.ts:190`                                                                                                                                                                                                                                             | the three views turn `-0` and `NaN` into `0`: keep their `\|\| 0` at the call. Others have none; `trade-form.tsx:134` stays                                                                         |
| comma amount text            | `import-review`: `lib/import-selection.ts:40,90`, `lib/merchant-groups.ts:28`, `lib/statement-guards.ts:52`, `lib/statement-layouts/{dbs-app.ts:44,hsbc.ts:84}`, `lib/statement-parser.ts:156-157`, `components/statement-row-card.tsx:115`; `investment-api/lib/decision-view.ts:57`                                                                                                      | `amountFromText` then `toCents`. `''` gives 0 and junk gives `NaN` as today; callers keep their guards                                                                                              |
| merchant name                | `expenses/lib/merchant-category.ts:4`, `import-review/lib/merchant-key.ts:6`, `import-review/lib/import-selection.ts:60`, `import-review/lib/statement-parser.ts:503`, `merchant-rules/lib/matching.ts:4`                                                                                                                                                                                  | only `matching.ts` does NFC; the helper does, so a decomposed `Café` now equals a composed one. `statement-parser` does not trim; trimming can only add a duplicate flag for `Cafe ` against `Cafe` |
| device-local today or month  | `format(new Date(), ...)` in `assets/hooks/use-snapshot-editor.ts`, `equity` (`dividend-form`, `trade-form-defaults`), `expenses` (`editable-expense-row`, `expense-quick-add`, `expense-table`, `quick-add-date-field`), `household` (`add-contribution-dialog`, `record-payment-dialog`, `shared-spending`), `review/components/monthly-review.tsx`, `salary/components/salary-form.tsx` | identical                                                                                                                                                                                           |
| Singapore today or month     | `expenses/components/expense-anomaly-review.tsx:47`, `expenses/lib/expense-chart.ts:15`, `investment-api/lib/view-cashflow.ts:221`, `investment-api/lib/decision-view.ts` (`CALENDAR_DAY`), `overview/components/latest-records.tsx:84`, `review/lib/last-month.ts:2`                                                                                                                      | year padding differs only before year 1000; the helper pads                                                                                                                                         |
| ISO date regex               | `equity/schemas.ts:3`, `expenses/schemas.ts:9`, `household/schemas.ts:25` (`ISO_DATE`); `household/schemas.ts:50,128`, `investment-api/lib/view-planning.ts:59` (`ISO_DAY`)                                                                                                                                                                                                                | identical; only the regex moves, each schema keeps its own refinements and limits                                                                                                                   |
| exact cents display          | `expenses/components/expense-anomaly-review.tsx:41`, `review/components/budget-reserve-worksheet.tsx:34`                                                                                                                                                                                                                                                                                   | identical (`formatSGDCents`)                                                                                                                                                                        |
| held-entry typed amount      | `expenses/components/capture-confirm.tsx:46-53`                                                                                                                                                                                                                                                                                                                                            | use `captureAmountSchema` on the trimmed text; same accept set, tested                                                                                                                              |

The comment at `merchant-category.ts:3` is wrong (`capture-id.ts:16` does not collapse spaces) and
goes with the function.

### Part B: visible changes

| Input                                         | Today                                    | After                                                   |
| --------------------------------------------- | ---------------------------------------- | ------------------------------------------------------- |
| Typed (trade, relief) `1,200`, `$1,200`       | cleared on leaving the field, no message | 1200                                                    |
| Typed, relief field (SGD) `S$12`              | cleared                                  | 12                                                      |
| Typed, trade fields `S$12`, `US$12`           | cleared                                  | text kept, error shown                                  |
| Typed `12 dollars`, `1,20`                    | cleared                                  | text kept, error shown, trade cannot be saved           |
| Paste `S$12.50`, `SGD 12.50`, `12.50 SGD`     | becomes item text                        | amount 12.50                                            |
| Paste `US$12`, `€12`, `12 USD`                | becomes item text                        | "Foreign currency: enter the SGD amount", row not saved |
| Paste `-S$12`, `(S$12)`                       | becomes item text                        | refused as a credit                                     |
| Paste `12.345`                                | accepted as 12.345                       | refused: invalid amount                                 |
| Paste `2026/04/12`, `12-Apr-2026`, `31/12/26` | becomes item text                        | date; two-digit year is 20yy, day first                 |
| Paste category `Food and Drink`               | becomes item text                        | Food & Drink                                            |
| Shortcut `cat` = `Food`, `fooddrink`, `bill`  | no category (falls back to history)      | resolved                                                |
| Import screens `SGD 1200.00`                  | no thousands separator                   | `SGD 1,200.00`                                          |
| Capture screens `1200.00`                     | no thousands separator                   | `1,200.00`                                              |
| Dividend breakdown USD figure                 | `$1,200.00`                              | `US$1,200.00`                                           |

**Typed numbers** (`lib/utils/numeric-input.ts`, `components/numeric-input.tsx`):

- Accept digits or comma thousands in groups of three, any number of decimals (shares and unit
  prices need more than 2), zero, and partial `1.` and `.5` as today.
- A bare leading `$` means "this field's currency". `S$` or `SGD` is accepted only when the field
  says `currency="SGD"`, `US$` or `USD` only when it says `currency="USD"`. With no prop, a named
  currency is an error, so a foreign figure is never read as SGD or the reverse.
- The error appears on leaving the field, not while typing, and the text stays. It is also set with
  `setCustomValidity`, so the surrounding form refuses to submit (the trade form has no
  `noValidate`). Without this, unreadable fees would save as 0 (`trade-form.tsx:184`).
- Hiding amounts clears the kept text, so an unreadable figure does not stay on screen.
- `relief-row.tsx` passes `currency="SGD"`. An unreadable relief still counts as 0, as today, with
  the error beside it.
- `trade-form.tsx` needs a small edit, so that the fee auto-fill doesn't replace unreadable text in
  the fee box. A share count also accepts `$100` as 100.

**Paste** (`features/expenses/lib/paste-parser.ts`, `constants.ts:100-111`):

- Amounts go through 240's parser, with `12.` and `.5` normalised first so they still work.
- A column is read as money only when its token is `$`, an entry of 240's table or a listed common
  ISO code. `2 pax` and `5 Star` stay item text, unlike 240's "any three letters is a code".
- A foreign column is never used as the amount, even when another column has one. New issue code
  `FOREIGN_CURRENCY`, with its message in `expense-quick-add.tsx:480-488`.
- Two-digit years follow the existing day-first rule, including the swap when only US order is
  possible.

**Category:** `resolveCategory` accepts whatever either copy accepts today (`capture.ts:44-62`,
`paste-parser.ts:50-69`): same words with `and`, `&` or spaces, the same letters run together, then
a label prefix of at least 2 characters (first in list order).

**Display:** replace the inline text in `import-review/components/` (`import-action-bar.tsx:118`,
`import-complete.tsx:53`, `import-outcome.tsx:39`, `merchant-group-card.tsx:50`,
`ready-section.tsx:44`, `statement-reconciliation-notice.tsx:8-9`, `statement-row-card.tsx:190,217-218`,
`captured-match-summary.tsx:31`, `unmatched-captures.tsx:57`) and `expenses/components/`
(`capture-confirm.tsx:346`, `capture-inbox.tsx:51`, `capture-queue-panel.tsx:58`). Hidden amounts
stay hidden. `formatUSD` is removed (in slice 2c); its one caller (`dividend-breakdown-panel.tsx:111`) uses
`formatCurrency(x, 'USD')`. Text used as input values or parser input (`dbs-app.ts:135`) stays.

### Kept separate on purpose

- `deriveCaptureId` (`expenses/lib/capture-id.ts:9`) and `captureDedupeTag`
  (`lib/capture-ingest.ts:69`) normalise merchants their own way. Changing them changes stored ids
  and breaks duplicate detection.
- Bank layout regexes and date formats: each describes what one bank prints.
- The typed SGD amount of a held capture stays strict (spec 240).
- `review/lib/budget-reserve.ts:12` allows zero and 14 digits, a different rule.
- `merchantKey`'s suffix stripping and `merchant-rules` word splitting are matching rules, not the
  name normaliser.
- Limits and refinements in schemas that also read stored data.
- Calendars: device-local stays device-local, Singapore stays Singapore. The UTC "today" in
  `use-publish-on-unlock.ts:44`, `use-freedom-inputs.ts:185`, `distributions-section.tsx:59` and
  `dividend-summary.tsx:74` also stays; changing it would change results near midnight.

### Guard against new copies

`test/lib/shared-rules.test.ts` reads `src/**` and fails on these outside their home module, with a
short allow-list that carries a reason per entry: `function toCents` or `const toCents =`;
`replaceAll(',', '')` or `replace(/,/g`; `timeZone: 'Asia/Singapore'`; `format(new Date(), 'yyyy-`;
the literal `\d{4}-\d{2}-\d{2}(T.*)?`. `statement-parser.ts:343` keeps the number as text and is
allow-listed. It does not try to catch every `Math.round(x * 100)`, which
is also how percentages are written.

Recommended over ESLint: `no-restricted-syntax` is already configured (`eslint.config.mjs`), so
adding per-file exceptions means repeating its existing entries in override blocks.

## Slices

One builder each, under about 150 tool calls. Within a slice, commit Part A before Part B.

| Order | Slice           | Files                                                                                                                                                                                         |
| ----- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Foundation      | the `lib` modules above, `lib/capture-fields.ts`, `lib/capture-ingest.ts` (imports), helper tests                                                                                             |
| 2a    | Expenses        | `features/expenses/**`                                                                                                                                                                        |
| 2b    | Import review   | `features/import-review/**`                                                                                                                                                                   |
| 2c    | Everything else | `features/{assets,household,investment-api,merchant-rules,overview,profile,review,salary/components/salary-form.tsx,equity}` except `trade-form.tsx` and merchant-rules UI; drops `formatUSD` |
| 3     | Typed and guard | `lib/utils/numeric-input.ts`, `components/numeric-input.tsx`, `relief-row.tsx`, the guard test                                                                                                |

2a, 2b and 2c share no file and can run in parallel after 1. 3 is last so the guard sees the
result.

## Out of scope

- `<input type="number">` fields, including the planner's `Number(...) || 0` handlers
  (`planner-inputs.tsx`, `planner-settings-sheet.tsx`, `planner-results-content.tsx`,
  `planner-expenses-field.tsx`). The browser already withholds unreadable text from the script, so
  a shared text parser never sees it. Changing them means converting each to a text field, which is
  its own spec.
- New currencies, exchange rates, or storing a currency on expenses.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Helper tests compare old and new behaviour on `''`, junk, `-0`, `NaN`, `1.005`, `1,200.50`,
      12-digit values, decomposed accents, and both sides of Singapore midnight
- [ ] One test per row of the Part B table
- [ ] `deriveCaptureId` and `captureDedupeTag` outputs are pinned by tests and unchanged
- [ ] Existing tests change only where the Part B table says behaviour changes
- [ ] Manual: type `1,200` and `12 dollars` in a trade and a relief; paste `US$12`; check an import
      review with amounts hidden and shown

## Risk & reversibility

- **Blast radius**: money totals, import duplicate detection, paste entry, trade and relief entry.
- **Reversibility**: `git revert` per slice (revert 2 and 3 before 1). No stored data changes.
- **Risks**: a wrong helper reaches many screens at once (hence tests first). Stricter paste
  refuses rows that save today (3 or more decimals). A label prefix can pick a category the writer
  did not mean; it is editable.
- **Assumption**: statement descriptions are already trimmed when duplicates are compared.
- **Assumption**: 240 ships as drafted; if its parser differs, slice 1 follows what landed.

## Open questions

- [x] Q: Keep the `SGD` prefix on import screens (`SGD 1,200.00`) or switch to `$1,200.00`? —
      Owner: Clarence — Recommended: keep `SGD`. — A: Keep the `SGD` prefix (approved 2026-12-26,
      "Approve 241").
- [x] Q: Should trade price and fees accept `US$` or `S$` matching the market? It needs
      `currency={currency}` at `trade-form.tsx:449` and `:480`, and `currency` support is already
      built. — Owner: Clarence — Recommended: not now; add it after spec 242. — A: Not yet
      (approved 2026-12-26, "Approve 241").
- [x] Q: Let the Shortcut's `cat` use label prefixes too, as paste does? — Owner: Clarence —
      Recommended: yes, one rule. — A: Yes, label prefixes (approved 2026-12-26, "Approve 241").
- [x] Q: Approve spec 241? — Owner: Clarence — Recommended: yes, after 240 ships. — A: "Approve
      241" (2026-12-26), in reply to "Do you approve spec 241 for building, with those three
      answers?".
