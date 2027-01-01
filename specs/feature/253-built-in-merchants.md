---
id: 253
slug: built-in-merchants
area: feature
status: shipped
author: Claude (builder), requested by Clarence on 2027-01-01
created: 2027-01-01
approved: 2027-01-01
shipped: 2027-01-01
impl_pr: https://github.com/cljiahao/fynfo/commit/e819b98968e60a9297967fb5ca600409b2997727
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§4.1'
  - '§4.2'
  - '§5.4'
constitution_overrides: []
---

# Spec 253: built-in list of Singapore merchants

## Problem

A new user's Apple Pay taps and statement rows have no category until they make rules or build up
history. A tap falls back to the Shortcut's `cat`, then "Other"
(`src/features/expenses/lib/tap-category.ts:12-27`), and a statement row starts as "Other"
(`src/features/import-review/lib/statement-parser.ts:370`) and waits for the owner as a new
merchant (`src/features/import-review/lib/row-readiness.ts:107-108`). Everyone has to teach Fynfo
that FairPrice is groceries.

**Depends on spec 252** (`specs/feature/252-rule-matching.md`). Build this after its second
deploy. 252 lists "built-in starter rules" as a later spec; this is it.

252's version 2 rulebook payload, export version 8 and restore include this spec's on/off field,
`builtInMerchants`, from the first deploy (see "The switch").

## Constitution check

- Satisfies: `§2.1` and `§5.4` (the list is public static data; matching it runs on names decrypted
  in the unlocked session; the on/off choice sits inside the encrypted rulebook), `§2.2` (no new
  route; `/api/capture` is unchanged), `§2.3` (no new action; existing actions keep their gates),
  `§2.4`, `§2.5` (the new component is interactive: a checkbox and a disclosure), `§2.6`, `§2.7`,
  `§4.1`, `§4.2`.
- Overrides: none. No new dependency, no migration.

## Solution shape

### A. The list

- Hand-written static data in the app, from public knowledge. **Never collected or derived from any
  user's expenses**, and not sent anywhere or fetched at run time.
- Not rules: not in the rulebook, not editable, not exported, not counted toward the 500.
- It sets the **category only**. The extracted name, and Item / Brand, stay as they are.

**Inclusion test.** A merchant goes in only if all of these hold. If in doubt, it stays out.

1. Nearly every purchase there belongs to one category.
2. The category is one of the keys in `src/lib/expense-types.ts:1-15`, and not `other`.
3. It is a national service or a brand most people in Singapore would recognise.
4. Its match text cannot reasonably sit in another business's name. Ordinary words ("steak",
   "popular", "unity", "cold") never stand alone.
5. The text has at least three letters or digits.

### B. Matching

Same word splitting as rules (`src/features/merchant-rules/lib/matching.ts:24-31`: apostrophes
vanish, other punctuation separates words) and the same two types and precedence as 252: **Starts
with** (stored id `name_start`) beats **Contains** (`contains`), then the longer text wins. If two equally good entries disagree, the
list gives no answer.

**One difference from rules: whole words only.** 252 lets the last word of a rule be unfinished,
which is right for a rule the owner can see and test, and wrong for a list applied to everyone:
"ryde" would catch "Ryder", "esso" would catch "Essong", "giant" would catch "Gianti". The few
spellings that need it are listed as separate texts.

This is a small function of its own, so `matching.ts` does not change.

**Payment prefixes.** Contains entries still match behind `NETS`, `SQ *` or `FP*`. Starts with
entries, used where the word is common mid-name, do not. That miss is deliberate: it falls back to
today's behaviour.

### C. Order of sources

The list only fills gaps. It never overrides the owner, never edits saved expenses and never causes
a "rules disagree" prompt.

**Apple Pay taps** (both inbox paths and the capture link page):

1. The owner's pick on screen (capture link page only).
2. The owner's saved rules.
3. Past expenses with exactly the same name, ignoring "Other"
   (`src/features/expenses/lib/merchant-category.ts:9-40`).
