---
id: '221'
slug: capture-improvements
area: feature
status: shipped
author: Claude Code
created: 2026-12-17
approved: 2026-12-17
shipped: 2026-12-20
impl_pr: 'direct to main, c764c1a, a1cc762, 9ef9705, 2802003, f8d89d7, cfb4f3a'
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.4'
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
constitution_overrides:
---

# Spec 221: Capture improvements (auto-save with Undo, smarter category, retry queue, PayNow/PayLah!, one-tap install)

Numbering note: 220 was requested, but `spec/220-ui-standardization` already
exists on origin, so this spec takes the next free number, 221.

## Problem

Spec 217 shipped the Apple Pay Shortcut capture. Five frictions remain:

1. Every tap still needs a second tap on "Save" even when the vault is already
   unlocked, which defeats most of the point of capturing at the till.
2. The category comes from Apple Intelligence in the Shortcut. It is
   unavailable on many devices and slow, and its output is matched exactly
   (`cat=` must equal a slug), so "Food & Drink" silently falls back to `other`
   (`src/features/expenses/lib/capture.ts:60-65`).
3. A failed save (no signal at the till, server error) shows "Could not save
   right now" and the capture is gone once the page is closed; the fragment is
   deliberately never stored (spec 217, "Login risk").
4. PayNow and PayLah! payments never fire the Wallet trigger, so they only
   arrive via statement import.
5. Installing the Shortcut means following a long manual guide
   (`docs/guides/apple-pay-shortcut.md`) step by step on the phone.

## Constitution check

- Satisfies:
  - `§2.1` (HARD): every new save path still encrypts only inside the normal
    server action with the DEK from the HttpOnly cookie. No path lets the server
    obtain a DEK any other way. There is no silent background save when the vault
    is locked (Risk a).
  - `§2.2` (HARD): the only mutations are server actions in
    `src/features/expenses/actions/` (`captureExpense`, `deleteExpense`). No
    `/api/` route is added and `/api/v1/*` is not used (its sealing carve-out is
    "never by the `/api/v1/*` surface").
  - `§2.3` (HARD): `captureExpense` and `deleteExpense` already go through
    `requireActionContext()` (identity, then `getVaultDekSession()`) before any DB
    access. No new action skips it.
  - `§2.4`, `§2.6`, `§2.7`, `§3.4`: pages stay thin shells; new code is exported
    through the `@/features/expenses` barrel, named exports, kebab-case files.
  - `§3.1`, `§3.2`: no new dependency (the Undo toast uses `sonner`, already used
    in `expense-table.tsx`; storage goes through a small helper, no new package).
    Category labels, queue limits and source labels live in `constants.ts`, not
    inline. No direct `fetch` from components.
  - `§3.3` (SOFT): server actions over API routes.
  - `§5.1` (HARD): the PIN and the DEK never appear in the URL, the fragment or
    the retry queue.
  - `§5.2` (HARD): no new table, so no new RLS surface.
  - `§5.4` (HARD): the merchant-to-category suggestion runs on decrypted data in
    the browser; no SQL filters or sorts on encrypted columns.
  - `§4.1`, `§4.2`: gates and tests are in Acceptance.
- Overrides: none. No SOFT rule is overridden. `§2.5` (SOFT) is already
  justified for the capture page by spec 217 and is unchanged.
- HARD rules touched: none by design. The retry queue (slice 3) puts plaintext
  capture fields in browser storage. The constitution has no rule that bans
  client storage (`§2.1` governs what reaches Supabase, `§5.1` governs the
  DEK/PIN), but it conflicts with spec 217's stance ("No fragment is ever copied
  into storage") and with the header comment of `src/lib/utils/local-store.ts`
  ("Not for sensitive data"). That is a spec-level decision, not a constitution
  amendment, and is flagged for the owner in Risk b and Open questions. If the
  owner rejects it, slice 3 is dropped.
- **No new dependency** (AGENTS.md §0.4). If the PayNow/PayLah! source needs one,
  it is an open question, not part of this spec.
- **Migration needed: none.** Slices 1-3 reuse `expense_records` and the
  existing encrypted `capture` marker. Slice 4 adds an optional `src` field to
  the marker JSON, which is inside an encrypted blob and does not change the
  schema. A column would be a separate spec.

## Solution shape

