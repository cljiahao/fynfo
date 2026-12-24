---
id: 231
slug: hydration-signal-fallback
area: fix
status: shipped
author: Claude (Sonnet 5.6)
created: 2026-12-23
approved: 2026-12-23
shipped: 2026-12-23
impl_pr: 'direct to main, 941e316'
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.3'
  - '§2.4'
  - '§2.7'
  - '§4.1'
  - '§5.1'
constitution_overrides:
---

# Spec 231: Summary publisher waits out its 4s fallback after unlock

## Problem

Spec 229 is live (prod at `f93aa5f`). In prod capture #6 (2026-12-23, t=0 at the PIN POST) the summary publisher's first action starts 4.16s (reload path) and 4.37s (idle re-lock) after the PIN screen goes, which matches `HYDRATION_FALLBACK_MS`. The last action ends at 8.99s and 7.17s, later than before 229 (5.23s and 4.41s). The idle re-lock path also still refetches hydrated keys.

## Findings

Method: a production `next build` of `f93aa5f` run locally with `next start`, a fake Supabase (empty tables, optional 900ms read delay) and headless Chrome driven over CDP. Nothing touched prod. The harness is not committed.

### F1. The re-lock refetch is produced by the faked clock (confidence: high, reproduced)

- The idle watcher compares `Date.now()` (`src/features/auth/hooks/use-idle-lock.ts:54`), so the capture moved `Date.now` 40 minutes ahead to force a lock.
- The hydrated entries carry `dataUpdatedAt` from the server clock (`src/features/overview/components/overview-prefetch.tsx:21-43`), and queries are fresh for 5 minutes (`src/components/layout/providers.tsx:16`). With the browser clock still 40 minutes ahead, every hydrated entry is stale on arrival and refetches on mount.
- Harness, idle re-lock with `Date.now` left faked: plan input, snapshots, salary, planner settings and expenses are read a second time, in the prod order (household, dividends, rate, plan input, overview reads, trades). With `Date.now` restored before the PIN: no second read.
- So run 2's refetch is a capture artefact, not a product defect. A real idle lock does not move the clock.

### F2. The fallback: root cause not established

The release mechanism works in the local production build. On direct load, reload plus PIN, and idle re-lock, the publisher's first read follows Home's render at once (behind only the action already queued), with and without the read delay. No 4s wait appeared.

Rejected by code and reproduction:

- Provider placement: inside `VaultGate`, wrapping both the publisher and the page (`src/app/dashboard/layout.tsx:35-46`), so a lock unmounts both and resets the flag and the latch.
- `HydrationReady` placement: a child of the boundary that renders Home (`src/features/overview/components/overview-prefetch.tsx:46-49`). It renders even when a prefetch fails.
- Context identity and effect timing: the setter is stable (`src/lib/page-hydration.tsx:27-33`, `46f5b51`) and the release works in the production bundle.
- Latch: `src/features/investment-api/components/timeline-summary-publisher.tsx:47-59` releases on the first ungated render.
- Page arriving after the gate opens: reproduced with the read delay; release still followed Home.
- React Compiler: not enabled (`next.config.ts`).

Remaining hypotheses, none confirmed:

| Id  | Hypothesis                                                                                                                                                                                                | For                                                                           | Against                                                                                      | Confidence    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------- |
| H1  | `painted` stays false: `useAfterFirstPaint` (`timeline-summary-publisher.tsx:10-23`) needs `requestAnimationFrame`, which a hidden or fully covered window suspends, while the fallback timer still fires | Explains both paths and the 4.0s + 0.16-0.37s timing without any signal fault | In capture #5 the publisher, then gated on paint alone, started 0.3s after the gate          | Low to medium |
| H2  | Something that differs on prod (real rows, Vercel streaming) keeps the signal from releasing                                                                                                              | The harness had empty tables and no network                                   | No code path found that depends on data                                                      | Low           |
| H3  | No fallback at all: released on time, then waited in the serial action queue behind a slow action                                                                                                         | Run 1's capture gives no end time for the rate read                           | Run 2's queue was idle after 2.83s, and the queue moves on at response headers, not body end | Low           |

Code reading cannot separate these. The probe below does, without a code change.

### F3. The 4s fallback is the wrong shape

- It is wall-clock from gate open (`timeline-summary-publisher.tsx:52-56`), but the thing it waits for is the page payload, which on prod lands about 1.2s after the gate (run 1: PIN screen gone 2.91s, Home 4.1s). A cold start can exceed 4s, and the publisher would then refetch all five keys.
- `HydrationReady` renders whenever the page segment renders, including after failed reads, so the fallback only matters when the segment never arrives. A longer value costs nothing in a healthy unlock.
- Release by signal and release by timer look the same from outside, which is why capture #6 cannot say which happened.

### F4. The 4.0s target cannot be met by fixing the signal

Run 1 shows Home at 4.1s, already past the target, and the publish chain takes 1.7-1.9s after it starts. A correct release would end near 6s on the reload path and 4.5s on the re-lock path.