4. **The built-in list.**
5. The `cat` the Shortcut sent.
6. "Other".

**Behaviour change:** for a listed merchant, the list now beats the Shortcut's `cat`.

**Statement import.** Today: a category set by hand, then a rule, then history; anything else waits
for the owner (`row-readiness.ts:100-108`, `use-import-readiness.ts:68-96`). History here is
plain purchases from the 12 months up to the statement's end, not "Other", grouped by
`merchantKey`, which drops trailing references and country words
(`src/features/import-review/lib/category-history.ts:20-56`, `merchant-key.ts:12-20`). New order:

1. Set by hand.
2. Saved rules. If they disagree, the row still asks; the list is not consulted.
3. History with one category.
4. History with mixed categories: the row still asks, as now.
5. **The built-in list**: the row is ready, like a history match (open question 2).
6. No match: the row asks, as now.

The list is matched against the statement's source text, as rules are. Rows held for another
reason (scanned, duplicate) keep their reason and are pre-filled with the list's category.

**When the list is not used.** If the rulebook cannot be read, the switch and the rules are unknown,
so the list is skipped. If history cannot be read, it is skipped too, or it could contradict the
owner. No rulebook record at all is different: it means on. Today `readRules` returns an empty list
for both cases (`src/features/expenses/actions/capture-inbox-actions.ts:135-152`); it must tell
them apart.

**Not covered:** manual quick add and pasted rows.

### D. Correcting a wrong category

- **Make a rule.** It beats the list and history, on every name it matches. This is the sure fix,
  and the only one that keeps a listed merchant in "Other".
- **Edit the expense.** For taps, history then wins for that exact name, taking the most used
  category, newest on a tie. So one edit may be outvoted by earlier taps the list filed the same
  way, and a name that changes each time (a store number) is not covered.
- In statement import, one edit beside unedited ones makes the history mixed, so the row asks.

### E. The switch

One checkbox, on by default.

| Where                                                | For                                                                             | Against                                                                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Field in the version 2 rulebook payload (**chosen**) | Encrypted, all devices, existing save and conflict check, read where rules are  | 252 carries it through export and restore                                                                                   |
| Column on `planner_settings`                         | Existing per-user settings row (`20261119000193_planner_coverage_settings.sql`) | Belongs to the planner; needs a migration, a new action, a change to the restore function and a second read on every filing |
| Browser localStorage                                 | No schema                                                                       | Per device, lost with browser data, not in export or restore, and unreadable by the server action that files taps           |

**Spec 252 includes it**, from its first deploy:

- Payload field `builtInMerchants: boolean`, optional. Absent means on. Only `false` is written.
- The deploy 1 reader accepts it, and every upgrade, save and read-only path keeps it.
- Export version 8 carries it beside `dismissedRuleTexts`; absent in older files means on.
- Restore creates a rulebook when the value is `false`, even with no rules or dismissals (today a
  rulebook is made only when rules exist, `src/features/profile/lib/restore-payload.ts:177-188`).

**No rulebook yet:** the list works. Turning it off saves a rulebook with no rules.

### F. Suggested rules

With the switch on, a suggestion (`src/features/merchant-rules/lib/suggest-rules.ts:126-218`, as
amended by 252) is dropped when the list gives **every** saved name it would catch the same
category. If any name is unlisted or listed under another category, so the owner's history differs,
it is still suggested. With the switch off, suggestions behave as in 252.

### G. UI

On the Rules tab only, under the saved rules. Not in the statement import dialog.

```
Desktop
Merchant rules
  Suggested rules ...
  > Dismissed suggestions (2)
  [Search]                                                 [New rule]
  Name     Matching          Category     Bank    Status
  ...
  Built-in merchants
  [x] Use the built-in list
      Sets a category for well-known Singapore merchants when your rules
      and past expenses have none.
  > See the list (96)
      Food & Drink
        McDonald's, KFC, Burger King, Toast Box, ...
      Groceries
        FairPrice, Sheng Siong, Cold Storage, ...

375px
Built-in merchants
[x] Use the built-in list
    Sets a category for well-known
    Singapore merchants when your
    rules and past expenses have none.
> See the list (96)
```

