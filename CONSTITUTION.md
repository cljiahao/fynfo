# Fynfo Constitution

**Version:** 8.0.0
**Effective:** 2026-12-23
**Owner:** Clarence (cljiahao27@gmail.com)
**Status:** Living document. Amendments tracked in git history.

Every agent-generated PR is governed by this document. Specs must cite which sections they satisfy or override. Quality gates enforce a subset mechanically.

Rules tagged `HARD` are never broken. `SOFT` rules are defaults; overrides require an explicit note in the spec with reasoning.

---

## §1. Purpose

### §1.1 What Fynfo is

Personal wealth management dashboard for a single Singapore user. Tracks savings, investments, equity trades, salary, expenses. Deployed on Vercel from `main`.

Fynfo MAY link up to **four** accounts into a **household** for household-scoped data only (joint goals, shared planning). Each linked account is an adult with their own login, stays single-user and zero-knowledge for its **personal** vault; the household introduces no third party and no server-readable key. Children and other dependents are never accounts: they MAY appear only as labels inside household data encrypted under the household key. Household data is encrypted under a shared household key the server cannot read (§5.1). Authorized by `specs/governance/052-household-two-person.md` and `specs/governance/197-household-up-to-four.md`.

### §1.2 What Fynfo is NOT

- Not a financial advisor. No automated trading, no recommendations.
- Not a real-time trading platform. Daily/weekly cadence acceptable.
- Not a bank or aggregator. No bank-login sync, no live multi-currency — best-effort, owner-entered snapshots by design.
- Not a paid multi-tenant SaaS — yet. Billing, plans, and horizontal scale are out of scope until a future `specs/governance/` amendment opts in.

It MAY have a public marketing storefront, anonymous non-PII operational telemetry (§2.2 carve-out), and open account signup (OAuth or email/password). Each account stays single-user and zero-knowledge — more accounts do not weaken the per-user RLS + PIN-derived encryption model. **Exception (§1.1 household):** up to four accounts MAY share a household space whose data is encrypted under a shared household key the server cannot read; membership is capped at four, each account belongs to at most one household, and no personal vaults are merged.

**Why:** The security model (zero-knowledge, per-user RLS — §2.1, §5) and the deployment model (single Vercel deployment, no horizontal scale) must hold regardless of how many accounts exist. Monetisation is gated behind an explicit governance decision, not drifted into.

---

## §2. Architecture Invariants

### §2.1 `HARD` Zero-knowledge encryption for financial payloads

All monetary amounts, tickers, salary figures, account identifiers MUST be AES-256-GCM encrypted via `encryptPayload` before reaching Supabase. Decryption only in-process after `getVaultDekSession()` returns the DEK from the HttpOnly cookie.

**Sealed-box carve-out:** ciphertext produced by an authenticated sealed-box construction (ephemeral X25519, HKDF-SHA256, AES-256-GCM) counts as zero-knowledge when it is sealed to exactly one of: (a) a caller's X25519 **public** key, registered by the owner for that caller; (b) the per-user **journal public key**; or (c) the per-user **capture public key**. The private keys for (b) and (c) are stored only wrapped under the user's DEK (same pattern as `K_h`, §5.1a). The server MUST NEVER hold an opening key: no caller private key, and no unwrapped journal or capture private key outside an unlocked session's process memory. Sealing to (a) or (b) is performed only inside an unlocked session, never by the `/api/v1/*` surface. Sealing to (c) MAY also be performed by `/api/capture` (§2.2) on the single capture carried by that request. Authorized by `specs/governance/203-investment-api-carve-out.md` and `specs/governance/232-capture-write-key-carve-out.md`.

**Why:** Supabase operators must not be able to read financial data. PIN-derived DEK never persisted to disk.

### §2.2 `HARD` Server actions are the only mutation surface

