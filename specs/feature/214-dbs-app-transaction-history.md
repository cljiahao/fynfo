---
id: '214'
slug: dbs-app-transaction-history
area: feature
status: shipped
author: Claude Code
created: 2026-12-07
approved: 2026-12-07
shipped: 2026-12-08
impl_pr: none (direct to main, c5b69a4)
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.7'
  - '§3.1'
  - '§3.2'
  - '§3.4'
  - '§4.1'
  - '§4.2'
  - '§5.1'
constitution_overrides:
---

# Spec 214: DBS/POSB app "Transaction history" credit card export

## Problem

The DBS/POSB digibank app can export a credit card "Transaction history" PDF.
Importing it today yields nothing: every page is a single JPEG with only a
"Page N of M" text layer, so each page goes through OCR (`local-pdf.ts`, text
items below `OCR_MIN_TEXT_ITEMS`), but no layout claims the OCR lines. The DBS
layout needs the `DATE DESCRIPTION AMOUNT (S$)` e-statement header, and the
generic date-row fallback finds no row starting with a day and month.

Observed shape (synthetic values only, no real data is quoted anywhere here):

- Header: logos, title "Transaction history", a month range, holder name and
  address, card product and card number, available balance, credit limit,
  "Transactions as of: DD Mon YYYY", "DBS Points N".
- Body, newest first: a shaded day band `Sat, 29 Aug 2026 .... SGD -4.25` whose
  amount is that day's net total, then one or more rows
  `MERCHANT NAME SINGAPORE SG .... SGD -4.25`. Debits carry `-`, credits carry
  `+` and print green (`BILL PAYMENT - DBS INTERNET/WIRELESS .... SGD +203.56`).
  Day bands repeat at page tops.

## Constitution check

- Satisfies: `§2.1` and `§5.1` (the PDF is rasterised and OCR'd in the browser
  only; nothing new leaves the browser, no PIN/DEK or server change, no save
  payload change), `§2.7` (named exports only), `§3.1` and `§3.2` (no new
  dependency; existing OCR path reused), `§3.4` (kebab-case file names),
  `§4.1` (all gates), `§4.2` (each behaviour proved by tests on synthetic
  fixtures).
- Overrides: none. No `HARD` rule is touched, no `SOFT` override needed.
- No migration, no crypto change, no new `'use client'`, no dependency
  (`AGENTS.md §0.4` not triggered).

## Solution shape

All edits under `src/features/import-review/`.

### 1. Detection

New `lib/statement-layouts/dbs-app.ts` exporting `dbsAppLayout`.
`detect(lines)` claims the document only when both hold:

- a title line matching `/^Transaction\s+history\b/i` (tolerates trailing OCR
  junk, case and spacing), and
- at least one day-band line: optional weekday, `DD Mon YYYY`, then a trailing
  `SGD [+-]amount` (weekday optional so a misread weekday does not lose the
  day).

"Transactions as of" is deliberately not required: it is a single header line
and one OCR miss would unclaim the document. Claiming is document-wide (all
pages, as `dbs.ts` does), because continuation pages carry no title but do
carry day bands.

No false claim: the DBS e-statement has no "Transaction history" title or
day bands, and PayLah is claimed by its own `DATE DESCRIPTION AMOUNT` header.
Fixture tests assert `dbsAppLayout.detect` returns an empty set on the existing
DBS and PayLah fixtures, and that neither existing layout claims the app
fixture.

Add `{ winner: 'dbs-app', loser: 'dbs' }` to `LAYOUT_PRECEDENCE` so that, where
two layouts match one document, the specific one wins. The implementer confirms
where precedence is consumed; if only ambiguity detection reads it, the entry
is still correct and harmless.

### 2. Bank id (decided: new `'dbs-app'`)

Add `'dbs-app'` to `StatementBank` (`types.ts`) and `STATEMENT_BANKS`
(`constants.ts`), labelled "DBS/POSB app history", shown in the picker in
`components/statement-source-form.tsx`. Identity regex: `/Transaction history/i`
together with a DBS marker (`DBS Points`, `DBS` or `POSB`), because the logos
are images and OCR may not return the word "DBS" from them (`DBS Points` is
body text).

Trade-off against auto-detect under `'dbs'`:

- Separate id: matches the `paylah` precedent, needs no composite layout, and
  `getStatementLayout(bank)` still returns one layout per bank. Cost: the user
  must pick the right entry, and picking plain "DBS" on an app export still
  gives the old "no rows" failure.
- Auto-detect under `'dbs'`: no new picker entry, but `LAYOUTS['dbs']` becomes
  a composite of two layouts, a different parser path, and any detect overlap
  silently changes DBS behaviour. Higher regression risk on a shipped layout.

Decided: separate id. To soften the cost, when bank is `'dbs'`, no page is
claimed, and `dbsAppLayout.detect` would claim, the parser throws an
`UnsupportedStatementError` naming "DBS/POSB app history" (same mechanism as
the savings-statement message).

### 3. Row grouping and sign convention

`groupRows` walks claimed pages in order:

- A day band sets `currentDate` (full `DD Mon YYYY`, year included) and is
  never emitted as a row. Bands repeating at a page top simply re-set it.
- A line is a transaction row when a date is set, it is not a band, and it ends
  in `SGD [+-]amount`. Lines before the first band (header, balances, points)
  are never rows.
- A line with no trailing amount after a row is a wrapped description, appended
  to the previous row's group. A no-amount line before any row is dropped.
- Row groups are emitted as synthesized `StatementLine`s, keeping the source
  `page`, `line` and `confidence`, with text
  `DD Mon YYYY <description> SGD <abs amount>` so the shared `qualifyRow` date
  logic works unchanged (`columns.twoDate: false`, `billedSgd: true`).

Sign convention is inverted from the existing layouts: in `qualifyRow`, a `-`
on the chosen amount marks a source credit, but here `-` is a debit. So the
layout normalises: `-` rows are emitted as a bare positive amount (an expense
candidate), `+` rows as `SGD <abs> CR`. Credits then reach the existing
`suggestClassification` path exactly like other CR rows: wording `REFUND`
gives `refund`, a transfer or repayment keyword gives that kind, otherwise
`other_credit`, each with the existing blocker so a credit can never be saved
as positive spending by editing the draft. Checked against
`suggestClassification` in `statement-parser.ts`: the repayment list is
`CARD PAYMENT|CARD REPAYMENT|PAYMENT THANK YOU|PAYMT THRU`, so `BILL PAYMENT -
DBS INTERNET/WIRELESS` does not match it. A CR row falls through to the credit
branch and lands as `other_credit` (with the blocker); the generic
`PAYMENT|REPAYMENT` branch is only reached for non-credit rows. No new keyword
rule is added. A fixture asserts this outcome.

`blockTotals` is implemented: each day band is a total covering the rows under
it, so a day whose signed row sum disagrees with the band raises the existing
total-mismatch signal, a free OCR-misread detector. The implementer confirms
the sign convention `totalCents` expects and tests both signs.

### 4. Period (decided: day-band dates win)

`period(lines)` returns min/max of the day-band dates. The header range
("August 2026-September 2026") is month-granular and OCR-fragile, and
"Transactions as of" is the export date, not the range end. Band dates are the
exact evidence for the rows, so they bound the period. If no band parses,
`period` returns null and the generic detector runs (the import then fails
visibly for lack of rows anyway). The result stays subject to the caller's
existing bounds check (`validStatementPeriod`, 400 days). It reports
`basis: 'printed-period'`: the dates are read from the PDF, not inferred, and
that value drives the form note "Period read from your PDF." in
`statement-source-form.tsx`, whereas `statement-date` and `statement-month`
show "inferred ... correct it here", which would be untrue for exact dates. The export is a
rolling window, not a billing cycle, so a later overlapping import relies on
the existing duplicate detection.

### 5. Header data is never touched

Rows exist only after the first day band, and only lines ending in a `SGD`
amount under a band are read. Holder name, address, card number, available
balance, credit limit and DBS Points are never matched by any pattern, never
placed in a candidate, never stored or logged. Synthesized lines carry only the
band date, the description and the amount. A test asserts header fixture text
appears in no candidate field.

### 6. OCR risks

- Green `+` amounts: the sign regex accepts `+`. A sign that OCR dropped or
  garbled is never guessed as a debit; the row is emitted without a usable
  amount so it falls to the existing unresolved/review flow.
- `SGD` prefix and comma thousands (`SGD -1,234.56`): handled by the existing
  amount normaliser; covered by a test.