- **List**: read-only names grouped under category headings, wrapping text, no search, no match
  texts.
- **Keyboard**: two tab stops. Space toggles the checkbox; Enter or Space opens the list. The whole
  checkbox row is at least 44px high.
- **Screen reader**: a labelled section with a heading; the checkbox is described by the helper
  text; the disclosure reports expanded or collapsed; each category is a heading with a list. A save
  is announced by the existing status line.
- **Saving**: the checkbox is disabled while rules load, save, or need a reload, like other rule
  controls. It does not flip until the save is confirmed.
- **Hidden amounts**: the section is not shown, as with the rule list
  (`components/merchant-rule-manager.tsx:439`). Filing taps is unaffected; no list or rule text is
  shown there.
- The checkbox is the existing `src/components/ui/checkbox.tsx`.

### H. Initial list

**C** = Contains, **S** = Starts with. Each text matches whole words. **?** = unsure; see the note.
Spellings on statements and Wallet taps are from general knowledge and have not been checked
against any real data. Closures and ownership of Cathay, Gong Cha, BlueSG, Deliveroo, Jetstar, Cold
Storage, Giant, CS Fresh, Simba and M1 were checked on the web on 2027-01-01; no other entry was.

| Merchant           | Match texts                                   | Category        | Note                                  |
| ------------------ | --------------------------------------------- | --------------- | ------------------------------------- |
| FairPrice          | C `fairprice`, C `ntuc fp`                    | `groceries`     | `ntuc` alone is too broad             |
| Sheng Siong        | C `sheng siong`, C `shengsiong`               | `groceries`     |                                       |
| Cold Storage       | C `cold storage`                              | `groceries`     |                                       |
| CS Fresh           | C `cs fresh`                                  | `groceries`     |                                       |
| Prime Supermarket  | C `prime supermarket`                         | `groceries`     |                                       |
| RedMart            | C `redmart`                                   | `groceries`     |                                       |
| Giant              | S `giant`                                     | `groceries`     | ? also starts other business names    |
| 7-Eleven           | C `7 eleven`                                  | `groceries`     | ? could be `food_drink`               |
| McDonald's         | C `mcdonalds`                                 | `food_drink`    |                                       |
| KFC                | C `kfc`                                       | `food_drink`    |                                       |
| Burger King        | C `burger king`                               | `food_drink`    |                                       |
| Jollibee           | C `jollibee`                                  | `food_drink`    |                                       |
| MOS Burger         | C `mos burger`                                | `food_drink`    |                                       |
| Pizza Hut          | C `pizza hut`                                 | `food_drink`    |                                       |
| Domino's           | C `dominos pizza`                             | `food_drink`    |                                       |
| Subway             | S `subway`                                    | `food_drink`    |                                       |
| Starbucks          | C `starbucks`                                 | `food_drink`    |                                       |
| Toast Box          | C `toast box`                                 | `food_drink`    |                                       |
| Ya Kun             | C `ya kun`                                    | `food_drink`    |                                       |
| Coffee Bean        | C `coffee bean`                               | `food_drink`    |                                       |
| Koufu              | C `koufu`                                     | `food_drink`    |                                       |
| Kopitiam           | C `kopitiam`                                  | `food_drink`    | Also the general word for coffee shop |
| Food Republic      | C `food republic`                             | `food_drink`    |                                       |
| Old Chang Kee      | C `old chang kee`                             | `food_drink`    |                                       |
| BreadTalk          | C `breadtalk`                                 | `food_drink`    |                                       |
| LiHO               | C `liho`                                      | `food_drink`    |                                       |
| CHAGEE             | C `chagee`                                    | `food_drink`    |                                       |
| Din Tai Fung       | C `din tai fung`                              | `food_drink`    |                                       |
| foodpanda          | C `foodpanda`                                 | `food_drink`    | ? also sells groceries                |
| GrabFood           | C `grabfood`                                  | `food_drink`    |                                       |
| Shell Out          | S `shell out`                                 | `food_drink`    | Stops the Shell entry catching it     |
| SimplyGo           | C `simplygo`, C `bus mrt`, C `transitlink`    | `transport`     |                                       |
| EZ-Link            | C `ez link`                                   | `transport`     | ? top-ups also pay at shops           |
| ComfortDelGro      | C `comfortdelgro`, C `cdg zig`                | `transport`     |                                       |
| Gojek              | C `gojek`                                     | `transport`     |                                       |
| TADA               | S `tada`                                      | `transport`     |                                       |
| Ryde               | S `ryde`                                      | `transport`     |                                       |
| GetGo              | S `getgo`                                     | `transport`     |                                       |
| Shell              | S `shell`                                     | `transport`     | ? station shops sell food too         |
| Esso               | C `esso`                                      | `transport`     |                                       |
| Caltex             | C `caltex`                                    | `transport`     |                                       |
| SPC                | S `spc`                                       | `transport`     | ? short                               |
| SP Group           | C `sp group`, C `sp digital`, C `sp services` | `bills`         | Never `sp` alone                      |
| Geneco             | C `geneco`                                    | `bills`         |                                       |
| Senoko Energy      | C `senoko energy`                             | `bills`         |                                       |
| Singtel            | C `singtel`                                   | `bills`         | ? also sells phones                   |
| StarHub            | C `starhub`                                   | `bills`         |                                       |
| M1                 | C `m1 limited`                                | `bills`         | ? statement spelling unknown          |
| SIMBA              | C `simba telecom`                             | `bills`         | ? statement spelling unknown          |
| Circles.Life       | C `circles life`                              | `bills`         |                                       |
| Town Council       | C `town council`                              | `bills`         |                                       |
| IRAS               | S `iras`                                      | `bills`         | ? tax has no category of its own      |
| Great Eastern      | C `great eastern`                             | `insurance`     |                                       |
| Prudential         | C `prudential`                                | `insurance`     |                                       |
| AIA                | S `aia`                                       | `insurance`     |                                       |
| Income             | C `ntuc income`, C `income insurance`         | `insurance`     |                                       |
| Singlife           | C `singlife`                                  | `insurance`     |                                       |
| Manulife           | C `manulife`                                  | `insurance`     |                                       |
| Tokio Marine       | C `tokio marine`                              | `insurance`     |                                       |
| Etiqa              | C `etiqa`                                     | `insurance`     |                                       |
| Guardian           | S `guardian`                                  | `health`        | ? sells toiletries; also a newspaper  |
| Watsons            | S `watsons`                                   | `health`        | ? could be `shopping`                 |
| Unity Pharmacy     | C `unity pharmacy`                            | `health`        |                                       |
| SingHealth         | C `singhealth`                                | `health`        |                                       |
| Polyclinics        | C `polyclinic`, C `polyclinics`               | `health`        |                                       |
| Singapore General  | C `singapore general hospital`                | `health`        |                                       |
| Raffles Medical    | C `raffles medical`                           | `health`        |                                       |
| Anytime Fitness    | C `anytime fitness`                           | `health`        | ? could be `subscriptions`            |
| Netflix            | C `netflix`                                   | `subscriptions` |                                       |
| Spotify            | C `spotify`                                   | `subscriptions` |                                       |
| Disney+            | C `disney plus`, C `disneyplus`               | `subscriptions` | ? statement spelling unknown          |
| YouTube Premium    | C `youtube premium`, C `youtubepremium`       | `subscriptions` |                                       |
| ChatGPT            | C `chatgpt`, C `openai`                       | `subscriptions` |                                       |
| Claude             | C `claude ai`                                 | `subscriptions` |                                       |
| Golden Village     | C `golden village`                            | `entertainment` |                                       |
| Shaw Theatres      | C `shaw theatres`                             | `entertainment` |                                       |
| SISTIC             | C `sistic`                                    | `entertainment` |                                       |
| Best Denki         | C `best denki`                                | `electronics`   |                                       |
| Challenger         | S `challenger`                                | `electronics`   | ? an ordinary word                    |
| Uniqlo             | C `uniqlo`                                    | `shopping`      |                                       |
| Cotton On          | C `cotton on`                                 | `shopping`      |                                       |
| Charles & Keith    | C `charles keith`                             | `shopping`      |                                       |
| Decathlon          | C `decathlon`                                 | `shopping`      |                                       |
| Sephora            | C `sephora`                                   | `shopping`      |                                       |
| Popular            | C `popular book`                              | `shopping`      |                                       |
| Kinokuniya         | C `kinokuniya`                                | `shopping`      |                                       |
| Daiso              | C `daiso`                                     | `shopping`      |                                       |
| Singapore Airlines | C `singapore airlines`, C `singaporeair`      | `travel`        |                                       |
| Scoot              | S `scoot`                                     | `travel`        |                                       |
| Jetstar            | C `jetstar`                                   | `travel`        | Stops flying to Singapore August 2027 |
| AirAsia            | C `airasia`                                   | `travel`        |                                       |
| Agoda              | C `agoda`                                     | `travel`        |                                       |
| Booking.com        | C `booking com`                               | `travel`        |                                       |
| Airbnb             | C `airbnb`                                    | `travel`        |                                       |
| Community Chest    | C `community chest`                           | `charity`       |                                       |
| Giving.sg          | C `giving sg`                                 | `charity`       |                                       |

