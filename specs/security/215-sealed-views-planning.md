---
id: '215'
slug: sealed-views-planning
area: security
status: draft # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-12
approved: # owner approval pending
shipped:
impl_pr:
supersedes:
constitution_satisfies:
  - '§1.1'
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§5.1'
  - '§5.1a'
  - '§5.2'
constitution_overrides: []
---

# Spec 215: Sealed views for Atlas, the planning view, and fixed CPF account names

## Problem

Atlas acts as the owner's wealth advisor but can read only the sealed summary: `surplus`,
`investable` and `holdings`. To size a plan it has to ask the owner to retype figures fynfo
already holds: CPF and SRS balances, emergency-fund and war-chest targets, household goals such as
the wedding and the renovation, and age. More advice (cash flow, portfolio, tax reliefs) needs more
data still, and the summary cannot carry it: it is one blob capped at 8,192 sealed characters, and
every caller with `summary:read` (Ballast too) sees all of it.

Separately, the `pension` account name in snapshots is free text. The CPF breakdown chart
(`category-breakdown-content.tsx`) matches only `OA`, `SA`, `MA` and `SRS` exactly, so an entry
typed as "CPF OA" still counts in totals but silently drops out of the breakdown, and would drop
out of any published CPF figure too.

## Constitution check

- Satisfies: `§2.1` (each view is sealed per caller with the existing sealed box, in an unlocked
  session only; the server never holds an opening key), `§2.2` (the new route sits inside the
  `/api/v1/*` carve-out from spec 203 and is read-only), `§2.3` (the publish action is identity,
  then vault; the route uses the existing Ed25519 guard and `service_role`-only RPCs), `§5.1` (no
  new key material), `§5.2` (the new table ships RLS-on with no grants in the same migration),
  `§1.1` and `§5.1a` (household figures come from the existing `getHouseholdPlanInput`, which gives
  the browser only the caller's own share; nothing new is decrypted under `K_h`).
- Overrides: none. Crypto and the sealed-box version are unchanged.
- Against spec 204 ("Out of scope: portfolio totals … in the API"): the planning view publishes
  CPF/SRS balances and the savings/bonds totals behind the reserves. That widens what a caller can
  learn, but only a caller the owner grants `view:planning:read`, and it still includes no
  portfolio value or cost. Owner approval of this spec is the approval of that widening (Q1).

## Solution shape

### A. The views mechanism

A view is a named, versioned JSON document sealed separately for each caller holding the view's
scope. The summary stays exactly as it is.

- Registry `src/features/investment-api/lib/views.ts`: `VIEW_NAMES = ['planning'] as const`; each
  view has a Zod plaintext schema, its scope `view:<name>:read`, and a schema version `v: 1`
  inside the plaintext. Later views are added by their own specs.
- Migration `20261212000215_invest_views.sql`:
  - table `invest_views(user_id, caller_id, view text, sealed text, published_at)`, primary key
    `(caller_id, view)`, `view` CHECK `IN ('planning')`, `sealed` CHECK `length <= 65536`,
    FKs cascading from `auth.users` and `invest_api_callers`; RLS enabled, no policies, all
    privileges revoked from `public`, `anon`, `authenticated`;
  - RPCs `invest_api_publish_view(p_user_id, p_caller_id, p_view, p_sealed)` (same checks as
    `invest_api_publish_summary`, plus the caller must hold `view:<p_view>:read`) and
    `invest_api_get_view(p_caller_id, p_view)`, `SECURITY DEFINER`, `EXECUTE` to `service_role`
    only;
  - `view:planning:read` is added to the allowed-scope list in `invest_api_create_caller` and to
    the `scopes` CHECKs on `invest_api_callers` and `invest_api_keys` (as migration 206 did);
  - RPC `invest_api_add_caller_scopes(p_user_id, p_caller_id, p_scopes)` that only adds scopes
    from the allowed list to a caller the user owns and that is not revoked (scopes can be added,
    never removed or reassigned, through this path). It changes the caller row only: each key
    keeps the scopes copied at `invest_api_add_key` time, so a new scope takes effect with the
    caller's next key, and no live key gains power silently.
- Route `src/app/api/v1/views/[view]/route.ts`: `GET` only, guarded by `view:<view>:read`. An
  unknown view name returns `404 not_found` before the scope check, so names cannot be probed
  by scope errors; nothing published yet is also `404`. Response
  `{sealed, published_at, view}`; `Cache-Control: no-store`; audited like the other routes.
- `src/integrations/services/invest-api-rpc.ts`: the three RPCs and the new scope added to the
  typed lists.
- Publish: server action `publishInvestmentViews(input)` in
  `src/features/investment-api/actions/publish-views.ts` takes `{planning?: …}`, validates each
  present view with its schema, and seals it for every non-revoked caller holding that view's
  scope. `usePublishSummaryOnUnlock` builds the views in the browser and publishes them after the
  summary, with the same dedup-key and retry behaviour; a view whose inputs have not loaded is not
  sent, so the previous version stays until a complete one replaces it.
- Caller presets: `atlas` gains `view:planning:read`. The callers page gets "Add preset scopes"
  on a preset caller missing some of its preset's scopes, backed by
  `invest_api_add_caller_scopes`, then prompts the owner to add a new key for that caller (the
  existing add-key flow). The Atlas caller keeps its sealing key and history; only its signing key
  rotates. Ballast's preset is unchanged.

### B. The `planning` view (plaintext, all SGD, money `0..MAX_MONEY`)

```
{ v: 1, as_of: YYYY-MM-DD,
  cpf?:      { oa, sa, ma, ra, srs, as_of: YYYY-MM },
  reserves?: { emergency_target, emergency_months, war_chest_target, war_chest_months,
               savings, bonds },
  goals?:    [{ name, target, contributed, remaining, own_share, target_date }],
  birth_year?: int }
```

Each key is optional and absent means "unknown", never zero.

- `cpf`: from the latest snapshot's `pension` entries, each mapped with
  `normalizePensionAccount` (section C); `as_of` is the snapshot month. A balance without an
  entry is `0`. Absent when there is no snapshot or no `pension` entry, and absent as a whole if
  any `pension` entry does not map, rather than publishing a wrong split.
- `reserves`: the same targets `derivePersonalSurplus` uses (`lib/personal-surplus.ts`), so they
  always agree with the summary's `deployable_cash`; `savings` and `bonds` are the latest
  snapshot's category totals. Same load gate as `surplus`.
- `goals`: from `useHouseholdPlan()`, goals with the owner's `share > 0`, at most 50; `own_share`
  is the 0..1 fraction from `goalShare`; `target_date` is `YYYY-MM-DD` or `null`; `name` ≤ 80
  characters (the existing goal limit). Absent when there is no household, it is locked, or the
  read failed; `[]` means a household with no goals for this owner. More than 50 omits the key.
- `birth_year`: from the profile; absent when unset.
- Pure builders, unit-tested: `src/features/investment-api/lib/view-planning.ts`.

### C. Fixed pension account names

- `PENSION_ACCOUNTS = ['OA', 'SA', 'MA', 'RA', 'SRS']` in `src/features/assets/constants.ts` (RA
  replaces SA from age 55).
- `src/features/assets/lib/pension-account.ts`: `normalizePensionAccount(raw)` returns one of the
  five or `null`. It trims, upper-cases, drops a leading `CPF`, and accepts the long names
  (`ORDINARY`, `SPECIAL`, `MEDISAVE`, `RETIREMENT`, `SUPPLEMENTARY RETIREMENT`). Used by the
  breakdown chart and the planning view.
- `assetEntrySchema` gains a refinement: a `pension` entry's account must be one of
  `PENSION_ACCOUNTS`. Other categories stay free text.
- `snapshot-form.tsx`: a `pension` row's account becomes a select of the five names. A legacy value
  is pre-selected through `normalizePensionAccount`; one that does not map shows empty with a field
  error, so it is chosen before save. Stored rows are not rewritten until that snapshot is saved.
  `snapshotEditReadSchema` is unchanged, so old snapshots still load.

### D. Docs

`docs/api/v1.md`: the views route, the scope, the `planning` shape and its absent-means-unknown
rule, and how a caller gains a new view scope. `src/lib/api-v1/schemas.ts` gains
`viewResponseSchema`; `docs/api/v1/view-response.schema.json` is generated from it.

## Out of scope

Recorded so each later view is approved on its own spec, in this order:

- 216 `cashflow`: 12 months of net income after CPF, expenses by category per month, recurring
  commitments, savings rate, spending drift.
- 217 `portfolio`: positions with cost basis, value, unrealised and realised gains,
  money-weighted return, allocation by market and class, concentration, and dividends over the
  last 12 months with how much of expenses they cover.
- 218 `tax`: this year's income to date, reliefs used and room left (SRS, CPF cash top-up), and
  the estimated tax at each extra dollar of relief.
- 219 `networth`: 24 months of snapshot totals by category.

Also out of scope here: CPF data from any source but the owner's snapshot; insurance coverage,
drawdown tolerance or any new owner input; goal line items, payments or other members' figures;
changes to the summary, the planner math, `cpfFromSnapshot`, surplus, `investable` or
`holdings`; rewriting stored snapshots; the sealed-box version; Atlas's own code.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [ ] Route tests: unknown view → 404 (also without the scope); missing scope → 403; nothing
      published → 404; published → 200 with `{sealed, published_at, view}`; other users'
      and other callers' rows never returned; audit row written.
- [ ] Migration test or local apply: RLS on, no grants to `anon`/`authenticated`, the publish RPC
      refuses a caller without the scope, `invest_api_add_caller_scopes` refuses a foreign or
      revoked caller and any scope outside the allowed list.
- [ ] Planning tests: schema bounds and strictness; every combination of present and absent keys;
      `cpf` absent on an unmappable account; reserves equal `derivePersonalSurplus`'s targets for
      the same inputs; goals with `share = 0` excluded; 51 goals omit the key.
- [ ] `normalizePensionAccount` table test; form schema rejects a free-text pension account.
- [ ] Manual: a snapshot row "CPF OA" opens with `OA` selected and appears in the breakdown after
      save; "Add preset scopes" then a new key upgrades the existing Atlas caller, and the old key
      still gets 403 on the view; after unlock, a signed
      `GET /api/v1/views/planning` opens to the four keys with the caller's private key.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: a stolen Atlas key now also reveals CPF, reserves, goals and birth year until
  it is revoked. Ballast sees nothing new. The summary and journal are untouched.
- **Reversibility**: code is a git revert. The migration adds a table, RPCs and scope values; it
  is additive and safe to leave. Dropping the table later is a forward-only migration (§6.3).
- **Backout plan**: revert the impl PR, then revoke `view:planning:read` by re-registering Atlas
  if the scope must be withdrawn (scopes are add-only through the new path); stored views stop
  being served once the route is gone.

## Open questions

- [ ] Q1: Approve publishing CPF/SRS balances, reserves, goals and birth year to callers granted
      `view:planning:read` (beyond spec 204's "no portfolio totals")? Owner: Clarence.
- [ ] Q2: Goal names are free text and can be personal. Publish the name, or only target and
      date? Proposed: publish the name. Owner: Clarence.
- [ ] Q3: Include RA now? Proposed: yes. Owner: Clarence.
- [ ] Q4: Approve the migration (new table, RPCs, scope values) under AGENTS.md §5. Owner:
      Clarence.
