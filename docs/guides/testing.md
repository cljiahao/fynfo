# Automatic test checks

## Duplicate tests

`pnpm lint` fails when a test repeats another test in the same file (same
arguments, body and surrounding setup; titles are ignored) or when an `.each`
table repeats a row. The rule is `eslint-rules/no-duplicate-tests.mjs`.

Usually one copy was meant to check something else, or can go. If the duplicate
is deliberate, say why on the line above the second copy, citing the spec or
audit record (constitution §4.3):

```ts
// eslint-disable-next-line local/no-duplicate-tests -- <spec> §<section>: <reason>
it('...', () => {});
```

## Slow tests

`test/reporters/slow-test-reporter.ts` prints one timing line after every run,
lists tests and files over their limit, and in CI lists a run over the total
budget. On GitHub Actions these also show as warning annotations. They never
fail the run.

A file's time includes its environment and imports, so expensive set-up shows
even when each test is quick. The total is the test run's wall time, without the
coverage report.

The limits are `timingLimits` in `vitest.config.ts`. Each sits above a normal CI
run. Raise one only when the slower time is expected, using the timing line of a
recent run; lower it when the suite gets faster.

A test that its timeout fails is never reported as slow, so keep the per-test
limit below the longest common timeout (30s). On a slow runner, a slow but
passing test can therefore warn.