Nothing qualifies for `gift`.

**Left out on purpose**

| Left out                                            | Why                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------- |
| Grab, Shopee, Lazada, Amazon, Taobao                | Sell across categories; `Grab*` covers rides and food               |
| Mustafa, Don Don Donki, IKEA, Courts, Harvey Norman | Sell across categories                                              |
| Apple, Google, Microsoft, Klook                     | One name, many kinds of purchase                                    |
| `sp`                                                | Also the card prefix on many online shops (`SP *`)                  |
| `ntuc`, `unity`, `popular`, `cold`                  | Several businesses or an ordinary word; the longer text is used     |
| H&M                                                 | Fails the three-character test (`h m`)                              |
| Cheers                                              | Also a common bar name                                              |
| Cathay Cineplexes                                   | Closed September 2025                                               |
| Deliveroo                                           | Left Singapore March 2026                                           |
| Gong Cha                                            | All outlets closed October 2025; no 2026 reopening found            |
| BlueSG                                              | Stopped August 2025; its successor, Flexar, is not yet widely known |

### I. Upkeep and cost

- Each change is a code change. A test fails on: a repeated text, one text with two categories, a
  text under three letters or digits, a text not already in split form, an unknown or `other`
  category, or a merchant with no text.
- A second test pins look-alikes that must not match, such as `Ryder Cafe`, `SP *Some Shop`,
  `Grab* A-1` and `The Guardian`, and the overlaps that must resolve,
  such as `Shell Out`.