## Probe results (2026-12-23, prod `f93aa5f`, Chrome visible)

Times are seconds from the probe's t=0.

**Run 1, lock then reload.** PIN POST 0, `getHousehold` 2.86, Home visible 4.31, `getDividends` 4.31, `fetchExchangeRate` 4.54, `getTrades` 4.68 (publisher released 0.37s after Home, no fallback), then `getProfile`, `getTaxReliefs`, `publishInvestmentViews` x4, `fetchStockPrices`, `publishInvestmentSummary` 6.46, last body end 6.68. No frame gaps; visibility stayed visible (the window blurred at 0.51 but was not hidden). No hydrated-key refetch.

**Run 2, idle re-lock** (`Date.now` faked only to trigger the lock, restored before the PIN). `getHousehold` 1.14, Home visible 2.13, `getTrades` 2.46 (0.33s after Home), `publishInvestmentSummary` 4.02, last body end 4.35. No refetch.

**Conclusion.** H1 is supported: the fallback in capture #6 came from a hidden or covered window. F1 is confirmed: the run 2 refetch there was the faked clock. H2 and H3 were not observed. Option B is kept as hardening for hidden or backgrounded windows (for example switching apps on iPhone right after unlock) and to make future captures conclusive through the performance mark.

## Prod recapture (2026-12-23 and 2026-12-24, prod `834c8de`)

Owner's Chrome, 1920px wide desktop window, page visible throughout, fetch and `PerformanceObserver` probe. Seconds from t=0 at the PIN POST. Timings only.

Runs: 1 = lock then reload (2026-12-23). 2 = idle re-lock without reload, idle time simulated by advancing `Date.now`, restored before the PIN (2026-12-24). 3 = fresh open of a locked vault (2026-12-24).

| Event                                     | Run 1     | Run 2     | Run 3 |
| ----------------------------------------- | --------- | --------- | ----- |
| PIN screen gone                           | 1.57      | 1.32      | 2.03  |
| Home and "Open your plan" shown           | 2.80      | 2.33      | 3.25  |
| `fynfo:publisher-release` (`signal`)      | 2.80      | 2.33      | 3.25  |
| First publisher action (`getTrades`)      | 3.15      | 2.70      | 3.63  |
| `publishInvestmentViews` calls            | 4         | 4         | 4     |
| `publishInvestmentSummary` (once) elapsed | 5.15-5.46 | 4.30-4.51 | -     |
| Last action end                           | 5.46      | 4.51      | 5.50  |

Server actions, serial, start times (ranges are start to end):

- Run 1: `getHousehold` 1.57-2.08, `getDividends` 2.80, `fetchExchangeRate` 2.97, `getTrades` 3.15, `getProfile` 3.34, `getTaxReliefs` 3.49, `runCaptureInbox` 3.78, `publishInvestmentViews` 3.95/4.42/4.67/4.89, `fetchStockPrices` 4.22, `publishInvestmentSummary` 5.15.
- Run 2: `getHousehold` 1.33-1.74, `getDividends` 2.33, `fetchExchangeRate` 2.57, `getTrades` 2.70, `getProfile` 2.90, `getTaxReliefs` 3.12, `runCaptureInbox` 3.28, `publishInvestmentViews` 3.41/3.73/3.90/4.06, `fetchStockPrices` 3.59, `publishInvestmentSummary` 4.30.
- Run 3: `publishInvestmentViews` four times, `publishInvestmentSummary` once.

In all three runs:

- None of `getSnapshots`, `getSalaryRecords`, `getPlannerSettings`, `getExpenses`, `getHouseholdPlanInput` or `getOverviewReads` was called as a client action.
- The publisher released by signal; neither its timeout fallback nor the 6s reveal fallback fired.
- One full RSC `/dashboard` request after the PIN (other RSC requests were navigation prefetches). The freedom card placeholder was never seen.

Layout shift: 0.0016 after the PIN (run 1), 0.0027 before any input (runs 2 and 3).

The first publisher action started 0.35s, 0.37s and 0.38s after Home. The last action end did not meet the earlier 4.0s target in any run; the open question below replaced it.

