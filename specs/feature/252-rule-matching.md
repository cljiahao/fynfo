---
id: 252
slug: rule-matching
area: feature
status: shipped
author: Claude (builder), requested by Clarence on 2027-01-01
created: 2027-01-01
approved: 2027-01-01
shipped: 2027-01-01
impl_pr: https://github.com/cljiahao/fynfo/commit/6048bcff5267d5aa0ae3414325a82924fc638464
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§4.1'
  - '§4.2'
  - '§5.4'
constitution_overrides: []
---

# Spec 252: simpler merchant rule matching, dismissed suggestions and 500 rules

## Problem

Merchant rules are harder to use than they need to be. Paths below are under
`src/features/merchant-rules/`.

- "Dismiss" saves a disabled rule named `Dismissed: <text>`
  (`components/rule-suggestions.tsx:50-68`), so dismissals fill the rules list and use the 100
  places.
- A dismissal can come back. Deleting or enabling that row undoes it. A broader wording also
  returns, because only the exact candidate or rule text is checked (`lib/suggest-rules.ts:163-173`):
  after dismissing "soya bean", "soya" is suggested once "soya milk" is bought too.
- "Starts with word" matches a word **anywhere** in the name (`lib/matching.ts:33-47`), so "beef
  noodles" catches "Tongue Tip Lanzhou Beef Noodles".
- Two rules of one type that disagree always conflict (`lib/matching.ts:66-79`), even when one is
  clearly narrower ("steak" food, "steak apparel" fashion).
- A rule holds one text, so one group of merchants needs many rules.
- "Merchant rules saved. Existing expenses are unchanged." is still shown inside the Edit rule
  dialog when it is opened after a save (`hooks/use-merchant-rulebook.ts:141`,
  `components/merchant-rule-manager.tsx:596-598`).

## Constitution check

- Satisfies: `§2.1` and `§5.4` (rules and dismissals stay inside the encrypted rulebook; matching
  and the preview run on data decrypted in the unlocked session), `§2.2` (no new route), `§2.3`
  (existing actions keep their gates), `§2.5` (the new components are interactive forms and
  lists), `§2.6`, `§2.7`, `§4.1`, `§4.2`.
- Overrides: none. No `HARD` rule is touched. No new dependency.

## Solution shape

### A. Two match types

| Picker      | A rule with "steak" matches             | Does not match | Default for                                     |
| ----------- | --------------------------------------- | -------------- | ----------------------------------------------- |
| Contains    | Wagyu Steak, Steaks, Wagyu Steakhouse   | Mistake Cafe   | Rules made by hand                              |
| Starts with | Steak House, Steakhouse 88, Steaks Deli | Wagyu Steak    | Suggestions; rules made from a statement import |

- **Contains** is today's `starts` algorithm, unchanged: the text's words appear in order anywhere
  in the name, and the last may be the beginning of a word ("bus" does not match "Columbus").
- **Starts with** is the same comparison, anchored to the first word of the name.
- Helper text under the picker: "Contains: the words appear anywhere in the name. Starts with:
  the name begins with them. The last word can be unfinished, so steak also matches Steaks."
- Stored ids are new for the anchored type, because version 1's `starts` means "anywhere":

| Stored id    | Shown as             | Comes from                                   |
| ------------ | -------------------- | -------------------------------------------- |
| `exact`      | Exact (old)          | Existing rules only; not offered             |
| `name_start` | Starts with          | New                                          |
| `phrase`     | Contains words (old) | Existing rules only; not offered             |
| `contains`   | Contains             | New rules, and every version 1 `starts` rule |

- **Order**: `exact`, `name_start`, `phrase`, `contains`. Existing rules keep their order among
  themselves (`lib/matching.ts:49`).
- **Longer text wins** within one type. Length is that of the normalized text that matched (for a
  rule with several names, its longest matching name). "Steak Apparel Co" takes "steak apparel"
  over "steak". Rules of equal length that disagree still conflict, as now. The winning rule is
  taken whole: nothing is merged from the shorter one.
- **Behaviour change:** two existing rules that conflict today, with texts of different length,
  will resolve to the longer one.
