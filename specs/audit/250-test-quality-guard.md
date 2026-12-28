---
title: Duplicate-test lint and slow-test warnings
status: shipped
shipped: 2026-12-28
impl_pr: https://github.com/cljiahao/fynfo/pull/118
---

## Request

Owner-authorized remediation under constitution §7.4, relayed to the builder
through the orchestrator's brief: fail lint on duplicate test cases, warn on
slow tests and slowdowns, and shorten the CI test step, locally and in CI,
without deleting or merging any test. No dependency, application source or
protected file changes. The one later removal is recorded under Known duplicate.
The owner confirmed this authorization on 2026-12-28.

## Affected paths

`eslint-rules/`, `eslint.config.mjs`, `vitest.config.ts`, `test/reporters/`,
`test/tooling/`, `docs/guides/testing.md`, `README.md`, and
`test/features/assets/dividend-coverage-section.test.tsx`.

## Known duplicate

The lint rule found one existing duplicate in
`dividend-coverage-section.test.tsx`: "renders nothing when dividends cannot be
valued" repeated "renders nothing when the average is unknown". On 2026-12-28
the owner decided to remove the repeat. It and its lint suppression are gone;
the other test is unchanged.

## Acceptance

`pnpm check` passes, a planted duplicate fails lint, the reporter tests pass,
and the PR's CI run is green with no fewer tests than before. The later removal
of the known duplicate lowers the count by one.
