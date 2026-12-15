---
id: '217'
slug: apple-pay-capture-dedup
area: feature
status: shipped
author: Claude Code
created: 2026-12-12
approved: 2026-12-13
shipped: 2026-12-15
impl_pr:
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§3.1'
  - '§3.2'
  - '§3.3'
  - '§3.4'
  - '§4.1'
  - '§4.2'
  - '§5.1'
  - '§5.2'
  - '§5.4'
  - '§6.3'
constitution_overrides:
---

# Spec 217: Apple Pay capture and automatic statement de-duplication

## Problem

The monthly card-statement review is long because every in-person card tap
becomes a row to read, categorise and keep. Most of those taps are plain
single-merchant purchases the owner could have recorded at the moment of
payment, with the amount and card already known to the phone. Today there is
no capture path, and the import matcher cannot collapse a capture into its
statement row even if one existed: `samePurchase` requires the same day, the
same cents and the same normalised description
(`src/features/import-review/lib/import-selection.ts:55-66`), and a Wallet
merchant name ("Grab") never equals the statement text ("GRAB\*A-12345 SINGAPORE").

This spec adds (1) a one-tap capture of in-person Apple Pay taps into Fynfo
expenses through an iOS Shortcut, and (2) a conservative "captured" tier in the
statement import that drops a card-statement row only when it is a guaranteed
duplicate of a capture, so the review has fewer rows. Statement import stays
the source of truth; capture is a convenience that can fail silently.

## Constitution check

