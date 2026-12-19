---
id: '223'
slug: expense-ingestion
area: feature
status: shipped
author: Claude Code
created: 2026-12-19
approved: 2026-12-19
shipped: 2026-12-20
impl_pr: direct to main, 821ee66
supersedes: 'card-map parts of 217 (217 stays as written)'
constitution_satisfies:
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
  - '§4.2'
  - '§5.1'
  - '§5.2'
  - '§5.4'
  - '§6.3'
constitution_overrides:
---

# Spec 223: One expense ingestion flow (auto-saved taps, auto-skipped duplicates, no card map, no recurring)

## Problem

Spending reaches Fynfo three ways: quick add, the Apple Pay Shortcut capture
and bank statement import. They behave like three products.

- A tap still needs a manual Save on the capture page
  (`capture-confirm.tsx:83-107`) even when the vault is unlocked.
- Statement import only recognises a captured tap when it is a DBS, Citibank or
  HSBC SGD row, within 1 day, and the user has set up the Wallet card map
  (`captured-matches.ts:20,22,75,106`). The card map is a chore that exists only
  to make that match work.
- Quick-add or manual rows matched on import must each be resolved keep/skip by
  hand before Save unlocks (`use-statement-save.ts:447-458,618-620`), so a
  routine import becomes dozens of taps.
- Recurring expenses (`src/features/recurring-expenses/**`) add a second way to
  create expenses, a profile export section, an investment-api input and a
  table, for a feature the owner no longer wants.

Goal: one flow. A tap saves itself, the statement import skips what is already
there, and nothing needs configuring.

## Constitution check

- Satisfies:
  - `§2.1`: every save still encrypts inside a server action with the DEK from
    the HttpOnly cookie. Auto-save runs only when the vault is unlocked; when
    locked the capture waits for PIN unlock (existing queue kept). No path gives
    the server a DEK.
  - `§2.2`, `§2.3`: auto-save reuses `captureExpense`, which calls
    `requireUserId()` then `getVaultDekSession()` first. No new mutation
    surface; no API route is added.
  - `§2.4`, `§2.6`, `§2.7`, `§3.4`: pages stay composition-only; imports go
    through feature barrels; named exports; kebab-case files.
  - `§3.1`, `§3.2`: no new dependency. Fuzzy match is a small in-repo token
    overlap helper, not a library.
  - `§4.1`, `§4.2`: all five gates; new logic (matcher, token normaliser,
    auto-save, tolerant restore) is unit tested.
  - `§5.1`: PIN/DEK handling untouched.
  - `§5.2`: no new tables. The removals take the tables' policies with them.
  - `§5.4`: matching decrypts client-side and compares in memory. No SQL
    filters or sorts on encrypted columns.
  - `§6.3` (`HARD`): this spec contains two destructive migrations (removing
    `expense_card_map`, and removing `personal_recurring_rulebooks` with its
    RPC). It is the backup spec for them: see "Backup procedure" below. Owner
    approval on 2026-12-19: recurring table and code ("Drop table + code") and
    the card map table ("drop the card map table too").
- Overrides: none.

## Prior art (why these defaults)

YNAB matches imported to manual transactions on exact amount within 10 days.
Actual Budget matches exact amount within 7 days, picks the nearest date, 1:1,
breaks ties on payee, and lets the imported values win. This spec follows that
shape with a tighter window (3 days) because Fynfo has no payee master list.

## Solution shape

### A. Matching engine and review UI (import-review)

One matcher replaces `captured-matches.ts` and the `samePurchase` path in
`import-selection.ts:55-92`. It runs client-side on decrypted rows.

Candidates are saved expenses (captured, quick-add and manual alike, so the
`capture` marker no longer decides eligibility) against statement rows.

Shared rule set (defaults, see "Decisions for review"):

- Any bank parser (the DBS/Citibank/HSBC restriction goes away).
- Exact cents on the SGD amount; window is date within +/-3 days.
- Statement debit only. Refunds and credits are never auto-skipped.
- 1:1 assignment, nearest date first; a saved expense is consumed once.

Outcomes:

| Saved source             | Condition                                                           | Result                                            |
| ------------------------ | ------------------------------------------------------------------- | ------------------------------------------------- |
| Captured (Apple Pay tap) | single SGD candidate in window                                      | Auto-skip, per-row Undo                           |
| Captured                 | foreign currency, gap > 3 days, or several equal candidates         | Flag "Check this one", not skipped                |
| Quick add / manual       | single candidate in window, or merchant token overlap >= 0.5        | Auto-skip, per-row Undo                           |
| Quick add / manual       | several candidates and no overlap >= 0.5, or classification differs | Flag "Possible duplicate", default skip, no block |

