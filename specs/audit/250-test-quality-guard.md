---
title: Duplicate-test lint and slow-test warnings
status: draft
---

## Request

Owner-authorized remediation under constitution §7.4, relayed to the builder
through the orchestrator's brief: fail lint on duplicate test cases, warn on
slow tests and slowdowns, and shorten the CI test step, locally and in CI,
without deleting or merging any test. No dependency, application source or
protected file changes.

## Affected paths

`eslint-rules/`, `eslint.config.mjs`, `vitest.config.ts`, `test/reporters/`,
`test/tooling/`, `docs/guides/testing.md`, `README.md`, and one suppression in
`test/features/assets/dividend-coverage-section.test.tsx`.

## Known duplicate

The lint rule finds one existing duplicate in
`dividend-coverage-section.test.tsx`: "renders nothing when dividends cannot be
valued" repeats "renders nothing when the average is unknown". Neither test
changes; the owner decides what happens to it.

## Acceptance

`pnpm check` passes, a planted duplicate fails lint, the reporter tests pass,
and the PR's CI run is green with no fewer tests than before.