- **Old rules** keep matching the same names until edited. Opening one preselects Contains for
  `phrase` and Starts with for `exact`, and says "Saving changes how this rule matches. It will
  usually match more names." Saving for any reason converts it; Cancel leaves it.

### B. Several names in one rule

- A rule matches if **any** of its names matches. Names are entered as chips: type, then Enter or
  "Add". Commas do not split, since merchant names contain them.
- Text left in the box is added on Save. A repeat of the same words is ignored. A rule needs at
  least one name. "Rule name", "Item / Brand", bank and category are unchanged.
- **Limits:** 20 names per rule, 256 characters each.

### C. Live preview

- While names, type or category change, the form shows: "12 saved expenses match, such as Steak
  House, Wagyu Steak" (up to 3 different names).
- If a category is chosen and some matches have another one (not counting "Other"): "4 of them
  are in another category (Shopping)." It warns only; Save stays enabled.
- Counts plain expenses (no refunds, transfers or card repayments) of any date, for this rule
  alone. Saved expenses carry no bank, so with a bank chosen the line adds "Bank is not checked".
- The preview compares the names saved in Fynfo, which can differ from bank statement text.
- **Only on the Rules tab**, which already has the expenses (`merchant-rules-panel.tsx` receives
  them). The statement import dialog keeps its list of matching statement rows
  (`merchant-rule-manager.tsx:368-385`). The other "Merchant rules" dialog
  (`merchant-rules-dialog.tsx`, `MerchantRulesButton`) has neither.
- **Hidden amounts:** no form, preview or names are shown (the manager already renders none,
  `merchant-rule-manager.tsx:439`).

### D. Suggestions

- Suggested rules use Starts with. Payment prefixes such as `SQ *` or `PAYPAL *` are **not**
  skipped by it. `lib/suggest-rules.ts` counts only what the anchored rule really catches, so a
  merchant whose names mostly carry a prefix gets no suggestion. The owner can make a Contains
  rule by hand.
- The other conditions from spec 251 stay. A name already caught by an enabled `contains`,
  `name_start` or `phrase` rule is still not suggested.
- Each suggestion has three actions: **Add** (as now), **Edit** and **Dismiss**. Edit opens the
  rule form prefilled; saving adds the rule, and Cancel changes nothing.
- **Add to an existing rule** is a choice inside that form, shown when at least one rule
  qualifies. The first choice, "No, make a new rule", is preselected. Picking a rule and saving
  adds the form's names to it instead of creating one.
- A rule qualifies if it is an enabled Contains or Starts with rule with the form's category, any
  bank, no Item / Brand and room for the names (20 at most), and each of those names, under
  **that rule's** type, catches no saved expense of another category. This is re-tested as the
  form is edited; a chosen rule that stops qualifying is unselected.
- The chosen rule keeps its own rule name, type, bank and Item / Brand, so those fields are
  disabled while it is chosen, and the preview uses its type. The choice is not offered while the
  form has a bank or an Item / Brand, which would be dropped.
- At 500 rules, Add is disabled with "Your rule list is full (500)". Edit stays available when a
  rule qualifies for the suggestion: the form then offers only existing rules, and Save is
  disabled if edits leave none. Otherwise Edit is disabled too. Dismiss still works (today the
  whole list is hidden, `lib/suggest-rules.ts:131`).

### E. Dismissed suggestions

- Dismissals are stored as texts, not rules. They do not count toward 500.
- A collapsed "Dismissed suggestions (N)" sits under the suggestions, each with **Restore**.
  After Restore: "Restored. It is suggested again if it still qualifies."
- A dismissal stays until restored. It blocks a suggested text when either one's words are a
  leading run of the other's: "soya bean" blocks "soya", and "soya" blocks "soya bean" and
  "soya milk". "soya bean" does not block "soya milk".
- So that "soya milk" can still be found, expenses whose words begin with a dismissed text are
  left out when suggestion texts are **built**. They still count in the category check. Only the
  resulting rule text is tested against dismissals, not the one-word candidate.
- **Limit:** 300 dismissals. At the limit, Dismiss is refused: "You have 300 dismissed
  suggestions. Restore some first." Old ones are never dropped, because they would come back.