- Low-confidence (`StatementLine.confidence`) rows follow the existing review
  flow; this spec adds no new threshold.
- A day-band total mismatch (section 3) flags misreads.

## Out of scope

- Savings/current account "Transaction history" exports (the deposit-account
  unsupported message stays).
- Non-SGD rows or foreign-currency columns; only `SGD` amounts are read.
- Extracting any header field, including card last four or the card product.
- Changing OCR, rasterisation, `OCR_MIN_TEXT_ITEMS`, or the save/server path.
- Other banks' app exports; a generic "any app history" layout.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`,
      `pnpm build` green
- [ ] Unit tests on synthetic positioned lines only (no real PDF, name, card
      number or address): `detect` (claims; tolerates OCR noise in title and
      weekday), `groupRows` (band sets year, band never a row, repeated page-top
      band, wrapped description, lines before first band ignored), `period`
      (min/max of bands), credit handling (`+` row becomes a credit candidate
      with blocker, `-` row an expense, inverted-sign regression),
      `blockTotals` (match and mismatch), comma thousands
- [ ] No-false-detection tests: `dbsAppLayout.detect` is empty on the existing
      DBS e-statement and PayLah fixtures, and neither existing layout claims
      the app fixture
- [ ] Header-leak test: synthetic name, address, card number, balance, limit
      and points strings appear in no candidate
- [ ] Manual (owner): import the real export on a local dev server; rows,
      dates and credits look right
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: only the new `dbs-app` bank; existing layouts change only
  by one `LAYOUT_PRECEDENCE` entry and one `StatementBank` member.
- **Reversibility**: single git revert; no migration, no stored-data change.
- **Backout plan**: revert the implementation commit. Real-sample OCR accuracy
  is unmeasured until the owner tries the real export, so ship behind the
  picker entry only (no auto-routing from `'dbs'`).

## Open questions

- [x] Q: Separate picker entry `'dbs-app'` or auto-detect under `'dbs'`? —
      Owner: Clarence — A: 2026-12-07, owner chose recommended: separate
      `'dbs-app'` picker entry.
- [x] Q: Should the period come from day-band min/max or the header month
      range, and which `basis` value should it report? — Owner: Clarence — A:
      2026-12-07, owner chose recommended: day-band min/max, `basis:
'printed-period'` (dates are read from the PDF, and the form then says
      "Period read from your PDF.").
- [x] Q: Are "BILL PAYMENT" and similar `+` rows wanted as card repayment
      exclusions, or left as `other_credit` for manual choice? — Owner:
      Clarence — A: 2026-12-07, owner chose recommended: keep the existing
      keyword classification in `suggestClassification` (repayment list `CARD
(RE)PAYMENT|PAYMENT THANK YOU|PAYMT THRU`). "BILL PAYMENT" does not match
      it, so it lands as `other_credit` for manual choice; no new rule.
- [x] Q: Is a savings-account "Transaction history" export wanted later (a
      separate spec)? — Owner: Clarence — A: 2026-12-07, owner chose
      recommended: not in this spec; stays a non-goal and a possible later
      spec.
- [x] Q: On a day-band total mismatch, flag only, or block the whole day until
      the user confirms? — Owner: Clarence — A: 2026-12-07, owner chose
      recommended: flag only, no blocking.

## Post-ship fix 2026-12-08

The first real PDF OCR differed from the synthetic fixtures: the title line carried logo noise (`9gDBsS rose Transaction history`) and the `SGD` column token was misread (`seb`, `sGb`, `sap`, ...). The layout now matches the title anywhere on a line and accepts a 3-character `[S5$][A-Za-z]{2}` token before the trailing amount, only inside the right-hand amount column (x >= 450) when word positions exist. A row that lost its sign keeps no amount and goes to manual review, as before; an unsigned band total is skipped. Regression fixture added in `test/features/profile/statement-layouts-dbs-app.test.ts`.

## Amendment 2026-12-09 (owner-approved): unsigned day totals

Owner Clarence approved reading a day-band total whose sign OCR dropped as a spend when every row under that band carries a debit sign. A band with any credit or unsigned row, and every signed total, behave as before; an unsigned total with no rows is still skipped. This replaces the earlier rule that skipped every unsigned band total.
