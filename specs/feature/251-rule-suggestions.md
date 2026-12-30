---
id: 251
slug: rule-suggestions
area: feature
status: draft
author: Claude (builder), requested by Clarence on 2026-12-30
created: 2026-12-30
approved:
shipped:
impl_pr:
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
constitution_overrides: []
---

# Spec 251: merchant rules for Apple Pay taps, and suggested rules

## Problem

Saved merchant rules apply to statement imports only. A filed Apple Pay tap takes the category the
Shortcut sent, then past expenses with the exact same name, then "Other"
(`src/features/expenses/actions/capture-inbox-actions.ts:120-129`). Wallet itself gives no
category. So a merchant whose name changes on each tap keeps landing in "Other", and Fynfo never
suggests the rule that would fix it.

## Constitution check

- Satisfies: `§2.1` and `§5.4` (matching runs on data decrypted in the unlocked session; rules stay
  in the encrypted rulebook), `§2.2` and `§5.1c` (`/api/capture`, its reply and the Shortcut are
  unchanged; the capture key still reads nothing), `§2.3` (no new action; existing actions keep
  their gates), `§2.5` (the new components are client components: they use query and rulebook
  hooks), `§2.6`, `§2.7`, `§4.2`.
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

### Affected paths and slices

Slice 1 goes first. Slices 2 and 3 share no file and can run in parallel.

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

Tests sit with each slice. No encryption code, server action signature, data model or dependency
changes.

## Out of scope

The Shortcut, `/api/capture` and its reply; applying a rule's display name to taps; changing saved
expenses; rules created automatically; suggestions for mixed categories; editing a suggestion
before adding it (edit the rule afterwards); changes to statement matching; any migration or new
dependency.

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

## Open questions

- [ ] Q: Should "Other" expenses be ignored when judging a suggestion, rather than blocking it?
      Unrecognised taps land in "Other", so blocking would stop most suggestions. Owner: Clarence.
      A: recommended yes.
- [ ] Q: Add the unbadged bell line, or Rules tab only? Owner: Clarence. A: recommended add it.
- [ ] Q: Is a disabled rule in the list acceptable as a "dismissed" record? Owner: Clarence. A:
      recommended yes.
- [ ] Q: Should the capture link page use the same category order? Owner: Clarence. A: recommended
      yes.
- [ ] Q: Are 3 expenses, 2 spellings, 12 months and at most 3 suggestions right? Owner: Clarence.
      A: recommended yes as a start.