Mutations live in `src/features/<name>/actions/`. No `/api/` route handlers for mutations. API routes reserved for: NextAuth callbacks (none currently), `/api/vault` (DEK lifecycle), `/api/health`, `/api/track` (anonymous operational telemetry — see telemetry carve-out below), `/api/v1/*` (investment API — see investment API carve-out below), and `/api/capture` (expense capture — see capture carve-out below).

**Why:** Single mutation pattern = single auth+vault gate to audit.

**Telemetry carve-out:** `/api/track` may write ONLY to non-financial, non-PII operational telemetry tables (no `user_id`, no plaintext or ciphertext financial payload, no identifiers). It validates input at the boundary (Zod) and is the single auditable ingestion gate. This is the only sanctioned anonymous write path.

**Investment API carve-out:** `/api/v1/*` is a non-session route family that may mutate, only for (a) append-only inserts into the investment journal (no UPDATE or DELETE grant, enforced by trigger) and (b) its own nonce, audit-log and rate-limit bookkeeping. It never writes any other table, never reads or writes plaintext financial data, and authenticates every request with an Ed25519 signature from a registered caller key (§2.3 exception 4). Inputs are validated with Zod at the boundary and every failure returns one opaque response. Authorized by `specs/governance/203-investment-api-carve-out.md`.

**Capture carve-out:** `/api/capture` is a non-session route that accepts `POST` only. It may only (a) append one sealed (§2.1) expense capture to the key owner's capture inbox, optionally marked for review, and (b) update its own bookkeeping (key last-used time, rate-limit buckets, expiry pruning of that user's inbox). It never returns stored data, never updates or removes an existing capture except by expiry, never writes any other table, never reads financial data and never accepts, derives or sets a PIN, DEK or vault cookie. It authenticates every request with a capture key (§5.1c) and validates input with Zod under a size cap. Response bodies are opaque: one body for success and one for every failure, so failures differ only by status code. Turning a queued capture into an expense happens only in a server action under §2.3. Authorized by `specs/governance/232-capture-write-key-carve-out.md`.

### §2.3 `HARD` Every server action calls `requireUserId()` then `getVaultDekSession()` before DB access

Applies to every action or read that touches encrypted feature data. Order matters: identity first, vault second.

Two scoped exceptions, both non-financial and vault-free:

1. Anonymous operational telemetry ingestion via the §2.2 `/api/track` carve-out (no identity, no vault — it stores no user data).
2. Admin aggregate reads of non-encrypted operational data (e.g. visit/signup counts) require `requireUserId()` + an admin-allowlist check, but NOT `getVaultDekSession()` — there is no ciphertext to decrypt.

One scoped sibling-key exception (still identity-first, still zero-knowledge):

3. Household-data actions call `requireUserId()` then `getHouseholdKhSession()` — which returns the shared household key `K_h` from the `fynfo_household_kh` cookie (§5.1) instead of the personal DEK — before touching household ciphertext. Membership-gated via RLS (§5.2), not public.

One scoped machine-caller exception (no user session, still zero-knowledge, no vault):

4. `/api/v1/*` callers (the §2.2 investment API) authenticate by signing each request with a scoped Ed25519 caller key whose public half is registered with fynfo (the server holds no reusable credential), with no user session and no vault. Data access is only through `SECURITY DEFINER` RPCs whose `EXECUTE` is granted to `service_role` alone (revoked from `public`, `anon`, `authenticated`); tables carry no direct caller grants. Each caller sees only the scopes granted to its key, and receives only ciphertext sealed under §2.1 plus non-financial metadata (caller, event type, timestamps). Authorized by `specs/governance/203-investment-api-carve-out.md`.

One scoped write-only device exception (no user session, no vault):

5. `/api/capture` (the §2.2 capture carve-out) authenticates with a capture key (§5.1c). Its data access is only through `SECURITY DEFINER` RPCs whose `EXECUTE` is granted to `service_role` alone (revoked from `public`, `anon`, `authenticated`). Authentication returns the key id and the capture public key, nothing else about the account. The capture tables grant `authenticated` no write: server actions change them through RPCs of the same kind, after `requireUserId()` and `getVaultDekSession()`. Authorized by `specs/governance/232-capture-write-key-carve-out.md`.

