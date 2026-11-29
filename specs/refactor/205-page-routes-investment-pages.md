---
id: 205
slug: page-routes-investment-pages
area: refactor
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

# Spec 205: PAGE_ROUTES for investments and API callers pages

Approved by Clarence in conversation 2026-11-30.

## Problem

Spec 204 linked `/dashboard/investments` and `/dashboard/settings/api-callers` with hard-coded strings, bypassing `PAGE_ROUTES`.

## Constitution check

- Satisfies: `§7.1`
- Overrides: none.

## Solution shape

- Add `INVESTMENTS` and `API_CALLERS` to `PAGE_ROUTES` in `src/lib/constants/routes.ts`.
- Use `PAGE_ROUTES.INVESTMENTS` in `src/components/layout/dashboard-navbar.tsx` and `PAGE_ROUTES.API_CALLERS` in `src/components/layout/user-menu-dropdown.tsx`.
- No behavior change.

## Out of scope

Route handlers, page files under `src/app`, query keys.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] No hard-coded hrefs for the two pages remain in `src` outside `src/app`

## Risk & reversibility

- **Blast radius**: two links.
- **Reversibility**: single git revert.
- **Backout plan**: revert the PR.
