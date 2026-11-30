---
id: audit-208
slug: overnight-sweep-2026-12-01
area: audit
status: draft # owner-authorized audit record (CONSTITUTION §7.4); findings not owner-reviewed
author: Claude
created: 2026-12-01
approved:
shipped:
impl_pr:
constitution_satisfies: ['§7.4']
constitution_overrides: []
---

# Overnight unattended sweep, 2026-12-01

## Request and scope

On 2026-12-01 Clarence authorized overnight unattended work on the roadmap in `docs/audit/2026-10-24-roadmap.md`: "continue your work without my intervention. merge if CI is green. confirmation sweep, test and ensure the whole work is completed ... if anything unsure, deep research ... if have, go with recommendation ... anything that needs me to act on can wait till i'm back."

Scope, under CONSTITUTION §7.4 and AGENTS §1.5:

- (a) Audit-152 residual code fixes that are ordinary code, tests or lint: roadmap HR6 (react-hooks suppressions) and HR10 (salary to profile barrel cycle and the ALL-CAPS label).
- (b) Drafting specs 209 (DS1 encrypted backup and DS2 PIN recovery key) and 210 (M1 refund, transfer and card-repayment classification) for owner approval. Drafts are not approved and are not implemented.
- (c) Marking specs whose implementation is already on `main` as shipped.

Out of scope and blocked on the owner:

- Implementing DS1 or DS2 (crypto and CONSTITUTION §5.1).
- Migrations: HH2, HH3, NW\*, S4a.
- IV1 (provider permission).
- Approving spec 207.
- Harness, workflow and governance-file edits.

Approval of findings is not claimed. Each batch below records its own evidence, change, checks and rollback in its PR.

## Batches

- A housekeeping: this record, shipped-status flips for specs 169, 170, 181, 184 and 201, and a dated roadmap note. PR: pending.
- B lint residuals: ordinary lint and code fixes from the audit-152 residual list (HR10 ALL-CAPS label and barrel cycle).
  - Paths: `src/features/salary/hooks/use-salary-ytd-stats.ts`, `src/features/salary/components/{salary-summary,salary-summary-cards,tax-reliefs-dialog}.tsx`, `src/app/dashboard/salary/page.tsx`.
  - Evidence: `salary/hooks/use-salary-ytd-stats.ts` imported `@/features/profile`, whose `hooks/use-export-data.ts` and `lib/export-data.ts` import `@/features/salary`.
  - Change: the salary page now calls `useProfile` and passes the query to the salary summary components; the salary feature no longer imports profile. The two section labels drop the `uppercase` class and use sentence case.
  - Rollback: revert the commit. PR: pending.
- C hooks suppressions: removal or justification of react-hooks `eslint-disable` suppressions (HR6). PR: pending.
- D spec drafts: specs 209 and 210 drafted for owner approval; no implementation. PR: pending.

## Batch A evidence: shipped-status flips

Each spec is flipped only when its implementation commit is on `origin/main`. The impl commit is the newest code commit for that spec. Record-only commits are excluded. No PR numbers appear in these subjects, so the short SHA is recorded.

| Spec                            | Shipped    | impl_pr | Evidence                                                                                                                                                                                                                |
| ------------------------------- | ---------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 169 expenses read perf          | 2026-11-03 | 4b366d0 | Phase 2 parallel reads and the loading-state and retry change are on main; the phase 2 prod re-measure is recorded in the spec. Several acceptance boxes remain unticked in the spec body and are not re-verified here. |
| 170 statement row focus timeout | 2026-11-03 | 299340f | Test-only speed-up commit.                                                                                                                                                                                              |
| 181 bank statement layouts      | 2026-11-09 | 476a70a | Layout registry, DBS, Citibank and PayLah commits are on main. HSBC acceptance is written as blocked on a text e-statement; a layout file exists on main and its fixture coverage is not re-verified here.              |
| 184 freedom projection          | 2026-11-12 | 39d2486 | Slices S1, S2, S3a and S3b are on main, with review fixes.                                                                                                                                                              |
| 201 household member names      | 2026-11-27 | 5881f26 | Migration, display-name and Profile edit commits are on main. The owner-applied migration step is not verified here.                                                                                                    |

Not flipped: spec 173 test run split. Parts 1 to 3 are on main (856de4e), but the Part 4 findings note required by its acceptance is not on main, so the spec stays approved.

## Residual risks

- Acceptance boxes in the flipped specs were skimmed, not re-run. Unticked boxes may be stale paperwork or real gaps; the owner should confirm before treating the flips as proven.
- No behaviour changed in Batch A.
