---
id: 251
slug: rule-suggestions
area: feature
status: shipped
author: Claude (builder), requested by Clarence on 2026-12-30
created: 2026-12-30
approved: 2026-12-30
shipped: 2026-12-31
impl_pr: https://github.com/cljiahao/fynfo/commit/ea29117f82997623d31e78d55f3a146567abc81b
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§4.2'
  - '§5.1c'
  - '§5.4'
  - '§6.3'
constitution_overrides: []
---

# Spec 251: merchant rules for Apple Pay taps, suggested rules and a larger inbox

## Problem

Saved merchant rules apply to statement imports only. A filed Apple Pay tap takes the category the
Shortcut sent, then past expenses with the exact same name, then "Other"
(`src/features/expenses/actions/capture-inbox-actions.ts:120-129`). Wallet itself gives no
category. So a merchant whose name changes on each tap keeps landing in "Other", and Fynfo never
suggests the rule that would fix it. Waiting taps are also limited: they expire after 90 days and
at most 200 can wait, after which new ones are rejected.

## Constitution check

- Satisfies: `§2.1` and `§5.4` (matching runs on data decrypted in the unlocked session; rules stay
  in the encrypted rulebook), `§2.2` and `§5.1c` (`/api/capture`, its reply and the Shortcut are
  unchanged; the capture key still reads nothing), `§2.3` (no new action; existing actions keep
  their gates), `§2.5` (the new components are client components: they use query and rulebook
  hooks), `§2.6`, `§2.7`, `§4.2`, `§6.3` (part C is a new forward-only migration).
- Overrides: none.

## Solution shape

A tap is sealed while the vault is locked and filed later by an unlocked session, so rules are
checked at filing. Replying "ok / fail / miss" to the Shortcut was considered and rejected: `§2.2`
keeps the reply opaque and `§5.1c` says a capture key "MUST NEVER read data".

### A. Category order when a tap is filed

1. The owner's saved rules.
2. Past expenses with the same name, ignoring "Other"
   (`suggestCategoryForMerchant`, `src/features/expenses/lib/merchant-category.ts:9-40`).
3. The `cat` the Shortcut sent (present only if "Use Model" was added to the Shortcut).
4. "Other".

**Behaviour change:** history now beats `cat`. A category the owner corrected once is no longer
overridden by the Shortcut's guess on the next tap.

- **Category only.** A rule's `displayName` is never applied to a tap: duplicate checks
  (`src/features/expenses/lib/capture-inbox.ts:40-66`) and statement matching compare the name.
- **Bank.** A tap has no bank. `matchMerchantRules`
  (`src/features/merchant-rules/lib/matching.ts:51-60`) takes `MerchantBank | null`; with `null`,
  every bank-scoped rule is skipped. Rules with "any bank" apply.
- A conflict, a winning rule with no category, or a rulebook that fails to load, decrypt or answer
  within `CAPTURE_HISTORY_TIMEOUT_MS` falls through to step 2. Filing never stops for it. As in
  statement matching, a conflict is any disagreement in name or category within the winning tier,
  and lower tiers are not tried.
- One pure function, `src/features/expenses/lib/tap-category.ts`, holds the order.
- `runCaptureInbox` reads the rulebook once per run, only when there are pending taps (beside the
  history read, `capture-inbox-actions.ts:233`). `addCaptureInboxEntry` reads it once per call
  (beside line 307). Both use the existing `getMerchantRulebook`
  (`src/features/merchant-rules/actions/rulebook-actions.ts:21-48`).
- **The capture link page uses the same order** (recommended). Today
  `src/features/expenses/components/capture-confirm.tsx:113-119` uses `cat`, then history, then
  "Other". It would use: the owner's pick on screen, then steps 1 to 4. It reads the rulebook even
  when amounts are hidden (nothing from a rule is shown), and waits for history and rules even
  when `cat` was sent, still capped by `CAPTURE_HISTORY_TIMEOUT_MS`.

### B. Suggested rules

No new store: saved expenses are the history, computed in the unlocked browser. Nothing is created
without the owner pressing a button.

**Which expenses count.** Kind `expense` only (no refunds, transfers or card repayments), dated in
the last 12 months. Expenses in "Other" are ignored everywhere below: "Other" is the default, not
a choice.

**"Similar", exactly.**

1. Split a name into words with the splitter `starts` already uses (`wordsForPrefix`,
   `matching.ts:22-31`, to be exported).
2. The candidate starts at the first word that is not all digits and not a payment-rail word
   (`NOISE_TOKENS`, `merchant-tokens.ts:5-20`, plus `grabpay`, `paypal`, `sq`, `sumup`, `stripe`,
   `fp`).