Not checked: 375px (the owner's by-eye check on his phone and PC was "Yes, both steady", 2026-12-24; not a measurement), household member, no-household and locked households, sign-out and rejected PIN, any "before" baseline.

## Constitution check

- Satisfies: `§2.1` and `§5.1` (no change to encryption or DEK handling), `§2.3` (no server action change), `§2.4` (no data fetching moves into pages), `§2.7` (named exports), `§4.1` (gates).
- Overrides: none. No `HARD` rule touched.

## Solution shape

Options:

- **A. Probe, then fix (recommended first step).** One owner-run console capture per path. No code, no deploy.
- **B. Harden the release (recommended fix).** `useAfterFirstPaint` takes whichever comes first of the animation frame and a short timer (about 200ms); `HYDRATION_FALLBACK_MS` rises to 10s; `performance.mark` records `fynfo:publisher-release` with detail `signal` or `fallback`. Small, fixes H1, narrows F3, makes the next capture conclusive. Does not fix H2.
- **C. Drop the context signal and release when the five keys appear in the query cache.** Takes the provider and effect ordering out of the path, which covers a signal fault under H2. It still needs a fallback, and couples the publisher to five query keys.
- **D. Keep the code as is.** Run 1 already meets the no-refetch goal and run 2's refetch is an artefact (F1). Rejected: if the fallback is what fires for real users, the publish lands 2-3s later than it should.

Recommendation: A, then B. If the probe shows the window visible, frames running and Home rendered well before the first publisher action, stop and revise this spec toward C with that evidence.

### Probe

For each path, paste in the DevTools console once the PIN screen is up, before typing the PIN. On the re-lock path, first put `Date.now` back to the original. Keep the window uncovered and focused until the actions stop, then copy the `[231]` lines. It logs action id prefixes and timings only, no payloads.

```js
(() => {
  let t0 = performance.now();
  const at = () => ((performance.now() - t0) / 1000).toFixed(2);
  const say = (m) => console.log('[231]', at(), m);
  const real = window.fetch;
  window.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    const action = new Headers(init?.headers).get('next-action');
    if (url.endsWith('/api/vault') && init?.method === 'POST') {
      t0 = performance.now();
      say('PIN POST, ' + document.visibilityState);
    }
    if (!action) return real(input, init);
    const name = action.slice(0, 10);
    say('action start ' + name);
    const res = await real(input, init);
    say('action headers ' + name);
    res
      .clone()
      .arrayBuffer()
      .then(
        () => say('action body end ' + name),
        () => {}
      );
    return res;
  };
  document.addEventListener('visibilitychange', () =>
    say('visibility ' + document.visibilityState)
  );
  let last = performance.now();
  const beat = () => {
    const now = performance.now();
    if (now - last > 250)
      say('no animation frame for ' + Math.round(now - last) + 'ms');
    last = now;
    requestAnimationFrame(beat);
  };
  requestAnimationFrame(beat);
  const seen = new MutationObserver(() => {
    if (document.body.innerText.includes('At a glance')) {
      say('Home visible, ' + document.visibilityState);
      seen.disconnect();
    }
  });
  seen.observe(document.body, { childList: true, subtree: true });
  say('probe ready');
})();
```

Reading it, around the unlock:

- `visibility hidden` or `no animation frame` points to H1.
- `Home visible`, then an idle stretch of seconds before the publisher's first `action start`, with the window visible and frames running, points to H2.
- A first publisher action that starts right after a slow action returns its `headers` points to H3.

### Files (option B)

- `src/features/investment-api/components/timeline-summary-publisher.tsx`: paint timer race, fallback value, release mark.
- `test/features/investment-api/timeline-summary-publisher.test.tsx`: the cases below.

No migration, dependency, server action or encryption path.

## Out of scope

- Serial execution of server actions, and the order or number of publish actions.
- Server-prefetching the reads that are not hydrated today.
- Making Home itself render sooner (F4).
- Idle-lock behaviour from 230.

## Acceptance

- [x] Probe output for both paths is recorded in this spec before implementation
- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [x] Unit: with `requestAnimationFrame` never firing and the signal given, the publisher starts within 250ms
- [x] Unit: with no signal it starts only after the new fallback; off Home it starts at once; a re-lock waits for a new signal
- [x] Recapture, reload path: none of the five hydrated keys is called from the client; the publisher's first action starts within 0.5s of Home visible, or directly behind the action already running
- [x] Recapture, idle re-lock path, `Date.now` restored before the PIN and window kept visible: same two conditions
- [x] `publishInvestmentSummary` runs once per unlock on both paths; no 6s reveal wait
- [x] Last action end is recorded for both paths against the target chosen in the open questions
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: timing of the sealed summary publish on Home. A 10s fallback delays the publish that long only when the page segment never arrives; leaving Home releases it at once.
- **Reversibility**: single git revert, no data or schema change.
- **Backout plan**: revert the impl commit.
- **Residual**: B does not fix H2. A tab hidden for the whole unlock has its timers throttled to about 1s steps.

## Open questions

- [x] Q: Run the probe on prod for both paths? — Owner: Clarence — A: Yes, results above.
- [x] Q: Was the Chrome window covered or in the background after the PIN in capture #6? — Owner: Clarence — A: Yes, most likely.
- [x] Q: Replace the "last action ends by 4.0s" target, which Home at 4.1s already exceeds (F4), with "publisher starts within 0.5s of Home visible"? Home's own reload-path latency would be a separate spec. — Owner: Clarence — A: Replaced (accepted with option B): the publisher's first action starts within 0.5s of Home visible on both paths, no hydrated-key refetch, summary published once.
- [x] Q: Is a 10s fallback acceptable? — Owner: Clarence — A: Yes, option B approved as written.
