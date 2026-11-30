---
id: '207'
slug: publish-investable
area: security
status: draft # draft | approved | shipped | superseded
author: Claude Code
created: 2026-11-30
approved: # owner approval pending; implementation was requested by the owner through the orchestrator brief
shipped:
impl_pr:
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§5.1'
constitution_overrides: []
---

# Spec 207: Publish the investable amount and add a decision journal event

## Problem

The sealed investment summary carries only the gross `surplus` and is not published at all until
the user types a weekly budget. Atlas needs the planner's investable amount, which excludes the RSP
DCA, split per market, and needs a journal event type to log its buy/sell/hold decisions.

## Constitution check

- Satisfies: `§2.1`, `§2.2` (summary stays sealed to each caller's key), `§5.1`.
- Overrides: none. No HARD rule is touched; crypto primitives are unchanged.

## Solution shape

- Sealed plaintext drops `weekly_budget`; adds optional `investable`
  `{sg,us}.{quarterly,quarter_remaining,deployable_cash}` in SGD, each 0..MAX_MONEY. Omitted when
  the planner inputs are not loaded; never published as zeros.
- Published whenever `surplus` is available. The dedup key includes the investable figures and the
  holdings, not only the day.
- One code path: `computePlannerFigures` (pure) and `useInvestmentBudgets` (hook) are used by the
  planner, the breakdown card and the publisher (`useInvestableBudgets`).
- Weekly budget form, setter action, hook and stored-budget encode/decode are removed; stored
  `invest_settings` rows are left untouched and no longer read or written.
- Journal: event type `decision`, scope `journal:append:decision`, added to the `atlas` preset.
  Migration `20261129000206_invest_decision_event.sql` widens the scope and event-type CHECKs and
  `invest_api_create_caller`.
- `docs/api/v1.md` and the JSON schemas document the new shape.

## Out of scope

- Changing holdings semantics (#91), crypto, or the planner math.
- Dropping the `invest_settings` table or its data.

## Acceptance

- [ ] `pnpm check`, `pnpm test:ci`, `pnpm build` green.
- [ ] Tests cover the schema, `buildSummaryPlaintext` with and without `investable`, the removed
      gate, the dedup key, and that `investable` equals `computeInvestmentBreakdown` output.
- [ ] Manual: `/dashboard/investments` shows no weekly budget form.

## Risk & reversibility

- **Blast radius**: summary consumers (Atlas, Ballast) must stop reading `weekly_budget`.
- **Reversibility**: code is a git revert; the migration only widens CHECKs and is safe to leave.
- **Backout plan**: revert the PR; the extra allowed values are harmless.

## Open questions

- [ ] Q: Owner approval of this spec. Owner: Clarence.