### Slice 1: Auto-save with Undo when the vault is already unlocked

- `captureExpense` (`src/features/expenses/actions/capture-actions.ts`) returns
  the row id on success: `{ status: 'saved'; id: string }`. The id is the HMAC
  capture id (or the random UUID for `saveAsNew`); it is not a secret and is the
  value Undo needs. `CaptureOutcome` in `lib/capture.ts` is widened accordingly;
  existing callers ignore the extra field.
- `src/features/expenses/components/capture-confirm.tsx`: when the fragment
  parses, the capture is SGD (a non-SGD capture needs the owner to type the SGD
  amount, so it keeps the confirm card) and the vault was already unlocked at
  page load, skip the confirm card and call `captureExpense` immediately.
  "Already unlocked at load" is read from the existing vault-lock context
  (`VaultLockProvider`, `src/app/dashboard/layout.tsx`). A vault unlocked by
  typing the PIN on this very page keeps the confirm card, so the locked path is
  exactly as shipped (confirm card plus PIN).
- On `saved`, show a "Saved" state with an Undo button for a fixed window
  (`CAPTURE_UNDO_WINDOW_MS = 8000` in `constants.ts`; a sonner toast with an
  action is acceptable, but the in-page state must also show it because the owner
  lands on this page from Safari). Undo calls the existing `deleteExpense(id)`
  and invalidates `EXPENSE_KEY`.
- Double-save guard: the existing `saving` ref and the HMAC `23505` path already
  cover a re-run. The fragment is cleared by `replaceState` before the save
  starts (already the case), so a refresh after Undo shows "Nothing to capture"
  and cannot re-save.
- No auto-save on/off setting is added (see Open questions).
- Encryption path: unchanged. Encryption happens in `captureExpense` with the
  cookie DEK.

### Slice 2: Smarter category

- `captureFragmentSchema.cat` (`lib/capture.ts:60-65`) changes from "exact slug
  or `other`" to a resolver in the same file:
  1. trim and lowercase;
  2. match a slug (`food_drink`);
  3. normalise (treat `&`, `/`, `-`, spaces and underscores as one separator,
     "and" as the same) and match against both slugs and display labels, so
     "Food & Drink", "food and drink", "Food-Drink" and "GROCERIES" all resolve;
  4. otherwise return no category (distinct from an explicit `other`).
- A label map for the 14 `EXPENSE_TYPES` lives in `constants.ts` (reuse an
  existing UI label map if one exists rather than duplicating).
- `CaptureDraft.cat` becomes `ExpenseType | null` (null = missing or
  unresolvable). An explicit `other` from the Shortcut stays `other`.
- New pure helper `suggestCategoryForMerchant(merchant, expenses)` in
  `src/features/expenses/lib/merchant-category.ts`: normalises the merchant text
  the same way the capture id does (trim, lowercase, collapse whitespace) and
  returns the most frequent `type` among past expenses with the same normalised
  `item`, ties broken by most recent, ignoring `other` unless it is the only
  value. The match is exact after normalisation (statement strings like
  `GRAB*A-12345` are not fuzzy-matched; a prefix rule is an open question).
- The capture page decides client-side: it reads the decrypted expenses from the
  React Query cache or `useExpenses` (the data the dashboard already loads after
  unlock). The server never sees the lookup. With a locked vault the suggestion
  is computed after unlock, before the confirm card is shown. For auto-save
  (slice 1) the suggestion must resolve before the save fires, with a short
  timeout that falls back to `other` so a slow load never blocks the save.
- Precedence: valid `cat=` (slug or label) > past-merchant suggestion > `other`.
  The confirm card keeps the category select editable.
- `CAPTURE_SHORTCUT_PROMPT` and the "Use Model" step become optional in the
  guide and in `CaptureShortcutHelp`; the URL template makes `cat=` optional.
  `captureFragmentSchema` already treats `cat` as optional, so existing
  Shortcuts keep working.
- Why client-side: the merchant text is encrypted in `expense_records.item`, so
  only a decrypted client view can group by it (`§2.1`, `§5.4`).

### Slice 3: Offline or failed-save retry queue

