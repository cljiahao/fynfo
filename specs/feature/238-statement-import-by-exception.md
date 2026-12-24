---
id: '238'
slug: statement-import-by-exception
area: feature
status: approved # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-24
approved: 2026-12-24 # YYYY-MM-DD, set on approval
shipped: # YYYY-MM-DD, set on impl merge
impl_pr: # link to impl PR, set on shipped
supersedes: # amends specs 139 and 154 on default selection only
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§3.1'
  - '§4.1'
  - '§5.4'
constitution_overrides: []
---

# Spec 238: Statement import by exception

## Problem

The monthly statement import makes the owner look at every line. Nothing is
ticked at the start, each row that no merchant rule covers arrives as "Other",
and the category he gave the same shop last month is not used. The duplicate
check is a separate button, and the bank's printed total is compared only for
scanned statements. The owner's aim (2026-12-23) is fewer lines to look through.

## Constitution check

- Satisfies: `§2.1` and `§5.4` (past expenses are read through the existing
  range action, matched in browser memory and never stored or logged; no SQL
  touches encrypted columns), `§2.2` and `§2.3` (existing save and read actions,
  unchanged), `§2.5` (client components stay for the reasons in spec 154),
  `§2.6`, `§2.7`, `§3.1` (no new dependency), `§4.1`.
- Overrides: none.
- No migration, RLS, crypto or protected-file change.

### Earlier decisions this changes

- Spec 154 says "nothing is selected by default", and spec 139 says "No
  automatic selection or persistence". Approval of this spec replaces the
  **selection** half of both. Nothing is saved until the owner presses Save.
- Spec 137 stays in force: no merchant rule is created or edited automatically,
  a rule conflict never picks a winner, and saved expenses are never
  recategorised.
- Spec 223 stays in force: its matching rules, its auto-skip with Undo, and its
  rule that a flagged duplicate never blocks Save.

## Solution shape

### What the owner sees

1. He picks the PDF. Parsing, merchant rules and the duplicate check run by
   themselves.
2. The list opens on **Needs you (N)**: only the lines that need a decision, each
   with a short reason.
3. **Ready (M · SGD total)** sits below it, collapsed. Its lines are already
   ticked. He can open it, untick a line or edit it.
4. One line shows the total check: "Matches the bank's total", "Differs from the
   bank's total by SGD X", or "This statement has no total to check".
5. He presses **Save M expenses** once.

When N is 0, the list says "Nothing needs a look" and Save is the only step left.
The "already saved and skipped" summary, the other filters, the source viewer and
Undo stay as they are.

### When a line is Ready

All of these must hold; otherwise the line goes to Needs you with the first
failing reason:

| Check                                                                                                 | Reason shown                             |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Classified as an expense, not marked as a credit                                                      | "Not sure this is a purchase"            |
| Date, amount and description are valid, and the row has no parser issue                               | The existing issue text                  |
| Text-layer row, or a scanned row at or above `OCR_CONFIDENCE_THRESHOLD` whose own total block matches | "Scanned line, please compare"           |
| No possible duplicate, either a saved expense or another line of the statement                        | "Possible duplicate"                     |
| No merchant-rule conflict                                                                             | "Two rules disagree"                     |
| Category is known: from a merchant rule, or from history (below)                                      | "New merchant" / "Mixed past categories" |

- Refunds, transfers and card repayments keep their own filters and are never
  ticked automatically. Lines of unknown kind go to Needs you.
- If any total block differs, no line is ticked automatically and every line is
  shown, as today. The notice says why.
- If the read of past expenses fails, no line is ticked automatically. The
  message offers a retry, and importing by hand still works.
- At most `IMPORT_SAVE_LIMIT` lines are ticked. The status line says when more
  remain.

### Category from history

- New pure function in `src/features/import-review/lib/`. For each row it looks at
  saved expenses (not refunds) with the same merchant key in the 12 months before
  the statement's end date.
- **Merchant key**: `normalizeMerchant`, then drop trailing reference tokens (four
  or more characters containing a digit) and a trailing "singapore", "sg" or
  "sgp". If fewer than three letters remain, use the undropped text. The row's
  shown description is tried first, then its original bank text.
- "Other" in history is ignored, because it is the import's default and so not
  evidence of a choice.
- One remaining category: known. Several: the line needs him, with the most
  frequent one offered. None: new merchant.
- A merchant rule always wins over history. A category the owner set by hand
  always wins over both.
- `suggestCategoryForMerchant` keeps its current behaviour for Apple Pay capture.

### One decision per merchant

- Lines whose **only** open reason is the category are grouped by merchant key in
  one card: merchant, number of lines, total, one category control, and a toggle
  that shows the lines.
- The control starts empty for a new merchant, never on "Other". For mixed past
  categories it offers the most frequent one, which he accepts with one tap.
- Choosing a category applies it to every line in the group that he has not edited
  by hand, marks it as his choice, ticks the lines and moves them to Ready. Opening
  the group lets him set one line differently.
- **Remembering needs no new storage.** The saved expenses are the memory: next
  month the history lookup finds that category. No rule is written. "Create rule"
  stays for renaming a merchant and for one that really is "Other".
- Lines with any other reason stay single cards and never join a group.