3. While every word in the candidate is generic (`the and a of my new old cafe coffee kopi
restaurant bakery kopitiam food foods house shop store mart market super minimart kitchen bar
pte ltd co www com`) and another word follows, add it, up to three words. All generic: no
   candidate. The candidate needs at least three letters.
4. Expenses with the same candidate form a group. The rule text is the longest run of leading words,
   from the candidate on, that the whole group shares, not extended past a word containing a digit.
   So `SHENG SIONG` suggests `sheng siong`, while `GRAB*A-12345` and `GRAB*B-456` suggest `grab`.
5. The rule is `starts`, any bank, no display name, the group's category.

**The check is on what the rule would catch, not on the group.** `starts` matches a word start
anywhere in a name (`matching.ts:33-47`), so `starts grab` also catches `GrabFood` and
`Pay at Grab`. Run the proposed rule over every saved expense that counts, plus older ones. It is
suggested only if:

- at least 3 expenses in the last 12 months match it,
- with at least 2 different spellings (`normalizeMerchant`; identical names are already handled by
  history),
- every match, of any age, has one and the same category (so Grab rides with GrabFood gives
  nothing),
- no enabled `phrase` or `starts` rule, of any bank, matches any of those names (adding a second
  one could make them disagree), and names an enabled `exact` rule covers do not count toward the
  3 and the 2,
- it was not dismissed (below).

At most **3** suggestions, ordered by match count, then newest date, then text. A later one that
matches a name an earlier one matches is dropped.

**Why not the spec 238 "merchant key".** `merchantKey`
(`src/features/import-review/lib/merchant-key.ts:12-20`) splits on spaces only and drops trailing
tokens of four or more characters with a digit. `GRAB*A-12345` and `GRAB*B-456` are each one token,
so they stay different keys. With a space (`GRAB* A-12345`) they would group. It is not reused.
`merchantTokens` (`merchant-tokens.ts:23-34`) is not used for rule text either: it removes digits
inside words, so `7eleven` would give text the rule cannot match.

**Accept.** "Add rule" appends the rule and saves through `useMerchantRulebook().save`
(`src/features/merchant-rules/hooks/use-merchant-rulebook.ts:112-171`), so the revision check,
"changed elsewhere" reload and "Save unconfirmed" check work as they do now. At 100 rules
(`merchant-rules/constants.ts:2`) no suggestions show; one line says the list is full. An accepted
rule **also applies to statement imports**, for every bank, and counts there as a known category
for auto-ticking. The card says so. Existing expenses are unchanged.

**Dismiss.** "Dismiss" saves the same rule **disabled**, labelled `Dismissed: <text>`. A candidate
whose words equal those of any disabled rule's text is not suggested. Deleting that rule brings the
suggestion back.

| Where dismissals live      | For                                                                 | Against                                                                                    |
| -------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Disabled rule (chosen)     | Encrypted, all devices, in export and restore, visible and undoable | Uses one of the 100 slots; shows in the list                                               |
| New rulebook payload field | Keeps the list clean                                                | Payload is strict, version 1 (`schemas.ts:48-53`); see below                               |
| Browser localStorage       | No rulebook write                                                   | Merchant names in plain text, per device, lost with browser data, not in export or restore |

A new payload field would make an older build reject the whole rulebook after a rollback, need
every save to carry it, need a new export version, and need restore
(`src/features/profile/lib/restore-payload.ts:177-188`) to rebuild it. The disabled rule needs
none of that: **no schema version change, no export change, no migration**. No PIN rekey flow
exists today, and a future one has nothing extra to re-encrypt.

**Placement.**

- Rules tab on Spending: a "Suggested rules" list above the saved rules, each with the rule text,
  category, match count, up to 3 example names, "Add rule" and "Dismiss".
- Notification bell: one line, "Suggested rules: N", linking to the Rules tab. **Recommended**,
  within spec 247's limits: it is not counted in the badge, reads only while the panel is open and
  after hydration, and adds no storage, action or server response. It does add one existing
  rulebook read per panel opening. The other option is the Rules tab only.

**Hidden amounts.** As the rules UI does now, no suggestion, name or bell line shows while amounts
are hidden.

**No import cycle.** `merchant-rules` imports category labels and the type from the expenses barrel
(`merchant-rules/schemas.ts:1`, `types.ts:1`), and expenses already imports `merchant-rules`
(`expenses/components/expense-entry.tsx:5`), so a cycle exists now. A server action must not join
it. Move `ExpenseType`, `EXPENSE_TYPES` and `EXPENSE_TYPE_LABELS` to `src/lib/expense-types.ts`;
expenses re-exports them, and `merchant-rules` imports them from `lib`. The suggestion code takes
its own small input type (`item`, `date`, `type`, `kind`); the page and the bell pass the expenses
in.

### C. Larger capture inbox

**Needs the owner's separate approval: it changes the production database.**