- About 110 short strings: roughly 3 to 5 KB before compression in the client bundle (estimate,
  confirmed at build). One name costs one pass over them; 500 statement rows is about 60,000
  substring checks, a few milliseconds.

### Affected paths and slices

`MR` is `src/features/merchant-rules`, `EX` is `src/features/expenses`, `IR` is
`src/features/import-review`. Tests sit in `test/features/**` with their slice. Slice 1 first;
slices 2, 3 and 4 share no file and can run in parallel.

| Slice    | Files                                                                                                                                                                     | Change                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1 list   | `MR/lib/built-in-merchants.ts`, `MR/lib/built-in-category.ts` (both new), `MR/index.ts`                                                                                   | Data, `builtInCategory(name)`, export                        |
| 2 taps   | `EX/lib/tap-category.ts`, `EX/actions/capture-inbox-actions.ts`, `EX/components/capture-confirm.tsx`                                                                      | Order in C; "off or unknown" skips the list                  |
| 3 import | `IR/lib/row-readiness.ts`, `IR/hooks/use-import-readiness.ts`                                                                                                             | Order in C                                                   |
| 4 UI     | `MR/components/built-in-merchants.tsx` (new), `MR/components/{merchant-rules-panel,rule-suggestions}.tsx`, `MR/lib/suggest-rules.ts`, `MR/hooks/use-merchant-rulebook.ts` | Checkbox and list; save the choice; drop covered suggestions |