### Duplicate check and saving

- The check starts by itself once rows are parsed and the rulebook has loaded or
  failed to load. It covers every line that could be saved, not only ticked ones,
  and matches show on unticked lines too.
- One `getExpensesInRange` read serves both history and duplicates: from 12 months
  before the statement's end date (or the current duplicate window, if earlier)
  to the end of the current duplicate window. `matchSavedExpenses` still receives
  only expenses inside today's window, so its results do not change.
- Changing a category no longer marks a line for recheck, since matching never uses
  it. Changing a date, amount or kind still does.
- Save first rechecks any changed line. If that finds a new possible duplicate, it
  stops and shows the line; otherwise it saves. The separate "Check for duplicates"
  step disappears from the action bar and the step list.
- Save is available while lines still need him. The status line says "4 lines still
  need you and will not be imported", and the Done screen repeats the count with a
  way back to them.
- Lines are ticked automatically once per parsed file. After that his own ticks and
  unticks always win, including after a rule pass or a recheck.
- Hiding amounts stops the check, as today. Showing them again restarts it without
  changing his ticks.

### Total check for text PDFs

- `reconcileStatement` also runs for text-layer statements whose layout already
  reads a printed total: HSBC and the DBS app.
- A difference on a text PDF shows the notice and turns off automatic ticking, but
  does not block "Select all". Scanned statements keep the current block.
- UOB, DBS, Citi and PayLah! statements report "no total to check" and can still have
  Ready lines.

### Files

- `src/features/import-review/lib/`: new merchant key, history category and
  readiness functions; `statement-guards.ts` (text rows, per-row block result).
- `src/features/import-review/hooks/use-statement-save.ts`: automatic check, wider
  read, recheck on save, automatic ticks. New logic goes in its own hook or lib file
  where it can.
- `src/features/import-review/components/`: `statement-review.tsx`,
  `import-action-bar.tsx`, `statement-reconciliation-notice.tsx`,
  `import-complete.tsx`, a new group card and a new Ready section.
- `src/features/import-review/types.ts` and `constants.ts` (copy and limits).
- Tests under `test/features/import-review/`, and any that cover the old flow.

### Slices

| #   | Slice                                                               | Depends on |
| --- | ------------------------------------------------------------------- | ---------- |
| 1   | Pure functions (key, history, readiness, total check) with tests    | -          |
| 2   | Hook: automatic check, wider read, automatic ticks, recheck on save | 1          |
| 3   | Screens: Needs you, groups, Ready section, action bar, Done screen  | 2          |

Slices 2 and 3 land on `main` together, so the old screens never meet the new ticks.

## Out of scope

- Saving without a press of Save, and automatic merchant rules.
- Foreign-currency estimates for Apple Pay taps, and bank alert emails.
- Printed totals for UOB, DBS, Citi and PayLah!. Each needs a sample statement.
- Changes to duplicate matching, windows or auto-skip (spec 223).
- Changing categories on expenses already saved.
- Matching a shop's Apple Pay name to its different bank name.

## Acceptance

- [ ] `pnpm check` green
- [ ] `pnpm test:ci` green; new tests cover:
  - each row of the Ready table, passing and failing
  - history: one category, mixed, only "Other", none, older than 12 months, refunds
    ignored, rule beats history, a hand-set category beats both
  - merchant key: trailing references and country dropped, "7-ELEVEN" kept, short
    names not over-trimmed, different shops not merged
  - a group decision fills every line except hand-edited ones, and ticks them
  - his ticks survive a rule pass, a recheck, and hiding and showing amounts
  - a total mismatch or a failed read ticks nothing; a text mismatch leaves "Select
    all" available
  - the check finds duplicates on unticked lines; `matchSavedExpenses` results are
    unchanged by the wider read
  - Save rechecks changed lines, stops on a new match, and never sends an unticked
    line
- [ ] `pnpm build` green
- [ ] One saved-expenses read per parsed file, plus one per recheck or retry
- [ ] No history, merchant key or category appears in logs, telemetry or storage
- [ ] Browser check on local data at 375px and desktop, with keyboard use: a file
      with exceptions, and one with none
- [ ] Manual (owner): on the next real statement, compare Needs you with the total
      number of lines, and confirm the Ready categories are right
- [ ] Spec hash matches at impl time

## Risk & reversibility

- **Blast radius**: statement import only. The main risk is a wrong line saved
  because it was ticked for him. The Ready table is strict for that reason, the
  section shows its count and total, and Save stays manual.
- **Wrong category carried forward**: one wrong category repeats each month until he
  corrects it. A correction makes the history mixed, so the line needs him again; a
  merchant rule settles it for good.
- **Read size**: a 12-month read is larger than today's. It keeps the current
  15-second limit and fails to the by-hand flow.
- **Reversibility**: a single git revert. No data or schema changes.
- **Backout plan**: revert the slice commits. Saved expenses are ordinary expenses.

## Open questions

- [x] Q: Is one earlier purchase with a category enough to tick the next one from the
      same merchant? Recommended: yes, since the saved category was his to check.
      Asking for two would show each new merchant for two months. — Owner: Clarence —
      A: Yes, one is enough (approved 2026-12-24).
