---
id: 258
slug: touch-input-text-size
area: feature
status: draft
author: Claude (builder), requested by Clarence on 2027-01-02
created: 2027-01-02
approved:
shipped:
impl_pr:
supersedes:
constitution_satisfies:
  - '§2.4'
  - '§3.2'
  - '§3.4'
  - '§4.1'
  - '§4.2'
  - '§4.4'
constitution_overrides: []
---

# Spec 258: 16px text in form fields on touch screens

## Problem

Safari on iOS and iPadOS can zoom the page when a focused field has text under 16px. Many fields do.

- The shared `Input` and `Textarea` use `text-base md:text-sm` (`src/components/ui/input.tsx:11`,
  `textarea.tsx:10`): 14px from 768px wide, on touch too.
- A caller's `text-xs` or `text-sm` replaces `text-base`, so those fields are 12px or 14px on phones.
- The raw page-number input (`components/widgets/pagination-controls.tsx:91`, 12px) and the native
  category select (`features/expenses/components/capture-confirm.tsx:383`, 14px) use neither
  shared component.
- Spec 257 section B patched three places only (`features/assets/components/planner-lines.tsx:37`,
  `planner-expenses-choice.tsx:103`, `planner-safety-funds.tsx:80`).

## Constitution check

- Satisfies: `§2.4` (no page changes), `§3.2` (a stylesheet rule and classes, no inline styles),
  `§3.4`, `§4.1`, `§4.2`, `§4.4`.
- Overrides: none. No data, crypto, migration or dependency change.

## Solution shape

### One rule in `src/app/globals.css`

Outside any `@layer`: under `@media (pointer: coarse)`, `input`, `textarea` and `select` get
`font-size: 1rem`.

- Unlayered CSS beats every Tailwind utility whatever the class order, width or `tailwind-merge`
  result. Raw controls and future call sites are covered without opting in.
- Only the font size is set. Tailwind's line heights are ratios, so they scale with it.
- The deliberate escape is an important utility (`text-2xl!`), which still wins.
- Mouse layouts do not match the query and do not change.
- Remove `md:pointer-coarse:text-base` from the three spec 257 places.
- **Vault PIN** (`features/auth/components/vault-unlock-flow.tsx:360,391`): `text-2xl md:text-2xl`
  becomes `text-2xl!`, or the rule would shrink the 24px digits to 16px.

Rejected: adding `pointer-coarse:text-base md:pointer-coarse:text-base` to the two shared components.
It misses the page-number input and the native select, and also shrinks the vault PIN to 16px.

Compiled with the repo's Tailwind 4.3.3 and `tailwind-merge` 3.5.0, measured in headless Chrome
(about 500px and 1008px wide), font size in px:

| Case                      | Today, touch (500 / 1008) | With rule, touch | With a mouse |
| ------------------------- | ------------------------- | ---------------- | ------------ |
| `Input`, no size          | 16 / 14                   | 16 / 16          | unchanged    |
| `Input` + `text-xs`       | 12 / 14                   | 16 / 16          | unchanged    |
| `Input` + `text-sm`       | 14 / 14                   | 16 / 16          | unchanged    |
| `Textarea` + `text-xs`    | 12 / 14                   | 16 / 16          | unchanged    |
| Native select, `text-sm`  | 14 / 14                   | 16 / 16          | unchanged    |
| Raw page input, `text-xs` | 12 / 12                   | 16 / 16          | unchanged    |
| PIN with `text-2xl!`      | 24 / 24                   | 24 / 24          | unchanged    |

### What is affected

- **Covered:** 109 JSX text-entry sites: 106 `Input` (including date, month, search and number; one
  is inside `NumericInput`, used 4 times), 1 `Textarea`, 1 raw input, 1 native select. At 768px and
  up on touch, all but 5 are under 16px today (the 2 PIN fields and the 3 patched places).
- **Also under 16px on phones:** 26 of those sites, the ones in the table below plus the ones under
  "no change needed".