- A rule the owner paused stays a rule and still blocks a suggestion as today.

**Existing "Dismissed: …" rows** move to the list automatically. A version 1 rule becomes a
dismissal only when all of these hold: disabled, mode `starts`, any bank, no Item / Brand, and
its name is exactly the generated `Dismissed: <text>`, cut to 256 characters as
`rule-suggestions.tsx:50-59` does. Anything else stays a rule. Repeated texts are merged.

### F. 500 rules

The limit rises from 100 to **500** (`constants.ts:1-6`). No migration is needed.

- The database accepts 262,144 bytes of ciphertext
  (`supabase/migrations/20261013000137_personal_merchant_rulebooks.sql:6,26`), mirrored by
  `ciphertextBytes` and `src/features/profile/lib/restore-payload.ts:26`.
- `src/lib/crypto.ts` base64-encodes the data, wraps it in JSON and base64-encodes again. The
  largest plaintext that fits is **147,405 bytes**. `payloadBytes` rises from 131,072 to
  **147,000** and no further.
- Approximate plaintext sizes, English text:

| Rules | Names each | Characters per name | Dismissals | Size   | Fits |
| ----- | ---------- | ------------------- | ---------- | ------ | ---- |
| 500   | 1          | 16                  | 200        | 103 KB | yes  |
| 500   | 3          | 16                  | 300        | 124 KB | yes  |
| 500   | 5          | 16                  | 500        | 154 KB | no   |
| 1000  | 1          | 16                  | 0          | 199 KB | no   |

- So 500 typical rules fit, but size is shared: long names, many names or non-Latin text (up to
  3 bytes a character) can fill it first. When a save is too large, say "Your rules are full.
  Delete some rules or names to save more." instead of today's "Check rule values and size limits
  before saving." (`use-merchant-rulebook.ts:120`). Nothing is dropped.
- A version 1 book grows by under 1 KB on upgrade, within the added room.
- **Not 1000:** it does not fit without a larger database limit, every save and tap would carry
  the bigger book, and several names per rule makes it unnecessary.
- The limits text (`components/rule-limits-text.tsx`) becomes: "You can save up to 500 rules,
  each with up to 20 names. Very long names can fill the space sooner. When rules disagree,
  Starts with beats Contains, then the longer name wins. If they are equally long, you choose.
  Older Exact rules still come first."

### G. Speed

Today each rule test splits the name and the rule text again. With 500 rules of several names,
over thousands of expenses or hundreds of statement rows, that is millions of splits.

- `matching.ts` prepares a rule list once (each name split and normalized), cached against the
  list, and looks rules up by text rather than testing each one. The public function stays the
  same.
- `suggest-rules.ts` splits each saved expense once and checks each distinct name against the
  rules once.
- The preview splits saved expenses once when the form opens, tests only the draft rule, and is
  deferred so typing never waits.

### H. Stored format

- Payload `schemaVersion: 2`: `{ schemaVersion, requestId, rules, dismissed, builtInMerchants? }`.
  A rule has `matchTexts` (1 to 20) in place of `matchText`. `dismissed` is up to 300 texts.
- `builtInMerchants` is reserved for spec 253, so that deploy 1 can already read it. Optional
  boolean: absent means on, and only `false` is written. Every upgrade, save and read-only path
  keeps it. This spec shows no UI for it, and it has no effect until spec 253.
- Version 1 is upgraded in memory on read (`starts` to `contains`, one text to a list) and saved
  as version 2 at the next save. No bulk rewrite. The revision check is unchanged.
- **No database migration.** The payload is one encrypted text column; server validation is the
  Zod schema (`schemas.ts:48-58`, `actions/rulebook-actions.ts:38-49,62`); the SQL checks size
  only, as does `supabase/tests/137-merchant-rulebooks.mjs`.
- Export: `EXPORT_VERSION` 7 to 8 (`src/features/profile/lib/export-data.ts:14`), adding
  `dismissedRuleTexts` and, beside it, `builtInMerchants`. Versions 4 to 7 keep the old rule
  shape in `export-validation.ts` and are upgraded on restore, dismissals included; with no
  `builtInMerchants` it is on. Restore must create a rulebook when there are dismissals or
  `builtInMerchants` is `false`, even with no rules (today only when rules exist,
  `restore-payload.ts:177-188`).