- Satisfies:
  - `§2.1` (HARD): the capture amount, merchant, card name and marker are sealed
    with `encryptPayload` inside an unlocked session. The URL fragment never
    reaches the server. The merchant text is plaintext only in the user's own
    browser and in the encrypted `item` column.
  - `§2.2` (HARD): the write is a server action in
    `src/features/expenses/actions/`. No `/api/` route is added. The `/api/v1/*`
    carve-out is journal-append only, and its sealing is "never by the
    `/api/v1/*` surface" (§2.1 sealed-box carve-out), which is why a background
    push is rejected below.
  - `§2.3` (HARD): the capture action and the card-map actions go through
    `requireActionContext()` (`src/lib/action-guard.ts:28-37`), which verifies
    `supabase.auth.getUser()` (identity) and then reads `getVaultDekSession()`
    (vault) before any DB access. Reads of captured expenses reuse
    `getExpensesInRange`, which already follows the same order.
  - `§2.4` (HARD): the new page only composes feature components; data access is
    in feature hooks and actions.
  - `§2.5` (SOFT): the capture page is a Client Component. Justification: the
    payload lives in `location.hash`, which only exists in the browser, and the
    fragment must be cleared with `history.replaceState`. The route `page.tsx`
    stays a thin Server Component shell that renders one feature client
    component.
  - `§2.6`, `§2.7`, `§3.4`: new code is exported through the feature barrels,
    named exports only, kebab-case file names. The page keeps `export default`
    because Next.js requires it.
  - `§3.1`, `§3.2`: no new dependency; the idempotency HMAC uses Node's built-in
    `node:crypto` (already imported in the expense actions as `randomUUID`).
    Category list and prompt text live in `constants.ts`, not inline.
  - `§3.3` (SOFT): server action over API route.
  - `§5.1` (HARD): the PIN is never involved in the capture path beyond the
    existing unlock UI; nothing derived from it is placed in the URL.
  - `§5.2` (HARD): the new column rides on the existing RLS-protected
    `expense_records`; the one new table (card map) ships with RLS and policies in
    the same migration.
  - `§5.4` (HARD): no SQL filters or sorts on encrypted columns. Capture
    matching and "is this a capture" run after decryption (see "Where matching
    runs").
  - `§6.3` (HARD): the migration is additive and forward-only.
  - `§4.1`, `§4.2`: gates and tests are in Acceptance and Test plan.
- Overrides: none. No SOFT rule is overridden. No HARD rule is touched, so no
  `governance/` amendment is needed.
- AGENTS.md §4: server action in `features/expenses/actions/`; React Query
  hook in `features/expenses/hooks/`; every action calls `requireActionContext()`
  (`requireUserId` then `getVaultDekSession`) first; every input (URL fragment,
  action arguments) is validated with Zod `safeParse` and `z.flattenError()`
  for client-facing errors; error responses are opaque.
- **No new dependency** (AGENTS.md §0.4).
- **Migration needed**: yes, one additive migration (see Solution shape). A
  migration is a separately approved item under AGENTS.md §5; approving this spec
  does not by itself authorise applying it.

## Solution shape

### 1. Capture flow (option A: fragment hand-off to a normal page)

**iOS side (set up by the owner, no code in the repo):**

- Personal Automation, trigger **Wallet > Transaction**, run immediately.
  Wallet passes Amount, Merchant and Card/Pass name. It fires for in-person
  Apple Pay taps only. Online purchases and PayLah!/PayNow never fire it and keep
  arriving from statements. There is no screenshot or OCR path.
- Step 1, **Use Model** (Apple Intelligence, on-device) with the prompt below.
  Step 2, **Open URLs** with the URL below. The category list is the fixed
  `EXPENSE_TYPES` in `src/features/expenses/constants.ts:4-19`.

Prompt text (kept in the spec and mirrored in a constant so the page can show
it in its setup help):

```text
Pick exactly one category for this card purchase. Reply with the category
word only, in lowercase, no punctuation.
Allowed: bills, charity, electronics, entertainment, food_drink, gift,
groceries, health, insurance, other, shopping, subscriptions, transport, travel.
Merchant: {Merchant}
```

If the reply is not exactly one of the allowed values (after trim and
lowercase) the page uses `other`. The model is never trusted: it only pre-fills
an editable field.

URL (host is the production host; a constant, not hard-coded in components):

```text
https://<fynfo-host>/dashboard/expenses/capture#amt=<amount>&cur=<currency>&merchant=<merchant>&card=<card name>&cat=<category>&at=<ISO timestamp>
```

Each Shortcut variable is URL-encoded by the Shortcut ("Encode URL" action, or
the Open URLs action does it). The fragment is used, not a query string, so the
data is never sent in the HTTP request, never appears in Vercel or proxy logs,
and is not in the `Referer` header.

**Page and route:**

- Route constant `EXPENSE_CAPTURE: '/dashboard/expenses/capture'` added to
  `PAGE_ROUTES` (`src/lib/constants/routes.ts:1-15`). It sits under
  `/dashboard` so it inherits the existing layout: `requireUserId()`, the
  `VaultLockProvider` and `VaultGate`
  (`src/app/dashboard/layout.tsx:21-40`), which already shows the PIN unlock
  flow when the vault is locked. After unlock the same client component, still
  mounted, saves. This is the "locked vault shows the existing PIN unlock, then
  save" requirement, with no new unlock code.
- `src/app/dashboard/expenses/capture/page.tsx`: thin shell.
- `src/features/expenses/components/capture-confirm.tsx` (`'use client'`):
  1. On mount, read `location.hash`, parse with `URLSearchParams`, validate with
     the Zod schema below, then immediately
     `history.replaceState(null, '', location.pathname)` so the merchant and
     amount do not stay in the address bar or browser history. The parsed value
     is held in component state only.
  2. Show a one-tap confirm card: amount, merchant, category (select over
     `EXPENSE_TYPES`), date, card. All editable. Primary button "Save".
  3. Save calls the `captureExpense` server action (below).
  4. On `saved`, show "Saved" with a link to `PAGE_ROUTES.EXPENSES`. On
     `duplicate`, show "Already saved". On invalid or empty fragment, show
     "Nothing to capture" with a link to the manual quick-add.
- Fragment schema in `src/features/expenses/lib/capture.ts`
  (`captureFragmentSchema`, Zod v4, `z.strictObject`):
  - `amt`: decimal string, positive, at most 2 decimals, at most 12 digits,
    converted to integer cents.
  - `cur`: 3-letter uppercase currency code. Only `SGD` is eligible for
    de-duplication. A non-SGD capture is shown with an empty, required SGD
    amount to be typed (no exchange rate is assumed, matching the statement
    parser's stance, `statement-parser.ts:292`) and is saved with the
    ineligible marker.
  - `merchant`: trimmed, 1 to 256 characters.
  - `card`: trimmed, 1 to 128 characters.
  - `cat`: any string; coerced to `other` when not in `EXPENSE_TYPES`.
  - `at`: ISO timestamp with offset (`z.iso.datetime({ offset: true })`), within
    24 hours in the future and 400 days in the past.
    Failure is a visible "Nothing to capture" state, never a partial save.
- Login risk: if the session is expired the dashboard layout redirects to
  login. Browsers keep a fragment across an HTTP redirect only when the
  redirect target has none, and the post-login return path is not guaranteed
  to carry it. The page therefore does not rely on it: a lost fragment shows
  "Nothing to capture" and the tap is covered by the statement import (it just
  stays a normal review row). No fragment is ever copied into storage.

**Why not option B (background push to `/api/v1/*`), rejected:**

- It would have the server seal or store a financial payload without an
  unlocked session. `§2.1`'s sealed-box carve-out says "Sealing is performed only
  inside an unlocked session, never by the `/api/v1/*` surface", and `§2.2`
  limits `/api/v1/*` to append-only investment-journal inserts and its own
  bookkeeping. Option B needs a `governance/` amendment to both HARD rules plus
  a caller key stored in an iOS Shortcut. Option A needs neither and adds no
  dependency.
- Cost of option A, accepted: Safari opens after every tap and the owner must tap
  Save, and the PIN if the vault is locked. Automations also sometimes do not
  fire (iOS limits), which is why the statement stays the source of truth.

**Server action** `captureExpense(input: unknown)` in
`src/features/expenses/actions/capture-actions.ts` (`'use server'`):

1. Zod `safeParse` of the input; on failure return an opaque
   `{ status: 'invalid' }` (client-facing detail via `z.flattenError()` of
   field names only, never of values).
2. `requireActionContext()` (identity, then vault, then the Supabase client).
   A locked vault throws as today and the caller reports "unlock first".
3. Derive the capture id (idempotency, below).
4. `encryptPayload` the item (merchant), info (empty), amount, and the capture
   marker; plaintext columns stay `date` (the calendar date of `at`),
   `type` (category), `split_type = 'self'`, `user_id`.
5. Plain `insert` into `expense_records` (not the `replace_expense_record`
   upsert RPC, which would overwrite an expense the user has since edited).
   Postgres code `23505` returns `{ status: 'duplicate' }`, mirroring
   `insertImportedExpense` (`import-expense-actions.ts:77`).
6. Opaque outcomes only; Supabase text is logged server side and never
   returned (AGENTS.md §4).

**Idempotency (chosen: deterministic primary key derived with an HMAC under the
DEK).** The capture key is the canonical string
`amountCents|merchant(trim, lowercase)|card(trim, lowercase)|at(UTC, to the minute)`.
The server computes
`id = 'cap_' + base64url(HMAC-SHA256(dek, key)).slice(0, 32)` and inserts with
that id. `expense_records.id` is `TEXT PRIMARY KEY`
(`supabase/migrations/20260411150000_init.sql:48-49`), so a second save of the
same key (Shortcut fired twice, page reload, double tap) hits `23505` atomically
with no read-then-write race.

Why this over the alternatives:

- A plaintext key column, or an unsalted hash, would let a database reader test
  guesses for "merchant X at amount Y on card Z"; low-entropy inputs make that
  practical. HMAC keyed by the DEK is useless without the DEK, so it leaks
  nothing, which satisfies `§2.1` and `§5.4`.
- Storing the key inside the encrypted payload and checking client-side against
  recent captures is racy (two tabs) and costs a read per save.
- The id is derived on the server because only the server holds the DEK
  (`fynfo_vault_dek` is HttpOnly). It is never sent to or computed by the
  client.
- Limitation: a deliberate second identical purchase in the same minute on the
  same card at the same merchant is treated as a duplicate. The page says
  "Already saved" and offers "Save as new anyway", which re-submits with a
  random id (`randomUUID`) and no idempotency key. Changing the PIN (DEK) changes
  the HMAC, so a re-fired old Shortcut after a PIN change would not de-duplicate.
  Both are accepted.

### 2. Captured-expense markers (encrypted, new column)

Chosen: a new nullable encrypted column `capture` on `expense_records`,
following the spec 210 pattern
(`supabase/migrations/20261201000210_expense_kind.sql`: `ADD COLUMN kind text`,
encrypted by the app, NULL reads as the default).

- Content, sealed with `encryptPayload` as JSON:
  `{"v":1,"card":"<Wallet card name>","at":"<ISO timestamp>","sgd":true|false}`.
  `card` is the Wallet pass name exactly as sent; `at` is the tap time; `sgd`
  is false for a foreign-currency capture (never auto-dropped against).
- Plaintext stays as today: `date`, `type`, `split_type`, `user_id`
  (`init.sql:48-59`). Nothing new is plaintext, including the fact that a row is
  a capture (the column is NULL or ciphertext; ciphertext length leaks only
  "has a marker", which is acceptable. If the owner wants even that hidden, a
  constant-size random pad is a follow-up).
- Why not reuse `info`: `info` is the user-visible free-text note and is
  round-tripped by editing UI and by statement `buildImportNote`
  (`import-expense.ts:129`, `:148`). A marker inside it would show up in the
  table, be editable and be lost on edit. Why not `kind`: it is a closed enum
  that drives spending maths (`EXPENSE_KINDS`, `constants.ts:21-26`); a capture
  is an ordinary expense with provenance.
- Migration `supabase/migrations/20261212000217_expense_capture.sql` (name is a
  proposal; additive, forward-only, `IF NOT EXISTS`):
  1. `ALTER TABLE public.expense_records ADD COLUMN IF NOT EXISTS capture text;`
  2. `CREATE OR REPLACE FUNCTION public.replace_expense_record` extended to
     carry `capture` through the insert and the `ON CONFLICT DO UPDATE`, with a
     `jsonb_typeof(p_record->'capture') IN ('string','null')` check. Without
     this, editing a captured expense through `upsertExpense`
     (`expense-actions.ts:239-278`) would null the marker.
  3. The export and restore function
     (`20261201000211_restore_personal_data.sql:106-108` lists `kind`) must
     carry `capture` too, so a restore does not strip markers.
  4. Re-assert the `REVOKE`/`GRANT` lines exactly as in migration 210.
- App changes: `ExpenseData` gains optional `capture`
  (`src/features/expenses/types.ts`); `readExpenses` selects and decrypts it
  with `decryptPayload` and a Zod parse that ignores a malformed value
  (`expense-actions.ts:105`, `:186-199`); `upsertExpense` re-encrypts it so edits
  preserve it; the manual-edit UI does not expose it. A small "Captured" badge is
  shown on the row so the owner can see provenance.

### 3. Card mapping (Wallet card name to statement card)

**Investigation: what card identity does each layout expose?** Answer: none.
No layout, and no part of `StatementCandidate`, carries a card number, last four
digits or card name.

- `StatementCandidate` (`src/features/import-review/types.ts:37-69`) has no card
  field. `StatementBank` (`types.ts:3-9`) is bank-level only: `uob`, `dbs`,
  `hsbc`, `citibank`, `paylah`, `dbs-app`.
- `dbs.ts:13` lists `DBS .*CARD NO` among the lines that END a row group
  (`BOUNDARY`, used at `dbs.ts:42`). So a DBS card statement prints a card
  number header line, and the parser discards it. It is a possible source of an
  identity, not an extracted one.
- `citi.ts` and `hsbc.ts`: no pattern matches a card number or card name
  (searched for card/number/last-four in the layout files; the only `card`
  hits are the DBS boundary and the `isDepositAccountHeader` comment at
  `patterns.ts:13-14`). The Citi `FOREIGN AMOUNT` continuation lines are
  skipped (`citi.ts:17`, `:73`), so a foreign-currency row reaches review
  already shown as its SGD billed amount.
- `uob.ts` has no layout rules to this effect either, and is not in scope
  (the brief lists DBS, Citi and HSBC as the card statements).
- `statement-bank-detect.ts:12-33` and `matchesStatementIdentity`
  (`statement-parser.ts:417-426`) detect the bank from identity text; they do not
  detect which card of that bank.

**Design around that.** The card identity is a user label, chosen at import,
not a parsed value:

- A one-time settings screen (a card on the expenses page or profile; the
  exact placement is an implementation decision within `features/expenses`)
  maintains a list of mappings: `{ walletCard: "<Wallet pass name>", bank:
'dbs' | 'citibank' | 'hsbc', cardLabel: "<owner's label, e.g. 'DBS Altitude'>" }`.
  `paylah` and `dbs-app` cannot be mapping targets.
- In the statement import form (`statement-source-form.tsx`), after the bank is
  known, if the mapping list has one or more labels for that bank the user picks
  "Which card is this statement?" (pre-selected to the last choice, or the only
  label). If the bank has no mapping, or the user chooses "None / not mapped",
  no capture matching runs for that import.
- The matcher's "same mapped card" rule is therefore: capture's Wallet card
  name maps to label L, and the import was run with card L selected.
- Follow-up, not in this spec: parse a masked last-four from the DBS `CARD NO`
  line (and Citi/HSBC headers if they print one) to pre-select the label. That
  needs redacted real header shapes from the owner (see open questions); it is
  deliberately not guessed here.
- Risk of the label approach: picking the wrong label on a multi-card bank
  could pair a capture with another card's row. The auto-match is shown with
  per-row undo, so the exposure is bounded and visible.

**Storage (encrypted, new table).** Mapping is private financial metadata (which
cards the owner has) so it is encrypted. There is no existing encrypted
per-user settings store for the expenses area. New table `expense_card_map`
in the same migration: `user_id uuid primary key references auth.users on
delete cascade`, `payload text not null` (one AES-GCM blob of the whole mapping
list, JSON), `updated_at`. RLS enabled with select/insert/update/delete policies
`user_id = auth.uid()` (§5.2). One row, whole-blob replace on save; no filtering
on the encrypted column (§5.4). Actions `getCardMap` and `saveCardMap` in
`src/features/expenses/actions/card-map-actions.ts` use `requireActionContext()`.
Alternative considered: `localStorage`, rejected because the capture happens on
the phone and the import on another device, and a cleared browser would silently
disable dedup.

### 4. The "captured" dedup tier at import (card statements only)

**Where saved expenses are decrypted and where matching runs.** Decryption is
server side, inside the `getExpensesInRange` server action
(`expense-actions.ts:46-51`), which runs `readExpenses` and decrypts each row with
the DEK from the cookie (`:160-203`). It returns plaintext `ExpenseData[]` to the
browser. Matching today runs in the client hook: `readSavedAround`
(`use-statement-save.ts:60-67`) calls `getExpensesInRange` for the min and max of
the input dates, and `compare()` (`use-statement-save.ts:346-366`) runs
`savedImportMatches` in the browser. The captured tier runs in the same place:
a pure function in the import-review feature, fed by the same `readSavedAround`
result extended by one day on each side, so no new server read path exists.
No capture data goes to a new endpoint and nothing is logged.

**Matcher** `capturedImportMatches(rows, captures, cardLabel)` in
`src/features/import-review/lib/captured-matches.ts` (pure, no I/O):

Inputs: statement rows (`StatementCandidate` with its `ImportedExpenseInput`
cents and date), saved expenses with a decoded `capture`, the card-map entries
resolved for the selected `cardLabel`.

Eligible rows: bank is `dbs`, `citibank` or `hsbc`; `classification ===
'expense'` and not `sourceCredit`; not `isSummary`; status `candidate`. A
refund, credit, repayment or transfer row is never eligible.

Eligible captures: has a decoded capture marker with `sgd: true`; its `card`
maps to the selected `cardLabel`; has a positive amount. A capture with no
mapping is never eligible.

A row R and capture C are a candidate pair when ALL hold:

1. same mapped card (above);
2. `R.cents === round(C.amount * 100)` (identical SGD amount in cents);
3. `|R.date - C.date|` is at most 1 calendar day (`C.date` is the capture's
   stored calendar date; both are plain dates, compared with the same
   `calendarDay` helper as `import-selection.ts:162-165`);
4. the pairing is unique 1:1: R has exactly one candidate capture AND C has
   exactly one candidate row among the rows of this import. If either side has
   two or more candidates, none of that group is auto-dropped.

Merchant text is not compared (it differs between Wallet and statements).

Never auto-dropped, always left in normal review (they may still show the
existing duplicate hints):

- foreign-currency captures (`sgd: false`) and rows the Citi layout reports as
  carrying a foreign amount (the layout drops that line,
  `citi.ts:73`), so v1 treats a Citi row as SGD only when the parse raised no
  "Multiple amount columns are ambiguous" issue (`statement-parser.ts`); rows with that
  issue never auto-drop;
- amount differs, including pre-authorisation holds (petrol, hotels) where the
  tap amount and the posted amount differ;
- refunds and credits;
- ambiguous groups (two or more same-amount charges on the same card inside the
  window);
- captures whose Wallet card has no mapping, and imports with no card label;
- rows already matched to a saved expense or statement partner by the existing
  tiers (`savedImportMatches`, `statementImportMatches`), so the captured tier
  never hides an existing match; a captured match wins only when the saved
  expense it pairs with IS the capture.

Ordering note: the existing `savedImportMatches` would also see a capture as a
saved expense, but only matches when description text is identical, which is
rare. Where both fire, the captured tier takes precedence and the row is
auto-dropped rather than flagged "possible duplicate".

**Effect on the import:**

- An auto-matched row is not saved and does not need a resolution. The existing
  captured expense is the record; its category and note stay as the owner set
  them. `createImportInput` is not called for it.
- The import summary (`import-complete.tsx`, `statement-review.tsx`) shows
  "N rows auto-matched to captures" with an expandable list (date, statement
  description, amount, matched capture merchant) and a per-row **Undo**. Undo
  returns the row to review with resolution `keep` (the `DuplicateResolution`
  value, `types.ts:80`), so it will be saved as a normal imported expense and
  can no longer be auto-matched in that session.
- `DuplicateMatch` (`types.ts:77-79`) gains a variant
  `{ kind: 'captured'; expenseId: string; date: string; item: string; amount:
number }` so the existing row card (`statement-row-card.tsx:113-205`) can
  render a collapsed "Matched to capture" row.
- The existing "ready" and "all duplicates resolved" gating in
  `use-statement-save.ts` treats an auto-matched row as resolved-skip; an
  undone one is `keep`.

**Unmatched captures after import.** After a successful import for a statement
card and period, the import-complete screen lists captures that fall inside the
statement period (`period.from` to `period.to`), whose card maps to the selected
label, and that no auto-matched row consumed. Header: "N captures had no
matching statement row", with possible causes (declined, reversed, pre-auth with
a different amount, not yet posted, statement posts later). Per item actions:
**Keep** (dismiss for this import; stays as an expense) and **Delete**
(`deleteExpense`, `expense-actions.ts:279`). Only the final days of a period may
simply not have posted yet, so captures dated in the last 2 days of the period
are shown in a separate "may not have posted yet" group, with the same actions.
No capture is ever deleted automatically.

### 5. Shortcut setup, step by step (also shown on the capture page help)

A shareable standalone version of these steps is in `docs/guides/apple-pay-shortcut.md`.

1. Settings in Fynfo: add each Apple Pay card (Wallet name) and map it to a bank
   and a label (section 3).
2. Shortcuts app > Automation > New Automation > **Transaction** (Wallet). Select
   the cards to include, choose **Run Immediately**.
3. Add action **Use Model** (on-device). Paste the prompt above; insert the
   Transaction's **Merchant** variable where `{Merchant}` is. Output: text.
4. Add action **Text** with exactly:
   `https://<fynfo-host>/dashboard/expenses/capture#amt=` + Amount +
   `&cur=` + Currency + `&merchant=` + Merchant + `&card=` + Card or Pass +
   `&cat=` + Model result + `&at=` + Current Date (ISO 8601 format).
   Use **URL Encode** on the Merchant, Card and category values.
5. Add action **Open URLs** with that text.
6. After a tap, Safari opens Fynfo; unlock with the PIN if asked; check the
   category and tap Save.
7. Known limitations: automations occasionally do not fire (no tap capture, no
   notification); a tap while offline opens a page that cannot load. Both are
   covered because the statement import remains the source of truth and any
   row without a capture is a normal review row.

## Out of scope

- Online, in-app and recurring card payments, PayLah!/PayNow/DBS app history, and
  UOB statements: no capture, no auto-drop.
- Any screenshot, OCR, notification-scraping or email-parsing capture path.
- Option B (background `/api/v1` push) and any change to `§2.1` or `§2.2`.
- Parsing card identity from statements (needs real header samples; follow-up).
- Auto-deleting, auto-editing or auto-recategorising any existing expense.
- Foreign-currency matching, FX rates, and pre-authorisation reconciliation.
- Split expenses at capture (captures are `split_type = 'self'`; the owner can
  split afterwards in the normal editor).
- Household-scoped capture (personal vault only).
- A dedicated Shortcut file download; setup is by instructions.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`,
      `pnpm build` green (AGENTS.md §3, run via `/next-verify`).
- [ ] Capture page: opening `/dashboard/expenses/capture#...` with a valid
      fragment shows the confirm card with all five values, and after load the
      address bar contains no `#` fragment (`history.replaceState` ran), checked
      by a unit/component test of the mount effect.
- [ ] Invalid, missing or oversized fragments render "Nothing to capture" and no
      server action call is made.
- [ ] `captureExpense` calls `requireActionContext()` before any DB call and
      encrypts amount, merchant and marker; a locked vault saves nothing
      (test asserts call order and that `encryptPayload` receives no plaintext
      key material in the id).
- [ ] Saving the same capture key twice yields one row and `duplicate` on the
      second call; "Save as new anyway" yields a second row.
- [ ] The capture marker and the card map are never present as plaintext in any
      insert payload (test inspects the mocked Supabase insert arguments).
- [ ] Editing a captured expense through `upsertExpense` keeps its `capture`
      value (round-trip test).
- [ ] Matcher auto-drops a row only when all four conditions hold; every
      fallback case in the Test plan leaves the row in review.
- [ ] Import summary shows the auto-matched list with working Undo (row returns
      as `keep`) and the unmatched-capture list with Keep and Delete.
- [ ] Migration applied on a branch/dev database: `capture` column and
      `expense_card_map` exist with RLS enabled and policies; `replace_expense_record`
      preserves `capture`; restore carries it (owner-run, separately approved).
- [ ] Manual (owner, on device): set up the Shortcut, make one real tap, save,
      then import the matching statement and see the row auto-matched.
- [ ] No new entry in `package.json` dependencies.
- [ ] Spec hash matches at impl PR time.

## Test plan

Unit (Vitest, node environment; component tests use per-file jsdom):

- `captured-matches.test.ts` (matcher, pure):
  - auto-drop: same card, same cents, same day -> dropped.
  - date boundary: capture +1 day and -1 day -> dropped; +2 days and -2 days ->
    not dropped.
  - amount off by one cent -> not dropped.
  - 1:1 ambiguity: two same-amount rows and one capture -> neither dropped; one
    row and two same-amount captures -> not dropped; two rows and two captures
    all within the window -> none dropped (documented as conservative).
  - different card label, unmapped Wallet card, no selected label -> not dropped.
  - foreign-currency capture (`sgd: false`) -> not dropped; Citi row with the
    ambiguous-amount issue -> not dropped.
  - refund row, `sourceCredit` row, repayment and transfer rows -> not dropped.
  - pre-auth: capture 80.00 vs row 63.40 -> not dropped.
  - merchant text differs completely but all four conditions hold -> dropped.
  - undo path: a row returned as `keep` is excluded from auto-matching on rerun.
  - interaction: a row that also matches a saved expense by `samePurchase` is
    auto-dropped only when that saved expense is the capture.
- `capture-fragment.test.ts` (Zod): valid; missing `amt`; non-numeric, negative,
  zero and 3-decimal amounts; over-long merchant; unknown category coerces to
  `other`; non-SGD `cur`; malformed or far-future `at`; extra keys rejected;
  encoded unicode and `&`/`=` inside values.
- `capture-actions.test.ts` (server action, mocked Supabase and keystore): order
  `requireUserId` then `getVaultDekSession` then DB; locked vault -> no insert;
  encrypted fields; `23505` -> `duplicate`; other Supabase errors -> opaque
  `unavailable` with nothing leaked; id is deterministic for the same key and
  differs by DEK; "save as new anyway" uses a random id.
- `card-map-actions.test.ts`: same call-order assertions; payload encrypted;
  invalid mapping rejected.
- `capture-confirm.test.tsx` (jsdom): reads the hash, calls `replaceState`,
  clears state on unmount, shows PIN-locked state through the existing vault
  gate, saves once on double click.
- `use-statement-save` integration test: auto-matched rows are excluded from
  `createImportInput` and from the save group; undo restores them.
- Unmatched-capture listing: in-period, card-mapped, unconsumed captures are
  listed; last-2-days group; out-of-period captures excluded.
- Round-trip test for `readExpenses`/`upsertExpense` keeping `capture`; malformed
  decrypted `capture` is ignored, not thrown.

Manual on device: the Acceptance manual item, plus a double-fire of the
Shortcut, a reload of the capture page, and a foreign-currency tap.

## Risk & reversibility

- **Blast radius**: the capture write path adds rows to the owner's own
  expenses. The import path can hide a statement row; the risk is a wrong
  auto-drop (hiding a real, different charge). It is bounded by the four-way
  rule, the unique 1:1 condition, the visible summary list and per-row Undo.
  A wrong card label on a multi-card bank is the main residual risk.
- **Privacy**: fragment data never leaves the browser except inside the
  encrypted save. The Shortcut and Safari history on the phone still hold the
  merchant and amount in the Shortcuts run history; that is outside the app.
- **Reversibility**: code is a normal revert. The migration is additive and
  forward-only (§6.3): leaving the `capture` column and `expense_card_map` table
  in place after a code revert is harmless (NULL and unread).
- **Backout plan**:
  1. Flip the import tier off: remove the card selector's effect by clearing the
     card map (or revert the code); with no mapped card, no row is auto-dropped.
  2. Delete or disable the iOS automation to stop new captures.
  3. Revert the PR. Existing captured expenses remain ordinary expenses.
  4. Do not drop the column in the same release; a later spec may remove it.

## Open questions

- [x] Q: Migration approval. This spec needs one additive migration
      (`expense_records.capture`, `replace_expense_record` update, restore
      update, `expense_card_map` table with RLS). Approve it as part of this spec
      or split it into a separately approved migration spec? Alternative with no
      migration: carry the marker in a reserved prefix of the encrypted `info`
      text, which is hackier (visible in the editor, lost on edit) and not
      recommended. — Owner: Clarence — A: Owner, 2026-12-13: approved within this spec.
- [x] Q: Route. The brief named `/expenses/capture`; this spec uses
      `/dashboard/expenses/capture` so the dashboard layout, auth and `VaultGate`
      apply. Confirm. — Owner: Clarence — A: Owner default accepted: keep `/dashboard/expenses/capture`.
- [x] Q: Real card identity. Which of the DBS, Citi and HSBC statements print a
      masked card number or card name per page or per section, and in what shape
      (redacted, digits as `9`, as in spec 191)? Needed to replace the manual
      "Which card is this statement?" choice with a parsed last-four in a
      follow-up. Also: does any bank combine several cards in one statement
      PDF (the matcher then needs a per-row card, not a per-import card)? —
      Owner: Clarence — A: Owner default accepted: keep the manual "Which card is this statement?" choice at import; parsing last-4 digits is a follow-up.
- [x] Q: Does the Wallet Transaction trigger on the owner's iOS version expose
      Currency (needed for the `cur` field) and the Card or Pass name? If not,
      `cur` is dropped and non-SGD detection falls back to the user editing the
      amount. — Owner: Clarence — A: Owner default accepted: use the fallback; if Wallet does not expose Currency or Card name, drop `cur` and non-SGD detection falls back to the user editing the amount.
- [x] Q: Window and edge rules. Is +/-1 day enough (taps near midnight and
      weekend posting can differ by 2 days)? The spec keeps +/-1 as the brief
      requires; widening is a one-constant change but raises ambiguity. —
      Owner: Clarence — A: Owner default accepted: keep +/-1 day.
- [x] Q: Should a capture dated inside the statement period but not matched be
      kept silently dismissed (Keep) or re-listed on the next import of the same
      period? This spec dismisses for the current import only. — Owner:
      Clarence — A: Owner default accepted: dismiss applies to the current import only.
- [x] Q: Is the encrypted-column length difference between captured and
      non-captured rows acceptable (reveals "has a marker" to a database reader),
      or should a random-length pad be added now? — Owner: Clarence — A: Owner default accepted: accept the length difference; no padding in v1.