- New `src/features/expenses/lib/capture-queue.ts` (pure) plus a hook in
  `src/features/expenses/hooks/use-capture-queue.ts`. Storage key
  `fynfo:capture-queue:v1`; value is an array of
  `{ merchant, amountCents, card, type, at, sgd, queuedAt }` plus a local random
  entry key, validated with Zod on read (invalid entries are dropped) and capped
  (`CAPTURE_QUEUE_MAX = 20` entries, `CAPTURE_QUEUE_MAX_AGE_MS = 7 days`, oldest
  evicted first; expired entries are deleted on every read).
- Only the fields parsed from the fragment are stored. No DEK, PIN, category
  history or account data. The HMAC capture id is not stored (the DEK is not in
  the browser); dedup relies on the server deriving it again on retry, so a retry
  whose first attempt actually reached the DB returns `duplicate` (`23505`) and
  the entry is cleared.
- Enqueue when `captureExpense` returns `unavailable` or the call throws
  (network failure). Not on `invalid` (it cannot succeed on retry) and not on
  `duplicate`. A capture abandoned at the PIN prompt is out of scope (Open
  questions).
- Retry on mount of the capture page and on the browser `online` event, but only
  once the vault is unlocked: the retry is the same normal server action, so a
  locked vault just waits and nothing saves in the background. Entries retry
  sequentially; each is cleared on `saved` or `duplicate`, kept on
  `unavailable`, and dropped (with a visible count) on `invalid`.
- UI: a "Pending captures (N)" panel on the capture page listing each entry
  (merchant, amount, date) with Retry now and Discard per entry, and Discard all.
  A count badge on the expenses page is a possible follow-up, not in this spec
  (one page only, to avoid file conflicts).
- The fragment is still cleared with `history.replaceState`. The queue entry is
  written before the first attempt so a process kill mid-request does not lose
  it, and removed on success.
- `docs/guides/apple-pay-shortcut.md` "What stays private" is updated to say that
  a failed capture is held in plaintext in this browser's local storage until it
  is saved, discarded or 7 days old (Risk b).

### Slice 4: PayNow / PayLah! capture (feasibility-gated)

Goal: a second Shortcut that opens the same capture page with the same fragment
format plus a `src` field, e.g. `#...&src=paynow`.