Merchant normaliser (new helper beside `merchant-rules/lib/matching.ts:4-11`,
reusing it): lowercase; strip digits and store numbers; strip card-network
prefixes (for example `VISA`, `NETS`, `PAYWAVE`); strip trailing `SINGAPORE`
and `SG`; split to tokens; overlap = shared tokens / smaller token count.

Review screen (`statement-review.tsx`, `statement-row-card.tsx`,
`captured-match-summary.tsx`, `use-statement-save.ts`):

- Unresolved and flagged rows first. Auto-skipped rows collapse into one
  summary ("N already saved, skipped") with per-row Undo.
- Save is no longer blocked by "Already saved" resolution
  (`use-statement-save.ts:447-458,618-620` removed). "Possible duplicate"
  rows default to skip and are changeable, never blocking.
- The unmatched-captures list (`captured-matches.ts:171`) stays, now without
  card labels.

### B. Capture auto-save

- `capture-confirm.tsx`: when the vault is unlocked, parse the fragment, strip
  the hash (as today), call `captureExpense` immediately, then show "Saved" with
  an Undo (delete by the same HMAC id). Duplicate result shows "Already saved".
- Locked vault: show the existing PIN unlock; save automatically after unlock
  using the fragment held in memory only. The failed-save localStorage queue
  (`capture-queue.ts`) stays for offline/server failures; fragments are still
  never stored before a save attempt.
- Reload safety: the HMAC id (`capture-id.ts:7-19`) makes a second open of the
  same tap a PK conflict, so auto-save is idempotent.
- The `capture` marker `card` field is no longer written; readers tolerate old
  rows that have it. The Shortcut may keep sending `card=`; it is ignored.

### C. Card map removal

- Delete: `card-map-settings.tsx`, `card-map-actions.ts`, `lib/card-map.ts`,
  `hooks/use-card-map.ts`, `import-review/lib/card-label.ts`, card-map props in
  `statement-review.tsx:160,195-205` and
  `use-statement-save.ts:78-81,443-475,757-758`.
- Profile export (`use-export-data.ts:11,73,86,104`, `export-data.ts:7,32`):
  stop writing a card map section. Restore (`restore-actions.ts:67-86`): ignore
  the section if present, so old exports restore; remove `cardMapFailed`.
- Migration `supabase/migrations/<ts>_remove_expense_card_map.sql`: removes
  the `expense_card_map` table (and its policies). **Destructive, owner
  approved 2026-12-19.** Applied by the owner after the code that stops
  reading it is deployed.

### D. Recurring expenses removal

- Delete `src/features/recurring-expenses/**`, the tab in
  `expense-entry.tsx:170-172` and its wiring in
  `src/app/dashboard/expenses/page.tsx:12,35`, tests under
  `test/features/recurring-expenses/*` and
  `test/security/138-recurring-rulebooks.sql`.
- Profile export/restore: remove the section from
  `use-export-data.ts:13,72,85,103`, `export-data.ts:31`,
  `export-validation.ts:3,223,352-407`, `restore-payload.ts:58-59,197-206`,
  `export-review-constants.ts:19-30`. Validation must accept and discard a
  recurring section in old exports.
- investment-api: remove the recurring input from
  `lib/view-cashflow.ts:24-25,232,292` and
  `hooks/use-publish-on-unlock.ts:25-26,92`. Payload change: the `commitments`
  array and any total derived from it disappear from the cashflow view;
  `spending` already contains confirmed occurrences, so published totals stay
  correct. Update `docs/api/v1.md` (the `commitments` entry near line 202 and
  any field list) and note the removal in its changelog.
- Migration `supabase/migrations/<ts>_remove_personal_recurring_rulebooks.sql`:
  removes RPC `compare_save_personal_recurring_rulebook`, then the table
  `personal_recurring_rulebooks` with its RLS policies. **Destructive, owner
  approved 2026-12-19.** Confirmed occurrences are already ordinary
  `expense_records` rows and stay.

### E. Setup guide