|              | Today   | Proposed |
| ------------ | ------- | -------- |
| Expiry       | 90 days | 365 days |
| Waiting taps | 200     | 1000     |

One new migration replaces `public.capture_ingest` (`CREATE OR REPLACE`, same signature, so its
grants stay) with only those two numbers changed
(`supabase/migrations/20261223000223_expense_capture_inbox.sql:88-91`). The per-key limits of 20 a
minute and 200 a day (`src/app/api/capture/route.ts:22-24`) stay.

**Where the two numbers appear.**

- SQL: that migration only.
- Tests: `supabase/tests/233-capture-inbox.mjs:216-232` (199 seeded rows, a count of 200, 91-day
  ageing).
- Docs: `specs/feature/233-background-apple-pay-capture.md:126-128` and `:304`. It stays as the
  record of what shipped; this spec supersedes the two numbers.
- App code, UI text, `CONSTITUTION.md` and governance 232: not repeated. A full inbox answers 429
  (`route.ts:91`) without naming a number.

**Row limit: a fix is required.** `readInbox` is one unpaginated select
(`capture-inbox-actions.ts:71-90`). The repo's Supabase config caps a response at 1000 rows
(`supabase/config.toml:18`); the hosted project's setting is not in the repo. 1000 rows fits
exactly, with no margin, and a lower hosted setting would silently hide held taps. So
`readInbox` reads in pages of 500, oldest first, advancing by the rows returned until a page is
empty. Not `readAllRows` (`src/lib/read-all-rows.ts`): it fails when the count changes, which a tap
arriving mid-read would do. This fix ships before the migration.

**Draining a full inbox.** Each run reads every waiting row, opens every held one, reads the whole
expense history and files 50 taps one by one. The client starts the next run at once while more
remain (`use-capture-inbox.ts:121-142`); the 60-second interval (line 26) only limits re-checks
when the tab becomes visible again. So 1000 taps take 20 runs back to back.

- Time: not measured. At an assumed 50 to 150 ms per save, plus the reads, about 1 to 3 minutes.
- Data: each row is about 2 KB, so up to about 2 MB read from the database per run.
- Closing the tab or locking the vault stops it safely; the rest file at the next unlock.
- Acceptable for a rare month-long absence: no change to batching is proposed. Slice 4 records the
  measured time for a full synthetic inbox; above 5 minutes, raise it with the owner before the
  migration.

**A leaked capture key.** It still reads nothing. At 200 a day it fills an empty inbox in 5 days
(today 1), and the entries stay up to 365 days. They are **filed as expenses automatically** at the
next unlock, so the worst case to clean up by hand grows from 200 to 1000 fake expenses. Revoking
the key offers to discard what it sent (spec 233), which covers those still waiting. If the clean-up
risk is too high, 500 is the safer number.

### Affected paths and slices

Slice 1 goes first. Slices 2 and 3 share no file and can run in parallel. Slice 4 is separate: it
follows slice 2 (same action file) and needs its own approval.

| Slice        | Path                                                                                     | Change                                                   |
| ------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1 groundwork | `src/lib/expense-types.ts` (new)                                                         | Category type, list and labels                           |
| 1            | `src/features/expenses/{types,constants}.ts`                                             | Re-export them                                           |
| 1            | `src/features/merchant-rules/{schemas,types}.ts`, `lib/rule-table.ts`                    | Import from `lib`                                        |
| 1            | `merchant-rules/components/{merchant-rule-manager,merchant-suggestion,rule-toolbar}.tsx` | Import from `lib`                                        |
| 1            | `merchant-rules/lib/{matching,merchant-tokens}.ts`                                       | Bank may be `null`; export word splitter and noise words |
| 2 filing     | `src/features/expenses/lib/tap-category.ts` (new)                                        | The order in A                                           |
| 2            | `expenses/actions/capture-inbox-actions.ts`                                              | Read rules, use the order                                |
| 2            | `expenses/components/capture-confirm.tsx`                                                | Same order                                               |
| 3 suggest    | `merchant-rules/lib/suggest-rules.ts` (new)                                              | Pure suggestion function                                 |
| 3            | `merchant-rules/components/rule-suggestions.tsx` (new)                                   | List and bell line                                       |
| 3            | `merchant-rules/components/merchant-rules-panel.tsx`, `merchant-rules/index.ts`          | Show list, export                                        |
| 3            | `src/app/dashboard/spending/spending-view.tsx`                                           | Pass expenses to the panel                               |
| 3            | `expenses/components/notification-panel.tsx`, `src/lib/constants/routes.ts`              | Bell line and Rules link                                 |
| 4 inbox      | `supabase/migrations/<timestamp>_capture_inbox_limits.sql` (new)                         | 365 days, 1000 waiting                                   |
| 4            | `expenses/actions/capture-inbox-actions.ts` (`readInbox` only)                           | Read in pages                                            |
| 4            | `supabase/tests/233-capture-inbox.mjs`                                                   | New numbers                                              |