Outside these five, public actions still don't exist.

**Why:** Defense-in-depth. RLS is the floor, not the ceiling. Missing either call = data leak class bug.

### §2.4 `HARD` Pages compose features; pages do not fetch data

Page components in `src/app/dashboard/**/page.tsx` render feature components. Data-fetching happens in feature hooks or feature server actions. Pages stay thin.

**Why:** Keeps routing layer swappable and feature modules testable in isolation.

### §2.5 `SOFT` Server Components by default

Client components only when interactivity, browser APIs, or state hooks are required. Spec must justify `'use client'` if added.

**Why:** Smaller bundles, better caching, less hydration cost.

### §2.6 `HARD` Barrel exports per feature

Import from `@/features/<name>`, never deep paths like `@/features/assets/components/Foo`. Each feature owns its public surface via `index.ts`.

**Why:** Refactor safety. Internal restructure should not break callers.

### §2.7 `HARD` Named exports only

Never `export default` except where Next.js requires it (page, layout, route, middleware).

**Why:** Better grep, better IDE rename, no naming drift on import.

---

## §3. Tech Constraints

### §3.1 `HARD` Pinned stack

- Next.js 16.x (App Router, Turbopack dev)
- React 19.x
- TypeScript 5.9+
- Supabase (auth + Postgres + RLS); migrations via SQL in `supabase/migrations/`
- Tailwind 4 + shadcn/ui (new-york style)
- TanStack React Query 5.x for server state
- React Hook Form + Zod for forms/validation
- Recharts for visualization
- Vitest for tests
- pnpm as package manager

**Why:** Stack is opinionated and load-bearing. Swapping any of these = constitutional amendment + migration spec.

### §3.2 `HARD` Banned

- `any` — use `unknown` and narrow.
- Inline styles — use Tailwind.
- Manual install of shadcn primitives — use `npx shadcn@latest add <name>`.
- Direct `fetch`/`axios` from components — go through `integrations/clients/` or feature hooks.
- Inline static data in components — extract to `constants.ts`.
- `console.log` in committed code (use proper logger or remove).
- Hardcoded secrets, API keys, or PII test data.

### §3.3 `SOFT` Server actions over API routes

When in doubt, server action. API routes only for the documented exceptions in §2.2.

### §3.4 `HARD` File naming

- Files: kebab-case (except Next.js specials: `page.tsx`, `layout.tsx`, `route.ts`, etc.)
- Components/types: PascalCase
- Functions/hooks/vars: camelCase
- Constants: UPPER_SNAKE_CASE

---

## §4. Quality Bar

### §4.1 `HARD` Quality gates must pass before review

`pnpm check` (format + lint + typecheck) and `pnpm test:ci` must both pass green on every PR. Agents iterate until green; humans do not see red PRs.

### §4.2 `SOFT` Test coverage targets

- New features: tests for tax/CPF calculations, crypto/keystore, server actions, schemas. UI snapshot tests optional.
- Bugfix: regression test required (test fails on `main`, passes on PR).
- Coverage floor: 60% lines on `src/lib/` and `src/features/*/actions/`. Below = spec must justify.

### §4.3 `HARD` No `eslint-disable` or `@ts-ignore` without spec note

Each suppression cites the spec section and reason inline: `// eslint-disable-next-line foo -- spec §X.Y: <reason>`.

### §4.4 `HARD` Build must succeed

`pnpm build` green on PR. Broken build = blocked merge.

### §4.5 `SOFT` Performance budget

Initial page load under 200KB JS gzipped per route. New dependency >50KB requires spec justification.

---

## §5. Security Non-Negotiables

### §5.1 `HARD` PIN/DEK invariants