`docs/guides/apple-pay-shortcut.md`: remove the card map step (line ~123) and
the manual "Save" step; describe the simpler flow. Note that on iOS 27 the
shared shortcut carries its automation, installs switched off and must be
turned on; whether the card must be re-picked and whether "Run Immediately"
survives import are unverified (owner device check). Set
`CAPTURE_SHORTCUT_INSTALL_URL` (`src/features/expenses/constants.ts:167`) once
the owner supplies the iCloud link.

### Backup procedure (for `§6.3`, run by owner before each migration)

1. Unlock the app and download a profile export (it contains recurring
   rulebooks and the card map in current builds); keep it outside the repo.
2. In the Supabase SQL editor run `select * from personal_recurring_rulebooks`
   and `select * from expense_card_map`, and save the results (CSV). Rows are
   AES-GCM ciphertext and are only useful together with the user's PIN/DEK.
3. Only then apply the migrations.

## Out of scope

- PayNow/PayLah capture (spec 221 slice 4; the iOS 27 notification trigger is
  reported unreliable).
- Server-side background save without an unlocked browser (`§2.1`, `§5.1`).
- Changing any bank statement parser, `K_h` rotation, any other feature.
- Editing spec 217 or 221 (their card-map text is superseded, not rewritten).

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck` green
- [ ] `pnpm test:ci` green; new tests cover: matcher window edges (day 3 vs 4),
      exact cents, 1:1 nearest-date, tie handling, foreign-currency and refund
      flagging, token normaliser and overlap threshold, auto-save when unlocked
      and deferred save after unlock, Undo, idempotent re-open, old export with
      card-map and recurring sections restoring without error
- [ ] `pnpm build` green; no remaining imports of removed modules
      (`rg "card-map|recurring-expenses|personal_recurring"` returns only the
      migrations and the tolerant-restore code)
- [ ] Import of a statement with previously captured, quick-added and manual
      rows shows an auto-skipped summary with Undo and Save is never blocked by
      already-saved rows
- [ ] `docs/api/v1.md` and the Shortcut guide updated
- [ ] Manual (owner): tap with unlocked vault saves and shows Undo; tap while
      locked saves after PIN; Shortcut install and automation switch-on on iOS 27
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: all expense entry and import paths; profile export/restore
  format; investment-api cashflow payload (field removed).
- **Reversibility**: code slices A, B, E revert with git revert. **Slices C and
  D include DESTRUCTIVE migrations: removing `expense_card_map` and
  `personal_recurring_rulebooks` (with its RPC and policies) is irreversible
  once applied.** Data loss is limited to card labels and recurring templates;
  confirmed expenses are untouched.
- **Backout plan**: take the backup above first. Before the migration, revert
  the code and redeploy. After it, recreate the tables from the original
  migrations (`20261212000220_expense_card_map.sql`,
  `20261013000138_personal_recurring_rulebooks.sql`) and re-import from the
  profile export or CSV. Order: deploy code, confirm healthy, then apply the
  migrations (owner runs prod). Auto-skip is the risky behaviour: a wrong skip
  loses a real expense from the import, hence Undo, the collapsed summary and
  the "flag, do not skip" rule for ambiguous rows.

## Implementation slices (non-overlapping file sets)

1. **A** matcher + review UI + tests (`src/features/import-review/**`, merchant
   normaliser). Lands first because C touches the same files.
2. **B** capture auto-save (`src/features/expenses` capture files).
3. **C** card map removal + migration (after A; also edits expenses card-map
   files and the card-map lines of export/restore).
4. **D** recurring removal + migration + export/restore + investment-api + API
   doc (after C, which shares the export/restore files).
5. **E** guide and `CAPTURE_SHORTCUT_INSTALL_URL` (docs plus one constant).

Owner-only steps: run both prod migrations after the backup; device test on
iOS 27; send the iCloud shortcut link; approve this spec.

## Decisions for review

Defaults chosen; Clarence can change any:

- Window +/-3 days (YNAB 10, Actual 7). Wider catches slow-posting cards but
  raises wrong skips.
- Token overlap threshold 0.5.
- Quick-add/manual with several candidates and no overlap: flag, default skip.
- Foreign-currency captures are flagged, never auto-skipped.
- Undo: per-row on the review summary for the whole import session.

## Open questions

- [x] Q1: Confirm thresholds under "Decisions for review". — Owner: Clarence — A: defaults accepted as drafted (Clarence, 2026-12-19)
- [x] Q2: Backup procedure acceptable for `§6.3`? — Owner: Clarence — A: backup procedure accepted (Clarence, 2026-12-19)
