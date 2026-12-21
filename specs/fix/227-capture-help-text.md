---
id: 227
slug: capture-help-text
area: fix
status: shipped
author: Claude (Sonnet 5.5)
created: 2026-12-21
approved: 2026-12-21
shipped: 2026-12-22
impl_pr: https://github.com/cljiahao/fynfo/commit/734cd09
supersedes:
constitution_satisfies:
  - '§2.4'
  - '§2.7'
  - '§4.1'
  - '§4.2'
constitution_overrides:
---

# Spec 227: Fix stale Apple Pay Shortcut help copy

## Problem

Spec 223 removed the Wallet card map and made SGD Apple Pay taps save by themselves with an 8 second Undo. The Shortcut setup help on `/dashboard/expenses/capture` was not updated. Step 1 tells the user to open Settings and map each Apple Pay card to a bank and a label, but that Settings section no longer exists, so a user setting up the Shortcut hunts for a screen that is gone. Step 6 tells the user to check the category and tap Save, but an SGD tap saves on its own (after PIN unlock if the vault is locked) and shows "Saved" with Undo; there is no Save to tap. The copied link template also still asks for `&card=<Card or Pass>`, which nothing displays or stores any more, and it makes the owner wire an extra Shortcut variable for no benefit.

## Constitution check

- Satisfies: `§2.4` (copy and template only, no data fetching added), `§2.7` (no export changes), `§4.1` (all five gates), `§4.2` (the updated tests cover the changed strings and template).
- Overrides: none. No `HARD` rule is touched: no encryption, server action, route, or migration change.

## Solution shape

All edits are copy or one string constant. No behaviour, schema, or parser change.

### Stale strings found (file:line, old -> new)

1. `src/features/expenses/components/capture-shortcut-help.tsx:31-34`, step 1.
   - Old: "In Settings, add each Apple Pay card (its Wallet name) and map it to a bank and a label."
   - New: remove the step. Renumber the list so it starts at "Shortcuts app, Automation, New Automation, Transaction (Wallet)." The card map is gone, so there is no Settings prerequisite.
2. `capture-shortcut-help.tsx:36-37`, old step 2 (now step 1).
   - Old: "Select the cards to include and choose Run Immediately."
   - New: unchanged. Selecting cards in the Wallet automation is a Shortcuts app choice, not a Fynfo setting.
3. `capture-shortcut-help.tsx:57-60`, step 6 (now step 5).
   - Old: "After a tap, Safari opens Fynfo. Unlock with your PIN if asked, check the category and tap Save."
   - New: "After a tap, Safari opens Fynfo. Unlock with your PIN if asked. Singapore dollar taps save on their own and show Saved with an Undo for a few seconds. Tap Undo if the category is wrong, then fix it in Expenses. A foreign currency tap asks you to confirm the amount in SGD and tap Save."
   - Basis: `capture-confirm.tsx:93` (`autoSave = draft.sgd`), `:269-272` (locked shows "Unlock with your PIN to save this expense."), `:279-290` (Saved and Undo), `:343-346` (foreign currency shows a manual form), `constants.ts:119` (`CAPTURE_UNDO_WINDOW_MS = 8000`). The implementer must confirm the foreign-currency wording against the rendered form before finalising it.
4. `src/features/expenses/lib/capture.ts:188`, `CAPTURE_SHORTCUT_URL_TEMPLATE`.
   - Old: `...#amt=<Amount>&cur=<Currency>&merchant=<Merchant>&card=<Card or Pass>`
   - New: `...#amt=<Amount>&cur=<Currency>&merchant=<Merchant>`
   - `capture-shortcut-help.tsx` step 4 text ("Replace each `<...>` part with the matching Transaction variable") stays correct with three placeholders. The step 3 text about appending `&cat=` is unchanged.

### Strings checked and left alone

- `capture-shortcut-help.tsx:26-27` ("The steps below are the manual alternative") and the Known limits step: still accurate.
- `CAPTURE_SHORTCUT_PROMPT` (`capture.ts:183`): "this card purchase" describes the transaction, not the card map. Unchanged.
- `capture-copy-link.tsx`: no card map or Save wording. Unchanged.
- `capture-confirm.tsx` and `capture-queue-panel.tsx`: no references to the card map or recurring expenses. "Save as new anyway", "Unlock with your PIN to save this expense." and "Pending captures" match current behaviour. Unchanged.
- No mention of recurring expenses exists in any capture copy.

### Finding: the `card` parameter

`card` is still read, so it cannot be removed from the code, only from the template:

- Parsed from the fragment: `capture.ts:96` (default `''`) and the key splitter `capture.ts:122`.
- Passed through `capture-confirm.tsx:105,185,214`, the queue (`capture-queue.ts:17`, `use-capture-queue.ts:61`), `capture-actions.ts:29`, and into `deriveCaptureId` (`capture-id.ts:17`).
- It is not displayed, not written to new rows (marker `card` defaults to `''`, `capture.ts:9`), and does not drive dedup matching. Its only live effect is as one input to the capture id.

Decision: drop `card=` from the template only. Existing Shortcuts that still send `&card=` keep working and keep the same capture ids, so re-opening an old link stays idempotent (the reason `capture-id.ts:5-8` keeps it). A new Shortcut with no `card` derives its id with an empty card, and the same link always yields the same id, so re-open idempotency holds. The only change is that two different cards with the same merchant, amount and minute would now collapse to one id; this needs two taps in the same minute and is accepted.

## Out of scope

- `CAPTURE_SHORTCUT_INSTALL_URL` stays `''` until the owner supplies an iCloud link.
- Removing `card` from the parser, schemas, queue, server action, id derivation, or the marker. All stay tolerant.
- Any behaviour change to autosave, Undo, or the confirm form.
- Wiring a real Shortcut or changing Settings.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] `test/features/expenses/capture-shortcut-help.test.tsx:40`: expected link no longer contains `card=`; the three tests using it pass.
- [ ] New test in `capture-shortcut-help.test.tsx`: the help text does not contain "map it to a bank", "Settings", or "tap Save" for SGD, and does mention Undo.
- [ ] New or confirmed test in `test/features/expenses/capture-fragment.test.ts`: a fragment with no `card` parses (card `''`), and one with `&card=` still parses and yields the same capture id as before.
- [ ] Manual: open `/dashboard/expenses/capture`, expand "Set up the Apple Pay Shortcut", confirm five numbered steps, no Settings step, and the copied link has three placeholders.

## Risk & reversibility

- **Blast radius**: help copy and the copied link template on one page. No stored data, no server code.
- **Reversibility**: single git revert.
- **Backout plan**: revert the implementation commit. Shortcuts already built with `&card=` are unaffected either way.

## Open questions

- [x] Q: Is the owner happy to accept the same-minute, same-merchant, same-amount, two-card id collision from dropping `card=` in new Shortcuts? If not, keep `card=` in the template and only fix steps 1 and 6. — Owner: Clarence — A: Drop card= from the template; collision accepted (Clarence, 2026-12-22).
- [x] Q: Foreign currency wording in step 5: confirm against the live form before finalising. — Owner: implementer — A: Confirmed against capture-confirm.tsx:343-346; the form shows "Foreign-currency purchase (...). Enter the SGD amount charged", so step 5 says to enter the SGD amount and tap Save.
