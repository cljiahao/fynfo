---
id: '240'
slug: capture-amount-text
area: fix
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-26
approved: 2026-12-26 # YYYY-MM-DD, set on approval
shipped: 2026-12-26
impl_pr: 'direct to main, 749951c, 10752c5'
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.6'
  - '§3.1'
  - '§4.1'
  - '§4.2'
  - '§5.1c'
constitution_overrides: []
---

# Spec 240: Accept currency text in captured amounts

## Problem

The owner's first real shop tap through the background Shortcut was not saved. `POST /api/capture`
accepts an amount of plain digits only (`src/lib/capture-fields.ts:5`, `:29-33`;
`test/api/capture.test.ts:249` expects `$12` to be refused with 400).

The cause is **likely, not proven**. The raw text and HTTP status of the failed tap are unknown. A
bad key (401), a wrong content type (415) or a blank merchant (400) shows the same
`{"result":"error"}`. Public transport taps carry no amount or merchant and also fail with 400
(known from the owner).

Owner, 2026-12-26, relayed by another session: "Yes, fix Fynfo" to "Should Fynfo accept amounts
with a currency symbol?". That authorises this draft only.

Amends spec 233 section 3 (amount and currency rules), section 7 (Shortcut steps) and section 8
(the link template). Spec 233's file is not edited, because its approval covers its text.

## Constitution check

- Satisfies: `§2.1` (the currency stays inside the sealed payload), `§2.2` (same append-only route,
  Zod validation under the size cap, opaque bodies), `§2.6` (the parser lives in `src/lib`, which
  imports nothing from a feature), `§3.1` (no dependency), `§4.1`, `§4.2` (regression tests),
  `§5.1c` (the key is never logged or put in a notification).
- Overrides: none. No `HARD` rule changes.

## Solution shape

### Amount text

One tolerant parser in `src/lib/capture-fields.ts`, used by the route and the old link page.

- Cap the raw text at 64 characters, then trim. JavaScript `trim` and `\s` already cover the
  no-break (U+00A0) and narrow no-break (U+202F) spaces.
- Shape: one number, with at most one currency token before or after it, spaces optional.
- Number: digits, or comma thousands in groups of three with a first group that does not start with
  0 (`1,234.50`), then optionally `.` and 1 or 2 decimals. At most 12 whole digits. Result above 0.
- Token: 1 to 4 letters or currency symbols (Unicode `Sc`), optionally ending in `.`. It can never
  contain a digit, sign, separator or bracket, so `-$12`, `$-12` and `($12)` are not read as
  "foreign, code unknown".
- Everything else is refused with 400 as today. Plain `12.34` gives the same result as today.
- Parse with a split and anchored patterns that cannot backtrack badly.

`captureAmountSchema` stays strict for the SGD amount the owner types in a held entry
(`src/features/expenses/actions/capture-inbox-actions.ts:62`).

### Currency

It is **unverified** that Wallet's Transaction offers a Currency variable. The owner doubts it and
nobody has a source. The text inside Amount is therefore the main, and possibly the only, hint.
`cur` stays optional for older Shortcuts and the link page, and is read by the same token rules.

| Token (any letter case)                  | Meaning                             |
| ---------------------------------------- | ----------------------------------- |
| none, blank, `$`                         | says nothing                        |
| `S$`, `SGD`                              | SGD                                 |
| any other three letters                  | that code                           |
| `US$` `A$` `HK$` `NZ$` `NT$` `CA$`       | USD AUD HKD NZD TWD CAD             |
| `€` `£` `RM` `JP¥` `CN¥` `₩` `₹` `₱` `₫` | EUR GBP MYR JPY CNY KRW INR PHP VND |
| anything else, including a bare `¥`      | foreign, code unknown: `XXX`        |

- `XXX` is the ISO 4217 code for no currency, so `capturePayloadSchema` (`cur` of three capitals,
  `src/lib/capture-ingest.ts:35`) does not change.
- A `cur` value that is not recognised becomes `XXX` instead of a 400. A `cur` over 64 characters
  is still refused.
- If either source names a foreign currency, the tap is foreign: held as `needs-amount` as today
  (`capture-inbox-actions.ts:240-243`), never filed as SGD. Two different foreign codes give `XXX`.
  A named code wins over "says nothing".
- If neither source names a currency, the tap is SGD, as today.

**Assumption, not a fact:** iOS formats currency for the phone's region, so on a Singapore-region
phone a bare `$` is SGD and US dollars appear as `US$`. (The `en-SG` formatter in Node does this;
that does not show what Wallet sends.) If it is wrong, or Amount arrives as bare digits for a
foreign tap, that tap is **filed as SGD** at the foreign figure. It is corrected only if the owner
notices it or at the statement import.

### Held entry with an unknown code

`src/features/expenses/components/capture-inbox.tsx:49-52` would print `XXX 12.34`. Show
`12.34 foreign currency` instead. Amount hiding (`mask`) still applies. Other codes are unchanged.

### Route

`src/lib/capture-ingest.ts` combines `amt` and `cur` (`captureBodySchema`, `toCapturePayload`).
Response bodies, statuses, logging, limits, dedupe fields and the sealed payload schema do not
change. Raw amount text is never logged. No migration, no dependency.

### Old link page

- `captureFragmentSchema` (`src/features/expenses/lib/capture.ts:64-85`) uses the same parser and
  currency rules; `sgd` is true only for SGD.