Tests sit with each slice. Parts A and B change no encryption code, server action signature,
data model or dependency, and need no migration.

### Alternative considered

Letting the capture key write straight into expenses (raised by the owner). The vault uses one
symmetric key, so encrypting an expense in today's format needs the same key that decrypts
everything. Public-key-sealed rows written directly into expenses would give no read access, but
every expense reader would need a second format and duplicate checks would still wait for unlock.
Not proposed.

## Out of scope

The Shortcut, `/api/capture` and its reply; applying a rule's display name to taps; changing saved
expenses; rules created automatically; suggestions for mixed categories; editing a suggestion
before adding it (edit the rule afterwards); changes to statement matching; any migration in parts A and B; the
rate limits; any new dependency.

## Acceptance

Category order (both inbox paths and the capture page):

- [ ] An any-bank rule beats history and `cat`; a bank-scoped rule is ignored
- [ ] History other than "Other" beats `cat`; "Other"-only history lets `cat` apply; neither gives
      "Other"
- [ ] A conflict, a rule with no category, a rulebook read that throws or times out: the tap is
      still filed, by the next source
- [ ] A rule's display name never changes the saved name
- [ ] One rulebook read per inbox run of several taps; none when nothing is pending

Suggestions:

- [ ] `GRAB*A-1`, `GRAB*B-2`, `GRAB*C-3`, all transport, suggest `starts grab`; adding one
      GrabFood in food suggests nothing
- [ ] Nothing for 2 expenses, one repeated spelling, refunds, "Other" only, or matches older than
      12 months only; an old match in another category blocks
- [ ] `the coffee bean` keeps its generic words; a name of only generic words gives nothing
- [ ] A rule that would catch a name where the word is not first counts it
- [ ] Covered, dismissed and overlapping candidates are dropped; never more than 3; same input in
      any order gives the same output
- [ ] Add and Dismiss save through the rulebook hook; conflict, unconfirmed and 100 rules behave as
      above
- [ ] Nothing shows with amounts hidden; the badge count is unchanged by suggestions
- [ ] Rulebook payload stays `schemaVersion: 1`

Larger inbox:

- [ ] A tap is stored with 999 waiting and rejected with 1000; concurrent inserts cannot pass 1000
- [ ] A 364-day row survives the next insert; a 366-day row is removed
- [ ] `readInbox` returns every row when the server returns fewer than asked per page, and when a
      row arrives between pages
- [ ] A full synthetic inbox drains completely; the time is recorded in the PR
- [ ] Migration replayed locally; applied to production only with the owner's approval

Gates:

- [ ] `merchant-rules` imports nothing from `@/features/expenses`
- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Manual, synthetic data, 375px and keyboard: add and dismiss on the Rules tab, the bell line,
      and a tap filed by a rule
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: the category of newly filed taps, and, once a rule is accepted, statement
  import categories. A broad rule such as `starts grab` can catch a future merchant of another
  kind; the check only knows what is already saved.
- **Reversibility**: a git revert. Added and dismissed rules are ordinary rules that the old build
  reads; delete them in the Rules tab if unwanted. Taps already filed keep their category and can
  be edited.
- **Backout plan**: revert slices 3, 2, 1.
- **Part C**: migrations are forward-only, so rollback is a second migration replacing the function
  again. Lowering the cap back to 200 deletes nothing; new taps are rejected until the queue is
  below it. **Restoring 90 days deletes** waiting taps older than that at the next insert, so
  unlock and drain first. The paged read can stay.

## Open questions

- [x] Q: Should "Other" expenses be ignored when judging a suggestion, rather than blocking it?
      Unrecognised taps land in "Other", so blocking would stop most suggestions. Owner: Clarence.
      A: recommended yes. (owner approved 2026-12-30)
- [x] Q: Add the unbadged bell line, or Rules tab only? Owner: Clarence. A: recommended add it. (owner approved 2026-12-30)
- [x] Q: Is a disabled rule in the list acceptable as a "dismissed" record? Owner: Clarence. A:
      recommended yes. (owner approved 2026-12-30)
- [x] Q: Should the capture link page use the same category order? Owner: Clarence. A: recommended
      yes. (owner approved 2026-12-30)
- [x] Q: Approve part C's production migration, at 365 days and 1000 taps? Owner: Clarence. A:
      recommended yes, with the paged read first; choose 500 if 1000 fake expenses would be too much
      to clean up after a leaked key. (owner approved 2026-12-30)
- [x] Q: Are 3 expenses, 2 spellings, 12 months and at most 3 suggestions right? Owner: Clarence.
      A: recommended yes as a start. (owner approved 2026-12-30)
