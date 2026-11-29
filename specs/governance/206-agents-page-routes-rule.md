---
id: 206
slug: agents-page-routes-rule
area: governance
status: shipped
author: Claude
created: 2026-11-30
approved: 2026-11-30
shipped: 2026-11-30
impl_pr: https://github.com/cljiahao/fynfo/pull/90
constitution_satisfies:
  - '§7.1'
constitution_overrides: []
---

# Spec 206: AGENTS.md rule for route constants

Approved by Clarence in conversation 2026-11-30. Amends `AGENTS.md` per its §8 and `CONSTITUTION.md` §7.1.

## Problem

Agents hard-coded page paths (spec 204) because no rule pointed them at `src/lib/constants/routes.ts`.

## Constitution check

- Satisfies: `§7.1`
- Overrides: none.

## Solution shape

Add one bullet to `AGENTS.md` §2 "Project facts", directly after the `src/proxy.ts` bullet:

- Page and API paths live in `src/lib/constants/routes.ts` (`PAGE_ROUTES`, `API_ROUTES`); link with the constants, never hard-coded hrefs.

## Out of scope

Any other AGENTS.md change; hooks; `.claude/harness.json` rehash (owner-applied).

## Acceptance

- [ ] Diff of `AGENTS.md` is exactly one added line

## Risk & reversibility

- **Blast radius**: documentation only.
- **Reversibility**: single git revert.
- **Backout plan**: revert the PR.