Input sources compared (none verified on the owner's device):

| Source                                          | Reliability | Notes                                                                                                                                                                                                                                       |
| ----------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notification text from the bank app             | Poor        | iOS Shortcuts has no trigger for another app's notification and cannot read its body. Not usable.                                                                                                                                           |
| Share-sheet text (user shares a payment screen) | Medium      | Shortcuts accepts shared text, URLs and images. Works only if the bank app exposes selectable text or a share action on the receipt screen, and needs a manual share per payment.                                                           |
| Screenshot + on-device OCR                      | Medium      | "Extract Text from Image" runs on device. Works on a screenshot of the PayNow/PayLah! success screen, started from the share sheet or a manual run. Layout changes in the bank app break parsing; the Shortcut needs receipt-wording rules. |
| Bank email                                      | Medium-low  | A Mail automation can fire for a given sender if the bank emails PayNow/PayLah! receipts. Depends on the bank sending them and on a stable body format; parsing happens in the Shortcut.                                                    |
| Bank SMS                                        | Medium-low  | A Message automation can fire on matching text. Depends on the bank sending a transaction SMS for these payments; OTP messages must be excluded.                                                                                            |

Recommended primary route: share-sheet or screenshot plus "Extract Text from
Image", because it uses only on-device Shortcut actions and the payment screen
is the one artefact guaranteed to exist. **Needs owner iOS feasibility check
before slice 4 is committed**: the owner confirms on his iPhone (a) which of
share-sheet text, screenshot OCR, email or SMS actually carries amount, payee and
time for a PayNow and a PayLah! payment, and (b) that the Shortcut extracts those
fields reliably across several real payments.

If feasible, the repo-side change is small and independent of the source:

- `captureFragmentSchema` gains optional `src`
  (`z.enum(['applepay', 'paynow', 'paylah'])`, default `applepay`); `card` stays
  required and is set by the Shortcut to a fixed string such as `PayNow`.
- The encrypted capture marker gains an optional `src` (the strict marker schema
  keeps working; the field is optional so old rows still parse). It is
  informational only: statement dedup (217d) still keys on card and time, so this
  slice does not change the dedup tier (Out of scope, Open questions).
- Card map (217c): PayNow/PayLah! rows are not card-statement rows, so no mapping
  is needed to save them. They stay normal expenses that a later statement import
  may surface again; the guide says so.
- `docs/guides/apple-pay-shortcut.md` gains a "PayNow and PayLah! Shortcut"
  section with the chosen source and the URL template.

If the owner's check fails for every source, slice 4 is dropped and this spec is
amended; the other slices are unaffected.

### Slice 5: One-tap install

- Constraint: since iOS 15 an imported `.shortcut` file is rejected unless it is
  signed (macOS `shortcuts sign --mode anyone` or `--mode people-who-know-me`),
  and the supported sharing route is an iCloud link made with "Share > Copy
  iCloud Link" on the owner's own device. An agent can produce neither, so this
  is an owner action.
- Owner does: (1) builds the Apple Pay Shortcut on the phone once, as in the
  guide; (2) shares it as an iCloud link (preferred, no signing), and/or exports
  and signs a file on a Mac; (3) hands the link and/or the signed file to the
  implementing session.
- Repo ships (docs and constants only, no dependency):
  - `docs/guides/apple-pay-shortcut.md` gets an "Install with one tap" section at
    the top with the iCloud link; the manual steps stay below as fallback.
  - The link lives in `constants.ts` (e.g. `CAPTURE_SHORTCUT_INSTALL_URL`, empty
    until the owner provides it) and `CaptureShortcutHelp` shows an "Install
    Shortcut" link only when it is non-empty. The production host inside the
    Shortcut is a text field the owner edits on import (an iCloud link cannot
    carry a per-user host); the guide says so.
  - If the owner supplies a signed file, it is committed under
    `public/shortcuts/fynfo-apple-pay.shortcut` and linked from the guide. The
    owner confirms first that the file holds only the URL template and action
    graph, no secrets.
- An iCloud link is hosted by Apple and can break if re-shared or removed; the
  manual steps remain the fallback.

### Slice 6: Simpler Shortcut setup

- Owner approval: Clarence, 2026-12-18, conversational ("Both"). Cites `§2.1`
  (the fragment still never reaches the server), `§3.1` (Zod validation at the
  boundary), `§5.1` (no DEK or PIN involved) and `§4.1` (no new dependency).
- Problem: the Shortcut needs several URL Encode actions and a date action. The
  goal is Automation, one Text action (a pasted link with Shortcut variables),
  Open URLs.
- Parts:
  1. **`at` is optional.** When absent or blank, the page stamps the current
     local time with its UTC offset once, when it first parses the fragment (a
     `useState` initializer in `CaptureConfirm`). The stamp lives in component
     state, so Undo, the confirm form and the slice 3 retry queue all reuse the
     same value and the dedup HMAC stays stable across retries. The brief asked
     to also write it back into the URL; that is deliberately not done because
     `CaptureConfirm` already clears the whole fragment on mount (spec 217
     privacy rule), so a reload has no merchant or amount to re-capture and a
     fragment holding only a timestamp would add nothing. An explicit `at` is
     still validated exactly as before.
  2. **Un-encoded values are accepted.** The fragment is split only at `&`
     directly followed by a known key and `=` (`amt|cur|merchant|card|cat|at`),
     so `M&S Food` stays whole. Each value goes through `decodeURIComponent`,
     falling back to the raw text on malformed `%` (`50% Off Store`). `+` is no
     longer turned into a space (`A+B Cafe`); an `at` offset still accepts a
     raw `+08:00`, a `%2B`, or the legacy space form. Strictness is kept:
     duplicate keys, text before the first key, and a leftover `&name=` inside a
     value (an unknown key) are rejected, and the 2048-character cap is
     unchanged. Trade-off: a merchant that literally contains `&word=` must be
     URL-encoded. Encoded links from existing Shortcuts parse identically except
     that a form-style `+` for a space (never produced by Shortcuts' URL Encode,
     which writes `%20`) is now a plus.
  3. **Copy my link.** `CaptureCopyLink` (new, inside `CaptureShortcutHelp`)
     shows the template `<origin>/dashboard/expenses/capture#amt=<Amount>&cur=<Currency>&merchant=<Merchant>&card=<Card or Pass>`
     built from `window.location.origin` and `PAGE_ROUTES.EXPENSE_CAPTURE`, with
     a Copy my link button that shows "Copied". `'use client'` is justified: it
     reads the browser origin and `navigator.clipboard`. If the clipboard is
     unavailable or denied, the text stays visible and select-all, with a
     message to copy it by hand.
- Files: `lib/capture.ts`, new `components/capture-copy-link.tsx`,
  `components/capture-shortcut-help.tsx`, `docs/guides/apple-pay-shortcut.md`,
  tests. No migration, no dependency.

## Out of scope

- Any background or silent save when the vault is locked, `/api/v1/*` pushes, or
  giving the server a DEK or a sealed-box key for captures.
- Changing statement dedup rules (217d) or the card map (217c); a PayNow/PayLah!
  dedup tier needs its own spec.
- An auto-save on/off setting, badge counts on other pages, syncing the retry
  queue across devices.
- Fuzzy or substring merchant matching, and server-side category learning.
- Building or signing the `.shortcut` file and constructing the iOS Shortcuts
  (owner actions).
- Any migration or new column.

## Acceptance

Gates for every slice PR: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`,
`pnpm test:ci`, `pnpm build` (AGENTS.md §3).

Slice 1 (auto-save + Undo)

- [ ] Tests: `captureExpense` returns the id on `saved`; the confirm component
      auto-saves only when the vault was unlocked at load and the capture is SGD;
      a locked-at-load vault still shows the confirm card and saves only on tap;
      Undo calls `deleteExpense(id)` and invalidates `EXPENSE_KEY`; a duplicate
      shows "Already saved" with no Undo.
- [ ] Manual: unlocked vault, one Shortcut run saves with no tap; Undo inside the
      window removes the row; the row stays if Undo is not pressed.

Slice 2 (smarter category)

- [ ] Tests (`lib/capture.test.ts`): `cat` resolves for slug, mixed case, label,
      "Food & Drink", "food and drink", "Food-Drink"; unresolvable yields null;
      explicit `other` stays `other`; `suggestCategoryForMerchant` returns the most
      frequent type, ties by most recent, ignores `other` when another type
      exists, returns null with no history.
- [ ] Tests: precedence valid cat > suggestion > `other`; a slow history load
      falls back to `other` within the timeout without blocking auto-save.
- [ ] Existing Shortcuts that send exact slugs behave identically.

Slice 3 (retry queue)

- [ ] Tests (`capture-queue.test.ts`, jsdom): enqueue on `unavailable` and on a
      thrown error, not on `invalid` or `duplicate`; clear on `saved` and
      `duplicate`; expiry after 7 days; cap evicts oldest; invalid stored entries
      are dropped; nothing beyond the documented fields is written.
- [ ] Tests: retry waits while the vault is locked and runs after unlock; the
      pending panel shows the count; Discard removes one entry and Discard all
      empties the queue.
- [ ] Manual: airplane mode, run the Shortcut, restore network, reopen the page;
      the entry saves once and the count returns to zero; a second retry returns
      `duplicate` and clears.

Slice 4 (PayNow/PayLah!), only after the owner's feasibility check passes

- [ ] Tests: fragments with `src=paynow` and `src=paylah` parse; an unknown `src`
      is handled as decided in Open questions; the marker parses with and
      without `src`; old Apple Pay fragments are unchanged.
- [ ] Manual: the owner runs the PayNow/PayLah! Shortcut on a real payment and
      the capture page shows the right amount, payee and time.

Slice 5 (one-tap install)

- [ ] `pnpm format:check` green; the guide shows the install section; the
      install link is hidden while the constant is empty and shown when set.
- [ ] Manual (owner): import on a clean iPhone via the iCloud link, edit the host
      field, run once, the capture page opens.

Slice 6 (simpler Shortcut setup)

- [ ] A fragment without `at` parses and gets one local-offset timestamp; an
      invalid explicit `at` is still rejected.
- [ ] Un-encoded `M&S Food`, `A+B Cafe`, `50% Off Store`, spaces and unicode parse
      verbatim; previously encoded links parse the same; unknown or duplicate
      keys and over-length input are still rejected.
- [ ] Copy my link copies the origin-filled template, shows "Copied", and falls
      back to select-able text when the clipboard fails.
- [ ] The guide describes Automation, Text, Open URLs and notes old setups keep
      working.

Overall

- [ ] No `any`, no `console.log`, no `eslint-disable` or `@ts-ignore`.
- [ ] No migration and no new dependency in any slice.
- [ ] Spec hash matches at impl PR time.

## Slice plan, order and conflicts

Order: 1, 2, 3, then 5, then 4 (4 is last because it is gated on the owner's iOS
check and may be dropped). Each slice is its own `impl/221x-<slug>` branch and PR
with its own gates, branching from the merged previous slice.

| Slice | Files touched                                                                                                                                                                                                                                 | Conflicts with |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 1     | `actions/capture-actions.ts`, `lib/capture.ts` (outcome type), `components/capture-confirm.tsx`, `constants.ts`, tests                                                                                                                        | 2, 3, 4        |
| 2     | `lib/capture.ts`, new `lib/merchant-category.ts`, `components/capture-confirm.tsx`, `constants.ts`, `docs/guides/apple-pay-shortcut.md`, tests                                                                                                | 1, 3, 4, 5     |
| 3     | new `lib/capture-queue.ts`, new `hooks/use-capture-queue.ts`, `components/capture-confirm.tsx` plus a small queue panel component, `hooks/index.ts` and the barrel, `constants.ts`, `docs/guides/apple-pay-shortcut.md` (privacy text), tests | 1, 2, 4, 5     |
| 5     | `docs/guides/apple-pay-shortcut.md`, `constants.ts`, the capture-shortcut-help component, optional owner-added `public/shortcuts/*.shortcut`                                                                                                  | 2, 3, 4        |
| 4     | `lib/capture.ts` (schema, marker), `docs/guides/apple-pay-shortcut.md`, `components/capture-confirm.tsx` (source label), tests                                                                                                                | 1, 2, 3, 5     |
| 6     | `lib/capture.ts`, new `components/capture-copy-link.tsx`, `components/capture-shortcut-help.tsx`, `docs/guides/apple-pay-shortcut.md`, tests                                                                                                  |

Slices 1-3 all edit `capture-confirm.tsx` and `lib/capture.ts`, so they run
strictly one after another. Slice 5 is mostly docs but shares the guide and
`constants.ts` with 2, 3 and 4, so sequential is the safe default.

## Risk & reversibility

- **Blast radius**: the capture page and the `captureExpense` return type.
  Existing Shortcuts keep working (every new fragment field is optional). A bug in
  slice 1 could save an expense the owner did not confirm; Undo, the dedup HMAC
  and the statement import (still the source of truth) bound the damage.
- **Reversibility**: each slice is a revert of its own PR. No migration, so no
  rollback script.
- **Backout plan**: revert the slice PR; for slice 3 also clear
  `fynfo:capture-queue:v1` in the browser's site data.

### Risks the owner must weigh

- **(a) Auto-save must stay zero-knowledge.** Auto-save is a browser-driven call
  of the normal `captureExpense` server action, which encrypts with the DEK read
  from the `fynfo_vault_dek` HttpOnly cookie. `§2.1` (HARD) forbids sealing on
  `/api/v1/*` and the server never receives a DEK any other way, so there is no
  silent background save: with a locked vault the page shows the PIN unlock and
  the existing confirm card, exactly as shipped. Auto-save also means a
  mis-parsed capture is saved unseen; Undo and statement import are the
  mitigations.
- **(b) The retry queue stores plaintext capture data on the device.** Merchant,
  amount, card name and time sit in `localStorage` until the entry is saved,
  discarded or 7 days old. This is the one place Fynfo would hold financial
  plaintext outside Postgres ciphertext, and it contradicts spec 217's "No
  fragment is ever copied into storage". The constitution does not forbid it
  (`§2.1` concerns what reaches Supabase; `§5.1` bars persisting the DEK/PIN,
  which are never stored here), but it is a deliberate weakening: anyone with
  device access or a malicious browser extension can read pending entries. Kept
  minimal: only the fragment fields, a 20-entry cap, a 7-day max age, cleared on
  save or discard. The browser cannot encrypt entries because the DEK is
  HttpOnly. **Alternative if the owner rejects plaintext storage:** no queue; a
  failed save shows "Could not save" and the statement import covers the tap (as
  217 already assumes), or the Shortcut itself keeps the data and re-opens the
  URL on retry. Slice 3 can be dropped without affecting the others.
- **(c) PayNow/PayLah! input source needs an owner iOS feasibility check.** iOS
  Shortcuts cannot read other apps' notifications, and the payment screen or bank
  messages may not expose the needed fields. Slice 4 must not be committed until
  the owner confirms a source works on his device.
- **(d) `.shortcut` signing / iCloud link needs owner action.** The repo cannot
  generate a trusted installable file. Without the owner's iCloud link or signed
  file, slice 5 ships only the docs hook and an empty constant.
- **(f) Tolerant parsing widens accepted input.** Slice 6 lets raw `&`, `%`, `+`
  and spaces through, and a stamped `at` makes the capture time the moment the
  page opened rather than the tap time, a delay of seconds normally but longer if
  Safari opens late. Values are still length-capped, validated and rendered as
  text, and the confirm card and Undo bound a mis-parse.
- **(e) Undo must delete the row reliably.** `deleteExpense(id)` can fail
  (offline, expired session) or the owner can leave before the window ends. The
  Undo button shows only for the window; if the delete fails, the page keeps the
  "Saved" state with "Could not undo, delete it from Expenses" and a link to
  `PAGE_ROUTES.EXPENSES`. If the page closes before Undo completes the row
  remains and the owner deletes it from the list; no background cancel is
  attempted. Undo is never offered for a `duplicate` result (it would delete the
  earlier, intended row), and only targets the id returned by this save, scoped
  by `user_id` in `deleteExpense`.

## Open questions

- [x] Q: Is plaintext capture data in `localStorage` (slice 3, Risk b) acceptable
      with a 7-day max age and 20-entry cap, or should slice 3 be dropped in favour
      of "no queue, statement import covers it"? — Owner: Clarence — A: Default (owner approved 2026-12-17): Yes, accepted with a 20-entry cap and 7-day max age; slice 3 stays.
- [x] Q: Should a capture abandoned at the PIN prompt (vault locked, page closed)
      also enter the retry queue, or only network and server failures? — Owner:
      Clarence — A: Default (owner approved 2026-12-17): Only network and server failures; PIN-prompt abandonment does not enter the queue.
- [x] Q: Should auto-save have an on/off setting, and should a PIN unlock on the
      capture page itself also auto-save instead of showing the confirm card? —
      Owner: Clarence — A: Default (owner approved 2026-12-17): No auto-save setting; a PIN unlock on the capture page keeps the confirm card.
- [x] Q: Which PayNow/PayLah! input source works on your iPhone (share-sheet text,
      screenshot OCR, email or SMS)? Needs a feasibility check before slice 4. —
      Owner: Clarence — A: Default (owner approved 2026-12-17): Pending the owner's iOS feasibility check; slice 4 stays gated until the owner reports the working input source.
- [x] Q: Should PayNow/PayLah! captures get a statement dedup tier later, and does
      `src` need to be in the marker now for that? (Spec assumes optional and
      informational.) — Owner: Clarence — A: Default (owner approved 2026-12-17): `src` is optional and informational; no dedup tier.
- [x] Q: Merchant history match: exact after normalisation only, or also a
      prefix/token match for statement-style names like `GRAB*A-12345`? — Owner:
      Clarence — A: Default (owner approved 2026-12-17): Exact match after normalisation only; no prefix/token match.
- [x] Q: iCloud link only, or also a signed `.shortcut` file under
      `public/shortcuts/`? Who creates and signs it, and in which sharing mode? —
      Owner: Clarence — A: Default (owner approved 2026-12-17): iCloud link only; no signed `.shortcut` file.
- [x] Q: Undo window length (proposed 8 seconds), and sonner toast or in-page state
      only? — Owner: Clarence — A: Default (owner approved 2026-12-17): 8 seconds, with a sonner toast plus the in-page Saved state showing Undo.

## Close-out

Slices 1, 2, 3, 5 and 6 shipped direct to main, with no PRs. Commits on main:
slice 1 `c764c1a`, slice 2 `a1cc762`, slice 3 `9ef9705`, slice 5 `2802003`,
slice 6 `f8d89d7` and `cfb4f3a`.

Slice 4 (PayNow/PayLah! capture) is deferred and not built. It depends on an iOS
Notification trigger, which research found unreliable on iOS 27.0.1. Revisit it
in a new spec if the owner wants the feature.

Spec 223 (expense ingestion) later removed the Wallet card map and replaced
capture and statement matching. It supersedes the card-map parts of this spec.