- `CAPTURE_SHORTCUT_URL_TEMPLATE` (`capture.ts:155`): drop `&cur=<Currency>`, since the owner may
  have no variable to put there. Saved links that send `cur` keep working.

### Setup steps

`src/features/expenses/components/capture-shortcut-help.tsx` and
`docs/guides/apple-pay-shortcut.md`:

- Body: `amt` = Amount and `merchant` = Merchant, plus the optional `cat`. No `cur` field.
- Send Amount as it is, symbol included. Do not strip it to digits in the Shortcut: that removes
  the only sign that a tap is foreign.
- Wrap the request and the result check in "If Merchant has any value", so public transport taps
  are skipped. Fares come in with the statement import.
- The failure notification shows the Amount and Merchant values, so the next failure can be
  diagnosed. Never the key.

The guide describes the link method only (`:62-83`). Change its link line, variable table, "What
the page accepts" table (`:106-107`) and "plain number" troubleshooting text (`:141`) to match. The
link line also still has `&card=` (`:69`, `:79`), which the app's template no longer has; drop it
in the same edit. The background setup steps stay in the app's help.

### Examples

"Filed" assumes the tap is not a possible duplicate (spec 233 section 4).

| `amt`               | `cur`   | Cents  | Currency | Result        |
| ------------------- | ------- | ------ | -------- | ------------- |
| `12.34`             | none    | 1234   | SGD      | filed         |
| `$12.34`            | none    | 1234   | SGD      | filed         |
| `S$1,234.50`        | none    | 123450 | SGD      | filed         |
| `12.34 SGD`         | `SGD`   | 1234   | SGD      | filed         |
| `$12.34`            | `$`     | 1234   | SGD      | filed         |
| `US$12.34`          | none    | 1234   | USD      | held          |
| `$12.34`            | `USD`   | 1234   | USD      | held          |
| `US$12.34`          | `SGD`   | 1234   | USD      | held          |
| `MYR 8.5`           | none    | 850    | MYR      | held          |
| `€12.34`            | `GBP`   | 1234   | XXX      | held          |
| `¥1200`             | none    | 120000 | XXX      | held          |
| `$12.34`            | `Euros` | 1234   | XXX      | held          |
| `-$12.34`, `$0.00`  | any     |        |          | refused (400) |
| `12,34`, `1,23.4`   | any     |        |          | refused (400) |
| `12.345`, `$1 $2`   | any     |        |          | refused (400) |
| `$`, `US$12.34 USD` | any     |        |          | refused (400) |

### Files to change

- `src/lib/capture-fields.ts`
- `src/lib/capture-ingest.ts`
- `src/features/expenses/lib/capture.ts`
- `src/features/expenses/components/capture-inbox.tsx`
- `src/features/expenses/components/capture-shortcut-help.tsx`
- `docs/guides/apple-pay-shortcut.md`
- Tests below. The route file and the inbox actions need no edit.

### Tests

- `test/lib/capture-fields.test.ts`: the table above for the new parser, the length cap and both
  no-break spaces. `captureAmountSchema` cases stay. `US` as a currency is now `XXX` rather than
  refused (`:27`). The route and page parity cases (`:46-65`) compare against the new parser.
- `test/api/capture.test.ts`: **the `$12` refusal flips** to a 200 with 1200 SGD (`:249`), and so
  does the `S$` currency refusal (`:250`). Add foreign, unknown and conflicting cases, and check
  that raw amount text is not logged.
- `test/features/expenses/capture-fragment.test.ts`: symbol amounts and foreign tokens.
- `test/features/expenses/capture-shortcut-help.test.tsx`: new steps, no `cur` in the steps or the
  copied link (`:96`), and the step count (`:49`) if it changes.
- `test/features/expenses/capture-inbox-ui.test.tsx`: the `XXX` wording.

## Out of scope

A numeric JSON `amt`, comma decimals, refunds, foreign exchange conversion, retries, the iCloud
install link, and changes to spec 233's file.

## Acceptance

- [x] `pnpm check` green (2026-12-28, on `1de38f85` plus the spec 239 test change)
- [x] `pnpm test:ci` green; new tests cover the list above and fail on `main`
      (passed on `54a4c798`: 425 files, 5414 tests, this spec's tests included; "fail on `main`"
      was not rechecked)
- [x] `pnpm build` green (passed on `54a4c798`)
- [x] Manual (owner, after deploy): confirm the iPhone's region is Singapore, update the Shortcut,
      make one shop tap and see it saved on next unlock
      (owner confirmed a real Apple Pay tap saved on 2026-12-27: $2.50, Food & Drink; the region
      setting and the Shortcut update were not stated separately)
- [ ] Manual (owner, first overseas tap): read the Amount text and check the tap was held, not
      filed as SGD
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: captured amounts and whether a tap is filed or held. The main risk is a foreign
  tap filed as SGD (see the assumption above).
- The cause may be something else. If the shop tap still fails, the notification shows what was
  sent, but not the HTTP status.
- "If Merchant has any value" also silently skips a shop tap with no merchant; the statement import
  covers it. The notification shows amount and merchant on the lock screen.
- Foreign text in another number format (for example `12,34 €`) is still refused.
- **Reversibility**: one `git revert`. No migration; stored rows keep a valid schema, and an `XXX`
  row would read `XXX 12.34` again.
- **Backout plan**: revert and redeploy. Held entries can still be added or discarded.

## Open questions

- [x] Q: Approve spec 240? Recommended: yes. Owner: Clarence. A: "Approve 240" (2026-12-26)
