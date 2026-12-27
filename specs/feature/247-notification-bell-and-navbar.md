---
id: 247
slug: notification-bell-and-navbar
area: feature
status: approved
author: Claude (builder), design agreed with Clarence
created: 2026-12-27
approved: 2026-12-27
shipped:
impl_pr:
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

- Phone: a bottom bar (Home, Spending, Wealth, Income, and Household for members) replaces the menu
  button, with safe area, footer, toasts and the on-screen keyboard handled. Spending is active on
  `/dashboard/expenses/*`.
- Order everywhere: brand, links, search, amounts toggle, bell, account menu last.
- Inline links from `md` if they fit.
- The hidden-amounts notice stops being sticky; the toggle still shows the state.
- An Admin link in the account menu, only for admins, decided on the server.

### Kept

Household link for members only (054), record search (106), amount hiding (129), dark mode (003).

## Out of scope

New dependency, migration, server response change, push notifications, deleting expenses from the
bell, read state synced between devices.

## Acceptance

- [ ] Card gone; bell, panel, badge and warning behave as above, at 375px and by keyboard
- [ ] Nothing shows while the vault is locked
- [ ] Tests cover each behaviour, including one drain per load, hidden amounts, storage failure,
      the reset warning and the row link
- [ ] Slice 2 navigation behaves as above
- [ ] `pnpm check`, `pnpm test:ci`, `pnpm build` green
- [ ] Browser pass after slice 2

## Risk & reversibility

- **Blast radius**: how taps are reviewed, and dashboard navigation. The drain and stored data are
  unchanged.
- **Reversibility**: a git revert. A leftover `localStorage` key holds only ids.
- **Backout plan**: revert the slice's commits.

## Open questions

None. The bottom bar against keeping the menu button was settled by the approval.