The payload field, export and restore are in 252's slices. The code that files taps imports
slice 1 by deep path, as it does matching today (`tap-category.ts:2-4`).

Encryption-touching: one field in the rulebook payload, through the existing
`encryptPayload` / `decryptPayload`.

### Edge cases

- A rule with only Item / Brand and no category: history, then the list, still set the category.
- A tap the list filed becomes history, so correcting a list entry later does not change what that
  exact name gets.
- History older than 12 months is ignored by statement import, so the list can apply there while a
  tap with the same name follows the old history.
- A name with two listed merchants (a FairPrice outlet inside an Esso station) takes the better
  entry under B: Starts with first, then the longer text.
- Switched off in another tab: the next read applies it; an older rulebook save is refused by the
  existing revision check.
- A statement review already open keeps the values it has until its rulebook is reloaded.

## Out of scope

Sharing or exporting rules as a file (possible later spec); user-submitted entries; remote updates;
brand logos or renaming merchants; other countries; turning single entries off; manual quick add
and pasted rows; changing saved expenses; changes to rule matching.

## Acceptance

Matching and data:

- [ ] Every text matches its own merchant and gives the table's category; the data tests in I fail
      on each kind of bad entry
- [ ] Look-alikes get no answer; `Shell Out` is food, `Shell Jurong` transport
- [ ] Whole words only: `Ryder` and `Essong` match nothing; `NETS FairPrice` is groceries
- [ ] Equally good entries that disagree give no answer

Order:

- [ ] Taps: rule, then exact-name history, then list, then `cat`, then "Other", on both inbox paths
      and the capture link page
- [ ] A rule conflict never consults the list in statement import and never adds a prompt
- [ ] Statement: history beats the list; mixed history still asks; a list-only row is ready and
      ticked; a hand-set category is kept
- [ ] Rulebook or history unreadable: the list is not used and filing still completes
- [ ] The saved name is unchanged; no saved expense is edited

Switch:

- [ ] No rulebook record: on. Off saves a rulebook with no rules, on every device
- [ ] Off: taps, import and suggestions behave as without this spec
- [ ] Off survives export and restore, with and without rules; older exports restore as on
- [ ] Saving rules, dismissing or restoring keeps the choice

Suggestions and UI:

- [ ] A merchant the list already files the same way is not suggested; one the owner files
      differently is
- [ ] Desktop, 375px, keyboard and screen reader behave as in G; nothing shows with amounts hidden

Gates:

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Manual, synthetic data: a tap and a statement row filed by the list, then by a rule, then with
      the list off
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: the category of newly filed taps and newly imported rows, for every user, on by
  default. A wrong entry mis-files silently, and list-only statement rows are ticked without review.
  Saved expenses are never changed.
- **Reversibility**: a git revert. Because 252 already reads the field, rulebooks stay readable.
  Expenses already saved keep their category and can be edited.
- **Backout plan**: remove the bad entry; if wider, revert slices 4, 3, 2, 1. Each user can also
  turn the list off.

## Open questions

- [x] Q: In statement import, should a row categorised only by the list be ticked without review?
      Owner: Clarence. A: yes, it is ticked ready; that is the point of the list, and duplicate and
      scan checks still run first. (accepted with the spec approval on 2027-01-01)
- [x] Q: Keep the entries marked **?** Owner: Clarence. A: yes, keep them as listed.
      (accepted with the spec approval on 2027-01-01)