- PIN never logged, never stored server-side, never sent to Supabase.
- DEK lives only in HttpOnly cookie `fynfo_vault_dek` and process memory.
- DEK derivation: PBKDF2 with Supabase user ID as salt. Iteration count is constitutional — changing it = migration spec + re-derivation flow.

**§5.1a `HARD` Household key (`K_h`) invariant.** A per-household random AES-256 key `K_h` encrypts all household data. It is stored only **wrapped** (AES-256-GCM under each member's DEK) at rest, lives unwrapped only in the HttpOnly cookie `fynfo_household_kh` + process memory, and is never persisted raw nor sent to Supabase. No new PIN: `K_h` is unwrapped with the member's existing DEK. The one-time invite secret that bootstraps a new member's wrapped copy is high-entropy, hashed at rest, expiring, and consumed on accept. **Membership change:** adding a member wraps the current `K_h` under that member's DEK. Removing a member, or a member leaving, MUST be accompanied by `K_h` rotation (new `K_h`, all household ciphertext re-encrypted, remaining members re-wrapped) under its own spec; until that spec ships, no leave or remove action exists.

**§5.1b `HARD` Recovery key invariant.** A client-generated recovery key may wrap the DEK. Only the wrapped blob is stored; the recovery key is shown once, never stored or logged server-side, and the server MUST NEVER hold an unwrapping key. The wrap is AEAD and binds the Supabase user id as associated data, so a blob cannot be replayed onto another account. The blob is readable and writable only through `auth.uid()`-scoped RPCs, never by direct table access, and every fetch is rate limited. The recovery key is never accepted via URL or query string. Losing both the PIN and the recovery key still loses the data; no server-side escrow or override exists.

**§5.1c `HARD` Capture key invariant.** A capture key is a random secret of at least 256 bits that only permits appending a capture (§2.2). It is shown once, stored only as a SHA-256 hash, accepted only in a request header (never a URL or query string), never logged, and created, rotated and revoked only from an unlocked session, except that a vault reset or account deletion may destroy it. Revocation is one-way. It MUST NEVER read data, unlock the vault, derive or wrap any key, or be accepted by any other route or action. The matching capture private key is stored only wrapped under the user's DEK.

### §5.2 `HARD` RLS is mandatory on every table

New tables ship with RLS enabled and a policy in the same migration. No `GRANT ALL` shortcuts.

### §5.3 `HARD` Secrets in `.env.local` only

Never committed. `.env.example` lists required keys with placeholder values. CI/CD reads from secret store, not repo.

### §5.4 `HARD` Encrypted columns are opaque to Supabase queries

Do not write SQL that filters/sorts on encrypted columns. All such operations decrypt client-side after fetch.

**Why:** Pattern leaks reveal value clusters even without plaintext.

---

## §6. Deployment & Operations

### §6.1 `HARD` Vercel deploys `main`

Vercel's Git integration builds and deploys `main`; that is the only production path. No container image is built or published. Local `pnpm dev` and `pnpm dev:local` are dev-only.

### §6.2 `SOFT` One environment

Currently no staging. Production = the Vercel deployment of `main`. Migrations run against prod after spec approval + local replay against a fresh DB copy.

### §6.3 `HARD` Schema migrations are forward-only

No destructive migrations without a backup spec citing the backup procedure executed beforehand.

---

## §7. Change Protocol

### §7.1 Amending this constitution

1. Open spec under `specs/governance/` proposing the amendment.
2. Spec cites: section, rationale, blast radius, migration plan (if breaking).
3. The owner approves the affected paths and scope, including by explicit conversational instruction recorded in the spec. Agents cannot self-approve. Commit constitution + spec together only with owner approval. Bump version (semver: MAJOR for HARD changes, MINOR for SOFT changes, PATCH for clarifications).
4. Update `CLAUDE.md` and `AGENTS.md` pointers if surface changed.

### §7.2 Override protocol (per-spec)

A spec may request a SOFT rule override by citing the section and reason. HARD rules cannot be overridden per-spec — they require constitutional amendment first.

### §7.3 Drift audit

Weekly: `auditor` agent scans repo against `HARD` rules, reports violations. Violations either get fixed or get a backdated spec acknowledging the exception.

### §7.4 Owner-authorized audit and remediation

An explicit owner request to review and improve the codebase authorizes read-only
investigation and reversible remediation within that request. A separate approved
spec is not required for each ordinary code, test, documentation, `.env.example`,
or lint/configuration fix. Record the owner's request, affected paths, findings,
acceptance checks, and results in a scoped audit record under `specs/` before
implementing each batch. This record documents owner authorization; agents must
not invent approval or expand the scope of an approved spec.

This path covers evidence-backed bug fixes, security hardening that preserves
the security invariants, deduplication, unused-code removal, maintainability,
comment hygiene, and measured performance improvements. Preserve product scope
and public contracts. Verify consumers before deleting files; require meaningful
regression tests for behavior changes and measurements for performance claims.
Review README and comments against each batch's resulting behavior, and run a
second review pass after remediation. Before commits, run meaningful targeted
regression checks and all active Git hooks. Before opening an executable PR, all
§4 quality gates must pass on its resulting source; an unchanged pre-push run may
supply that full local verification. Documentation-only edits may use formatting
and diff review without an application build or runtime tests when no executable
behavior changed.

The exception does not authorize new features, new dependencies, schema or data
migrations, cryptographic protocol changes, deployment, or changes to protected
files under §8.2. These require a scoped spec and explicit owner approval.
All other HARD rules remain binding. Stop only the affected work when approval
is missing; continue independent authorized work. Approval requests must name
the affected paths, concrete proposed change, and risk.

---

## §8. Agent Scope

### §8.1 What agents may do unsupervised

- Write specs (require human approval before impl, except the owner-authorized audit path in §7.4).
- Draft amendment proposals in `specs/governance/` for review. Editing rulebooks and committing governance changes require explicit owner permission under §8.2.
- Implement approved specs.
- Run quality gates and iterate until green.
- Open PRs.
- Review other agents' PRs (post-gates).
- Run read-only investigations.
- Implement and document ordinary remediation authorized under §7.4.

### §8.2 What agents may NEVER do unsupervised

- Force-push, rewrite history, delete branches.
- Edit or commit rulebooks (`CONSTITUTION.md`, `AGENTS.md`, `CLAUDE.md`), governance specs, enforcement files (`.claude/settings.json`, `.claude/hooks/**`, `.claude/harness.json`, `.claude/skills/**`), CI workflows (`.github/workflows/**`), or `scripts/build-push.sh` without explicit owner permission for the affected paths and scope. A general audit request is not that permission. Draft governance proposals in `specs/governance/` for review; obtain permission before editing rulebooks or enforcement files. Record permission already given in the conversation rather than asking for it again. Never bypass an active tool or hook denial; report it and request the supported approval or owner action.
- Run destructive migrations.
- Read, search contents of, copy, print, or edit real secret env files (`.env`, `.env.local`, `.env.*.local`, `.env.development`, `.env.production`, `.env.production.*`, `.env.staging`), private keys, credential files, or live vault secrets. Audit tooling must exclude them and must not dump process environment or session cookies. Certificates and key files remain protected. `.env.example` is editable with placeholders only.
- Push images to Docker Hub.
- Approve their own specs.

### §8.3 Escalation triggers

Any of the following = stop and ask Clarence:

- HARD rule would be violated.
- Spec ambiguity that affects security or data shape.
- New dependency.
- Cost projection > $5 for the task.
- Confidence below "I'd bet money on this".

Escalate the affected operation, not independent authorized work. For uncertain
findings, investigate and research authoritative sources before proposing an
edit; uncertainty alone does not prohibit read-only investigation.

---

## Amendment Log

| Version | Date       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.0     | 2026-05-25 | Initial ratification.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2.0     | 2026-06-11 | §2.2/§2.3 telemetry carve-out: sanctioned anonymous, non-PII, non-financial operational telemetry via `/api/track` + admin aggregate reads without vault. Agent edit-scope widened (§8): rulebooks/specs are agent-editable with human approval; enforcement layer + secrets stay human-only. Authorized by `specs/governance/013-telemetry-write-exception.md`.                                                                                                                                                   |
| 3.0     | 2026-06-26 | Two-person household: §1.1/§1.2 allow linking two accounts into a household for household-scoped data only (personal vaults unchanged, server-readable key never introduced). §2.3 adds a third vault-gate exception — household actions do `requireUserId()`→`getHouseholdKhSession()`. §5.1a adds the household-key (`K_h`) invariant: stored only wrapped under each member's DEK, unwrapped only in the `fynfo_household_kh` cookie, no new PIN. Authorized by `specs/governance/052-household-two-person.md`. |
| 3.0.1   | 2026-06-27 | §8.2 clarification: narrow the `.env*` hard-stop to real secret env files (`.env`, `.env.local`, `.env.*.local`, `.env.development`, `.env.production`, `.env.production.*`, `.env.staging`); `.env.example` (committed placeholder template per §5.3) is NOT a secret and IS agent-editable. No expansion of secret access. Authorized by `specs/governance/055-env-example-editable.md`.                                                                                                                         |
| 4.0.0   | 2026-10-08 | Owner-authorized audit/remediation path (§7.4); scoped permission for rulebooks and enforcement/CI edits (§8.2); explicit prohibition on secret reads; independent work continues while protected operations await approval. Authorized by `specs/governance/069-owner-authorized-audit-remediation.md`.                                                                                                                                                                                                           |
| 4.1.0   | 2026-10-11 | §7.4 verification timing: targeted regressions and active hooks before commit; all full local gates before executable PR, allowing an unchanged pre-push run to supply them. Hooks, HARD quality/security rules and green CI before merge remain unchanged. Explicitly approved by Clarence in `specs/governance/126-verification-timing.md`.                                                                                                                                                                      |
| 4.1.1   | 2026-10-24 | §1.1, §1.2, §6.1, §6.2 clarification: deployment wording matches reality (Vercel deploys `main`; no Raspberry Pi, Docker image or Watchtower). No rule loosened. Approved by Clarence in `specs/governance/153-deployment-wording-vercel.md`.                                                                                                                                                                                                                                                                      |
| 5.0.0   | 2026-11-25 | §1.1, §1.2, §5.1a: households may hold up to four adult accounts (dependents are labels only, never accounts); membership change requires `K_h` rotation under its own spec. HARD rules changed, so MAJOR. Approved by Clarence in `specs/governance/197-household-up-to-four.md`.                                                                                                                                                                                                                                 |
| 6.0.0   | 2026-11-28 | §2.1 sealed-box carve-out (ciphertext sealed to a caller public key or the per-user journal public key; server never holds an opening key); §2.2 `/api/v1/*` as the only non-session mutating route, limited to append-only journal inserts and its own nonce/audit/rate-limit bookkeeping; §2.3 fourth exception (Ed25519-signed callers, data only via `service_role` SECURITY DEFINER RPCs). HARD rules changed, so MAJOR. Approved by Clarence in `specs/governance/203-investment-api-carve-out.md`.          |
| 8.0.0   | 2026-12-23 | §2.1 adds the per-user capture public key as a sealed-box recipient that `/api/capture` may seal to; §2.2 adds `/api/capture`, append-only and write-only; §2.3 fifth exception (bearer capture key, `service_role` SECURITY DEFINER RPCs); new §5.1c capture key invariant. HARD rules changed, so MAJOR. Approved by Clarence in `specs/governance/232-capture-write-key-carve-out.md`.                                                                                                                          |