### I. Rollout: two separate deploys

| Deploy | Reads  | Writes | Rules page                                              |
| ------ | ------ | ------ | ------------------------------------------------------- |
| 1      | v1, v2 | v1     | Today's UI; a v2 book is read-only, with no suggestions |
| 2      | v1, v2 | v2     | Everything above                                        |

- **Deploy 1** contains the new matching (Starts with, longer wins) and accepts up to 500 rules
  and 147,000 bytes when reading, importing, filing taps and restoring. It **saves** at most 100
  rules and 131,072 bytes, so the build before it can still read what it writes. In memory it
  uses the version 2 shape and converts back on save; nothing is lost because it offers no
  version 2 choice. It does not move dismissals. It restores a version 8 export as a v2 book and
  exports a v2 book as version 8, keeping `builtInMerchants` both ways. A version 1 book cannot
  hold that field, so saving one loses nothing.
- **Deploy 2** saves version 2 only, carrying `dismissed` and `builtInMerchants` over from the
  loaded book. Its save action rejects version 1, so an older tab cannot
  overwrite a v2 book and lose names or dismissals; that tab sees "Rules were not saved" until
  reloaded.
- **Rolling back 2 to 1 is safe**: v2 books match and are read-only.
- **Rolling back past 1 after any v2 save is not**: the old build rejects the whole rulebook
  (`schemas.ts:50`). Rules cannot be viewed or edited, taps file without them
  (`capture-inbox-actions.ts` `readRules`), imports run without them and data export fails.
  Nothing is deleted; deploying 1 or 2 again restores it.

### J. Sketch

Desktop, Rules tab:

```
Merchant rules
  Suggested rules
    Starts with "gong cha": Food & Drink        5 matching, such as ...
    [Add] [Edit] [Dismiss]
  > Dismissed suggestions (2)
  [Search]  [Filters]                                      [New rule]
  Name     Matching                       Category    Bank   Status
  Steak    Contains: steak, wagyu +2      Food        All    Active
```

Rule form (dialog), 375px: one column, chips wrap, every control at least 44px high. The first
line appears only in a form opened by a suggestion's Edit, when a rule qualifies.

```
Add to an existing rule  [No, make a new rule v]
Rule name      [Steak places        ]
Names          (steak x) (wagyu x)
               [type a name       ] [Add]
Match type     [Contains v]
Category       [Food & Drink v]
Item / Brand   [                    ]
Bank           [All banks v]
12 saved expenses match, such as Steak House, Wagyu Steak
4 of them are in another category (Shopping).
[Save rule] [Cancel]
```

On desktop the form keeps its two columns, with Names across both.

- **Chips**: a labelled list; each remove button is named "Remove steak". Tab reaches each, Enter
  in the box adds, and adding or removing is announced. Focus returns to the box after a removal.
- **Preview**: a polite status line, updated after typing pauses.
- **Dismissed list**: a disclosure button with expanded state; each button is named "Restore:
  soya bean". After Restore, focus moves to the next one, or to the disclosure button.
- **Add to an existing rule**: a labelled select, keyboard operable. A change in which rules
  qualify, including losing the chosen one, is announced. After Save or Cancel, focus returns to
  the suggestion's Edit button, or to the suggestion list once it is gone.
- The saved message is cleared whenever the editor opens.

### Affected paths and slices

`MR` is `src/features/merchant-rules`, `PL` is `src/features/profile`. Tests sit in
`test/features/**` with their slice. Run order: 1a, 1b, release deploy 1, then 2a, then 2b with 2d
in parallel (no shared file), then 2c (it uses the props and the qualification check 2b adds),
release deploy 2.