- **Not affected:** checkboxes, radios and file inputs (no text entry). Radix `SelectTrigger`s are
  buttons, so they are not a zoom trigger and keep their size. The app has no `contenteditable`
  field or `cmdk` command input; its comboboxes are ordinary `Input`s.

### Small fields that need room

Paths are under `src/features/assets/components/`. Classes apply to coarse pointers only.

| Field                                              | Problem at 16px                         | Change                                    |
| -------------------------------------------------- | --------------------------------------- | ----------------------------------------- |
| `deployable-cash-breakdown.tsx:124` (`h-6 w-16`)   | 14px of inner height                    | `pointer-coarse:h-10`                     |
| `planner-results-content.tsx:143,172` (`h-6 w-14`) | same, and 30px of width may clip `12.5` | `pointer-coarse:h-10 pointer-coarse:w-16` |

No change needed (estimated from box sizes, not seen on the real screens):

- The other small-text fields: market and monthly allocation, page number, planner inputs (`h-8`),
  relief amount, quick add, split dialog, capture category and expense
  search hold 16px in their current boxes.
- Wider text shows less before scrolling or wrapping: expense table rows, invite code fields
  (`household-setup.tsx:93`, `invite-member-dialog.tsx:87`), the admin OCR textarea and the merchant
  rules search placeholder.

### iPad with a trackpad or mouse

The rule follows the primary pointer. Where that reports fine on a touch device, fields stay as
today: 14px or less at 768px and up. What iPadOS reports with a trackpad attached is not verified
(Q1).

### Zoom stays enabled

`maximum-scale` or `user-scalable=no` is not an option: blocking pinch zoom harms accessibility. The
viewport (`src/app/dashboard/layout.tsx:22`, `viewportFit` only) is not touched.

### Guard

One small test reads `globals.css` and asserts the rule is present and outside `@layer`. jsdom cannot
compute media queries, and a scan of call sites is unnecessary because classes cannot beat the rule.

### Files (one slice)

- `src/app/globals.css`
- `src/features/auth/components/vault-unlock-flow.tsx`
- `src/features/assets/components/`: `planner-lines.tsx`, `planner-expenses-choice.tsx`,
  `planner-safety-funds.tsx`, `deployable-cash-breakdown.tsx`, `planner-results-content.tsx`
- `test/components/touch-input-text-size.test.ts` (new)

## Out of scope

- Text size with a mouse, including that `md:text-sm` currently overrides callers' `text-xs` from
  768px.
- Radix select, button and label sizes; touch target sizes beyond the two fields above.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [ ] Coarse pointer at 375px and about 1024px: computed `font-size` is at least 16px on the salary
      form, an expense table row, quick add, the page-number input, the capture category select and a
      household dialog; the vault PIN is 24px.
- [ ] Mouse at the same widths: computed sizes equal those before the change.
- [ ] Coarse pointer: no clipped value or horizontal scroll in the expense table (375px, 768px and
      1024px), market allocation, deployable cash and the what-if dialog.
- [ ] **Owner (Clarence):** on a real iPhone and iPad, focusing fields does not zoom the page; on the
      iPad, check with a trackpad or mouse too if one is used.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: appearance of fields on touch screens only. Dense rows can show fewer characters.
- **Reversibility**: one git revert; no data or schema change.
- **Backout plan**: revert the commit, which restores the spec 257 local classes.

## Open questions

- [ ] Q1: Should an iPad that reports a fine pointer (trackpad or mouse) also get 16px?
      **Recommended: no, keep `pointer: coarse`.** `any-pointer: coarse` would also change mouse
      layouts on touch laptops. Revisit if the owner's iPad check shows zooming. — Owner: Clarence —
      A:
- [ ] Q2: Accept 16px in dense fields too (expense rows, allocation tables, planner inputs), even
      where less text fits? **Recommended: yes, no exceptions except the larger PIN;** any smaller
      field can zoom. — Owner: Clarence — A:
