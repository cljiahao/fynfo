---
id: 247
slug: notification-bell-and-navbar
area: feature
status: shipped
author: Claude (builder), design agreed with Clarence
created: 2026-12-27
approved: 2026-12-27
shipped: 2026-12-27
impl_pr: 'direct to main, 54a4c798'
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.3'
  - '§2.5'
  - '§2.6'
  - '§4.2'
  - '§5.4'
constitution_overrides: []
---

# Spec 247: notification bell and a simpler navbar

## Problem

Saved Apple Pay taps sit in a card at the top of every page. It does not look dismissible, it
pushes each page down, and its history is gone after the next unlock. On a phone, every top page is
two taps away behind the menu button.

Owner request: "can we make the 1 tap saved as a notification instead? like a notification bell on
the navbar", and "the 1 tap saved doesnt seem to be dismissed".

## Owner approval

On 2026-12-27 Clarence was asked "Shall I build the bell and the navbar with the phone bottom bar?"
and answered "Approve 247". That covers building both slices below, not pushing them.

## Constitution check

- Satisfies: `§2.1` and `§5.4` (the saved list is the existing encrypted expenses, decrypted by the
  existing read and filtered in the browser), `§2.3` (no new action; the existing inbox and expense
  actions keep their gates), `§2.5` (client components: popover state, storage and query hooks),
  `§2.6`, `§4.2`.
- Overrides: none.

## Solution shape

### Slice 1: notification bell

- A bell beside search at every width replaces the card. 44px target; its accessible name carries
  the count ("Notifications, 2 new").
- The panel lists "Needs you" first (held taps with their reason; Add only for readable ones, an SGD
  field only for foreign ones, Discard asks first), then "Saved": expenses with a `capture` marker
  from the last 7 days, newest first, with merchant, masked amount, date and category. Pressing one
  closes the panel and opens its row in Transactions. The panel deletes no expense.
- Badge: held taps until dealt with, plus saved taps not seen yet. Opening the panel marks saved
  ones seen.
- Unseen survives a reload as a list of opaque expense ids in `localStorage`, one key per account,
  capped by count. No amount, merchant or date is stored. Without storage it lasts the page load.
- The expense read uses the existing query, only while the panel is open and after the page has
  hydrated (or the inbox's own fallback has passed). No new storage, action or server response.
- The inbox still drains exactly once per page load, whether or not the bell is opened: one hook
  instance in a provider in the dashboard layout.
- The "capture was reset" warning stays on the page with its link to Apple Pay setup, can be closed
  for the page load, and returns if a new reset is reported.
- One polite announcement for newly saved or held taps.

### Slice 2: navbar and phone bottom bar

- Below `md` (768px) a fixed bottom bar with Home, Spending, Wealth, Income (and Household for
  members), each an icon and a label, replaces the menu button and its sheet. From `md` the same
  links are inline. One "Main" navigation is displayed at any width.
- The navbar order is brand, links, search, amounts toggle, bell, account menu.
- Spending is current on `/dashboard/spending/*` and `/dashboard/expenses/*`.
- The bar pads for the iOS safe area (`viewport-fit=cover` on dashboard routes). While it shows,
  page content, the footer, toasts and focus scrolling keep clear of it through
  `--bottom-bar-space`; dialogs cover it. On a touch screen it is hidden while a text field has
  focus, so it cannot sit over the field when a browser shrinks the page for the keyboard. It
  returns 0.3s after the field blurs, so it cannot take the tap that blurred it.
- Household: the dashboard layout reads membership alongside the auth check and passes a yes or no
  only while unlocked, so the server render already has the right number of links and none shifts
  when the browser's read lands. The browser's answer replaces it. Without it, a member's links
  would move under the finger.
- The hidden-amounts notice sits in normal flow under the navbar; the toggle keeps its name and
  pressed state (129) and is a 44px target.
- The account menu has an Admin link only when the server's `isAdminEmail` check passes. The
  client receives that yes or no, never the allowlist.

### Kept

Household link for members only (054), record search (106), amount hiding (129), dark mode (003).

## Out of scope

New dependency, migration, server response change, push notifications, deleting expenses from the
bell, read state synced between devices.

## Acceptance

- [x] Card gone; bell, panel, badge and warning behave as above, at 375px and by keyboard
- [x] Nothing shows while the vault is locked
- [x] Tests cover each behaviour, including one drain per load, hidden amounts, storage failure,
      the reset warning and the row link
- [ ] Slice 2 navigation behaves as above
- [x] `pnpm check`, `pnpm test:ci`, `pnpm build` green
- [x] Browser pass after slice 2

Evidence, on `54a4c798` (live 2026-12-27, production deploy succeeded): format, lint,
typecheck, test (425 files, 5414 tests) and build gates passed; browser pass at 375, 768 and
1440px on synthetic data.

The first item was verified on 2026-12-28 (specs/audit/249-ui-check.md), the warning by altering
the stored public key. A vault reset raises no warning: it removes the capture keys outright. The
unticked item is not fully verified: a real iPhone (safe area, keyboard, the delayed return of the
bar) and a landscape notch remain.

## Risk & reversibility

- **Blast radius**: how taps are reviewed, and dashboard navigation. The drain and stored data are
  unchanged.
- **Reversibility**: a git revert. A leftover `localStorage` key holds only ids.
- **Backout plan**: revert the slice's commits.

## Open questions

None. The bottom bar against keeping the menu button was settled by the approval.