| Slice            | Files                                                                                                                                                                                                                                                                                                                                    | Change                                                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1a reader        | `MR/{constants,schemas,types,index}.ts`, `MR/lib/{upgrade-rulebook (new),matching,suggest-rules,rule-table,blank-rule}.ts`, `MR/actions/rulebook-actions.ts`, `MR/hooks/use-merchant-rulebook.ts`, `MR/components/{merchant-rule-manager,rule-table,rule-suggestions}.tsx`, `src/features/import-review/components/statement-review.tsx` | v2 schema (with `builtInMerchants`) and upgrade, matching, speed, read-only v2                                                        |
| 1b reader        | `PL/lib/{export-data,export-validation,restore-payload,export-review-constants}.ts`, `PL/hooks/use-export-data.ts`                                                                                                                                                                                                                       | Read and write export version 8, both new fields                                                                                      |
| 2a writer core   | `MR/{constants,schemas,types,index}.ts`, `MR/lib/upgrade-rulebook.ts`, `MR/hooks/use-merchant-rulebook.ts`, `MR/actions/rulebook-actions.ts`, `PL/lib/restore-payload.ts`                                                                                                                                                                | Save v2 keeping both fields, move dismissals, new limits, messages                                                                    |
| 2b form and list | `MR/components/{merchant-rule-manager,rule-table,rule-limits-text}.tsx`, `MR/components/{match-texts-input,match-preview}.tsx` (new), `MR/lib/{blank-rule,rule-table}.ts`, `MR/lib/addable-rules.ts` (new)                                                                                                                               | Chips, two types, preview, stale message; add to an existing rule, behind optional `expenses`, from-suggestion and return-focus props |
| 2c suggestions   | `MR/lib/suggest-rules.ts`, `MR/components/{rule-suggestions,merchant-rules-panel}.tsx`, `MR/components/dismissed-suggestions.tsx` (new)                                                                                                                                                                                                  | D and E; pass those props; enable Edit at 500 with 2b's check                                                                         |
| 2d import        | `src/features/import-review/components/statement-review.tsx`                                                                                                                                                                                                                                                                             | New rules use Starts with (`:678` uses `exact`)                                                                                       |

Encryption-touching: the rulebook payload (same `encryptPayload`/`decryptPayload`), export and
restore. `tap-category.ts`, `capture-inbox-actions.ts` and `notification-panel.tsx` need no
change.

### Edge cases

- An apostrophe or punctuation can make a converted `phrase` rule stop matching a name it matched
  before (text "neill" and "O'Neill"), hence "usually more names".
- Two unrelated names of equal length that both match and disagree still conflict.
- A winning rule with no category lets a tap fall back to history, as today.
- A dismissal compares whole words, but words that differ only by a final "s" are the same, so
  dismissing "steak" also blocks "steaks". This applies to dismissals only.
- A dismissal saved in another tab is protected by the existing "changed elsewhere" check.
- Amounts hidden while the form is open: the form closes from view and the draft is kept, as now.
- `isBlankNewRule` compares fields with `===` (`lib/blank-rule.ts:22-24`); it must compare the
  list of names by content, and count unentered chip text as typed.

## Out of scope

| Not doing                  | Why                                                           |
| -------------------------- | ------------------------------------------------------------- |
| "Is exactly" for new rules | The owner does not use it; a longer Starts with is enough     |
| Wildcards (`steak*`)       | The last word is already open-ended                           |
| Regex                      | Users do not know it                                          |
| "Except" conditions        | A longer rule already overrides a shorter one                 |
| "Ends with"                | No need seen                                                  |
| Fuzzy matching             | Hard to predict, so wrong categories would be hard to explain |
| Amount conditions          | Matching is by name                                           |

Also not doing: built-in rules for well-known merchants (spec 253; only its stored on/off field is reserved
here), and exporting or sharing rules as a file (a possible later spec). Also: changing saved
expenses, applying Item / Brand to taps, any database migration, and any new dependency.

## Acceptance

Matching:

- [ ] "steak" Contains and Starts with give the results in table A; "bus" never matches
      "Columbus"
- [ ] Order is exact, Starts with, old phrase, Contains; longer text wins within each; equal
      length with different outputs conflicts
- [ ] A rule matches on any of its names; bank scope is unchanged
- [ ] Every version 1 `exact`, `phrase` and `starts` rule matches the same names after upgrade

Upgrade and storage:

- [ ] A v1 book is upgraded on read without a write, and saved as v2 at the next save
- [ ] A generated "Dismissed: …" row (including a 256-character cut) becomes a dismissal; one
      that is enabled, bank-scoped, renamed or has an Item / Brand stays a rule
- [ ] 500 rules save and 501 are refused; 20 names and 300 dismissals are the limits; too large a
      book gives the "rules are full" message and changes nothing
- [ ] A 147,000-byte payload encrypts to at most 262,144 bytes
- [ ] Export 8 round-trips; exports 4 to 7 restore with dismissals moved; a book with only
      dismissals restores
- [ ] `builtInMerchants: false` survives upgrade, every save, export 8 and restore, including a
      book with no rules or dismissals; absent means on, and `true` is never written

Rollout:

- [ ] Deploy 1 matches and files taps from a v2 book with 500 rules, shows it read-only, and
      never writes v2 itself (restore of a v8 file excepted) or more than 100 v1 rules
- [ ] Deploy 1 reads, restores and exports a v2 book with `builtInMerchants: false` unchanged
- [ ] Deploy 2's save action rejects a version 1 payload

Form, suggestions, dismissals:

- [ ] New rules default to Contains; suggestions and import rules use Starts with; no other type
      is offered
- [ ] Editing an old rule preselects its new type and shows the notice; Cancel changes nothing
- [ ] Chips add by Enter and button, remove by keyboard, ignore repeats, and keep unentered text
- [ ] Preview count, examples and other-category line are correct; nothing shows with amounts
      hidden or in either dialog
- [ ] A prefixed merchant is not suggested unless enough unprefixed names match
- [ ] A suggestion shows only Add, Edit and Dismiss; Edit prefills
- [ ] The form offers only qualifying rules, re-tested as names and category change; saving with
      one chosen adds the names to it and creates no rule
- [ ] At 500 rules, Add is disabled; Edit works only when a rule qualifies, and only adds to it
- [ ] "soya bean" dismissed: "soya" is not suggested after buying soya milk, "soya milk" alone
      can be; "soya" dismissed blocks both; Restore brings the suggestion back
- [ ] "steak" dismissed: "steaks" is not suggested either; rule matching does not ignore a final "s"
- [ ] Dismissals are not in the rules list or its count
- [ ] Opening the editor after a save shows no old "saved" message

Speed (500 rules, 3 names each, 300 dismissals, 5,000 expenses):

- [ ] Suggestions take under 1 second on the owner's computer (record the time in the PR; the
      test uses a looser ceiling of 3 seconds)
- [ ] One preview update takes under 50 ms; 500 statement rows are matched in under 200 ms

Gates:

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Manual, synthetic data, desktop, 375px and keyboard: form, chips, preview, the
      three suggestion actions, add to an existing rule, dismiss and restore, statement import rule, an Apple Pay tap
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: the category and name filled into new statement rows, the category of new
  taps, and the rulebook itself. Saved expenses are never changed. A bad upgrade could lose
  rules; the upgrade is pure, tested, and nothing is written until the owner saves.
- **Reversibility**: deploy 2 reverts to deploy 1 safely. Reverting past deploy 1 after a v2 save
  makes the rulebook unreadable to that build (see I). Version 8 exports cannot be restored by a
  build older than deploy 1.
- **Backout plan**: redeploy deploy 1. Do not go further back. Before deploy 2, export the data
  once as a safety copy.

## Open questions

- [x] Q: Should dismissing "steak" also block "steaks"? Owner: Clarence. A: yes, treating words
      that differ only by a final "s" as the same, for dismissals only.
      (accepted with the spec approval on 2027-01-01)
- [x] Q: Is 500 acceptable when very long rules could fill the space first? Owner: Clarence. A: yes,
      with the shared space and no migration. Guaranteeing more needs a migration raising the
      262,144-byte check in the table and the save function, plus the matching app limits.
      (accepted with the spec approval on 2027-01-01)
- [x] Q: Are 20 names per rule and 300 dismissals enough? Owner: Clarence. A: yes.
      (accepted with the spec approval on 2027-01-01)
