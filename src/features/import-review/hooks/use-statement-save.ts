'use client';

import {
  EXPENSE_KEY,
  getExpensesInRange,
  IMPORT_SAVE_GROUP_SIZE,
  IMPORT_SAVE_LIMIT,
  IMPORT_SAVE_MAX_BYTES,
  insertImportedExpenses,
  type ExpenseData,
  type ImportedExpenseInput,
  type ImportExpenseOutcome,
} from '@/features/expenses';
import { useAmountVisibility } from '@/features/privacy';
import { QueryClientContext } from '@tanstack/react-query';
import { useContext, useEffect, useRef, useState } from 'react';
import { checkImportOutcome } from '../lib/import-outcomes';
import {
  createImportInput,
  statementImportMatches,
  withoutRemoved,
} from '../lib/import-selection';
import { withImportDeadline } from '../lib/request-deadline';
import {
  unmatchedCaptures as findUnmatchedCaptures,
  matchSavedExpenses,
  type AutoMatch,
} from '../lib/saved-matches';
import {
  duplicateWindow,
  historyRange,
  withinRange,
  type ReadRange,
} from '../lib/saved-read';
import { isLowConfidenceRow } from '../lib/statement-guards';
import type {
  DuplicateMatch,
  DuplicateResolution,
  StatementBank,
  StatementCandidate,
  StatementPeriod,
} from '../types';

type Attempt = {
  input: ImportedExpenseInput;
  status: ImportExpenseOutcome['status'] | 'not_started' | 'pending';
  reason?: ImportExpenseOutcome['reason'];
};
function notSavedMessage(
  reasons: (ImportExpenseOutcome['reason'] | undefined)[]
): string {
  if (reasons.includes('rate_limited'))
    return 'Not saved: too many imports, retry in a minute.';
  if (reasons.includes('unavailable'))
    return 'Not saved: import unavailable, retry.';
  if (reasons.includes('access'))
    return 'Saving was blocked. Check that you are signed in and your vault is unlocked, then retry the same expenses.';
  return 'This group was not saved. Retry the same expenses, or cancel rejected attempts to correct their details.';
}
type SavedMatch = Extract<DuplicateMatch, { kind: 'saved' }>;
export type ImportActivity = 'check' | 'save' | 'verify';
export type ImportCheckState = 'idle' | 'running' | 'done' | 'failed';
type SavedRead = { expenses: ExpenseData[]; range: ReadRange };
type Target = { key: string; input: ImportedExpenseInput };
type SaveRun = { keys: string[]; group: number; groups: number };

// No matcher reads the category, note or splits, so editing them needs no
// recheck.
const signatureOf = ({
  type: _type,
  note: _note,
  splits: _splits,
  ...input
}: ImportedExpenseInput) => JSON.stringify(input);

function readRange({ from, to }: ReadRange) {
  return withImportDeadline(getExpensesInRange(from, to));
}

export function useStatementSave(
  rows: StatementCandidate[],
  bank: StatementBank,
  period: StatementPeriod
) {
  const privacy = useAmountVisibility();
  const { canReveal, hidden } = privacy;
  const client = useContext(QueryClientContext);
  const ids = useRef(new Map<string, string>());
  const alive = useRef(true);
  const operation = useRef(0);
  const running = useRef(false);
  const attemptsRef = useRef<Record<string, Attempt>>({});
  const deferredRefresh = useRef<{ query: object } | null>(null);
  const [attempts, setAttempts] = useState<Record<string, Attempt>>({});
  const [selection, setSelection] = useState<string[]>([]);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  // Low-confidence OCR rows the user has compared with the statement image.
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  // Input JSON per row at its last successful duplicate check.
  const [checks, setChecks] = useState<Record<string, string>>({});
  const [savedMatches, setSavedMatches] = useState<Record<string, SavedMatch>>(
    {}
  );
  const [autoMatches, setAutoMatches] = useState<Record<string, AutoMatch>>({});
  // Rows the user took back from an auto-match; they never auto-match again.
  const [undone, setUndone] = useState<ReadonlySet<string>>(new Set());
  const [savedLog, setSavedLog] = useState<ExpenseData[]>([]);
  const [resolutions, setResolutions] = useState<
    Record<string, DuplicateResolution>
  >({});
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<ImportActivity | null>(null);
  const [checking, setChecking] = useState(0);
  const [run, setRun] = useState<SaveRun | null>(null);
  const [complete, setComplete] = useState(false);
  const [message, setMessage] = useState('');
  const [checkState, setCheckState] = useState<ImportCheckState>('idle');
  const [savedRead, setSavedRead] = useState<SavedRead | null>(null);
  // Rows the owner has ticked, unticked, skipped, kept, undone or removed.
  // Nothing ticks or unticks them for him afterwards.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  // Rows Save stopped on. They stay ticked until the owner decides on them.
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const [blockedRowIds, setBlockedRowIds] = useState<string[]>([]);
  const autoTicked = useRef(new Set<string>());
  // Rows that have been through a check, kept when hiding clears the checks.
  const checkedOnce = useRef(new Set<string>());

  function touch(...keys: string[]) {
    setTouched((current) => new Set([...current, ...keys]));
    setHeld(
      (current) => new Set([...current].filter((key) => !keys.includes(key)))
    );
  }
  function updateAttempts(next: Record<string, Attempt>) {
    attemptsRef.current = next;
    setAttempts(next);
  }
  useEffect(() => {
    const currentOperation = operation;
    const refreshQueue = deferredRefresh;
    alive.current = true;
    return () => {
      alive.current = false;
      currentOperation.current++;
      refreshQueue.current = null;
    };
  }, []);
  useEffect(() => {
    const queryClient = client;
    if (!queryClient) return;
    const flushDeferredRefresh = () => {
      const pending = deferredRefresh.current;
      if (
        !pending ||
        !alive.current ||
        queryClient.isMutating() ||
        !canReveal()
      )
        return;
      deferredRefresh.current = null;
      if (
        queryClient
          .getQueryCache()
          .find({ queryKey: EXPENSE_KEY, exact: true }) !== pending.query
      )
        return;
      void queryClient.invalidateQueries({
        queryKey: EXPENSE_KEY,
        refetchType: 'active',
      });
    };
    const unsubscribe = queryClient
      .getMutationCache()
      .subscribe(flushDeferredRefresh);
    flushDeferredRefresh();
    return unsubscribe;
  }, [client, canReveal, hidden]);
  useEffect(() => {
    if (!privacy.hidden) return;
    operation.current++;
    running.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- audit 152 §Phase 3 lint suppressions: intentional sync with the privacy or rulebook signal
    setBusy(false);
    setActivity(null);
    setRun(null);
    setChecks({});
    setCheckState('idle');
    const next = { ...attemptsRef.current };
    for (const key of Object.keys(next)) {
      if (next[key].status === 'pending')
        next[key] = { ...next[key], status: 'unconfirmed' };
    }
    updateAttempts(next);
  }, [privacy.hidden]);

  function inputFor(row: StatementCandidate) {
    let id = ids.current.get(row.id);
    if (!id) {
      id = crypto.randomUUID();
      ids.current.set(row.id, id);
    }
    return createImportInput(row, bank, period, id);
  }
  const liveRows = withoutRemoved(rows, removed);
  const inputById = new Map(
    // eslint-disable-next-line react-hooks/refs -- audit 152 §Phase 3 lint suppressions: row ids are allocated lazily and stay stable
    liveRows.map((row) => [row.id, inputFor(row)] as const)
  );
  const entries = selection
    .map((key) => liveRows.find((row) => row.id === key))
    .filter((row): row is StatementCandidate => !!row)
    .map((row) => ({ row, input: inputById.get(row.id) ?? null }));
  const ready =
    entries.length > 0 &&
    entries.length <= IMPORT_SAVE_LIMIT &&
    entries.every((entry) => entry.input !== null);
  const isChecked = (key: string, input: ImportedExpenseInput | null) =>
    !!input && checks[key] === signatureOf(input);
  const partners = statementImportMatches(
    liveRows.flatMap((row) => {
      if (resolutions[row.id] === 'skip') return [];
      const input = inputById.get(row.id);
      return input ? [{ key: row.id, input }] : [];
    })
  );
  function matchFor(key: string): DuplicateMatch | null {
    if (!isChecked(key, inputById.get(key) ?? null)) return null;
    const partner = partners.get(key);
    return (
      (undone.has(key) ? undefined : autoMatches[key]) ??
      savedMatches[key] ??
      (partner ? { kind: 'statement', rowId: partner } : null)
    );
  }
  const autoMatched = liveRows.flatMap((row) => {
    const match = autoMatches[row.id];
    return match &&
      !undone.has(row.id) &&
      resolutions[row.id] === 'skip' &&
      isChecked(row.id, inputById.get(row.id) ?? null)
      ? [{ row, match }]
      : [];
  });
  const autoMatchedIds = new Set(autoMatched.map(({ row }) => row.id));
  const pending = entries.filter(
    ({ row, input }) =>
      !isChecked(row.id, input) || resolutions[row.id] === 'amend'
  );
  const recheck = pending.some(({ row }) => row.id in checks);
  const awaitingAmend = pending.filter(
    ({ row, input }) =>
      resolutions[row.id] === 'amend' && isChecked(row.id, input)
  ).length;
  const matched = entries.filter(({ row }) => matchFor(row.id));
  // Flagged rows are advice: a saved expense may only look like the row, so
  // Save never waits on a decision about them.
  const reviewed = ready && pending.length === 0;

  function needsConfirmation(row: StatementCandidate) {
    return isLowConfidenceRow(row) && !confirmed.has(row.id);
  }
  function confirmRow(row: StatementCandidate) {
    if (!privacy.canReveal() || running.current || attemptsRef.current[row.id])
      return;
    if (isLowConfidenceRow(row))
      setConfirmed((current) => new Set(current).add(row.id));
  }
  function toggle(row: StatementCandidate) {
    if (!privacy.canReveal() || running.current || attemptsRef.current[row.id])
      return;
    if (autoMatchedIds.has(row.id)) {
      undoAutoMatch(row.id);
      return;
    }
    if (selection.includes(row.id)) {
      touch(row.id);
      setSelection(selection.filter((key) => key !== row.id));
      return;
    }
    if (needsConfirmation(row)) return;
    // Selecting a row the user has seen auto-matched is a decision to import it.
    if (autoMatches[row.id])
      setUndone((current) => new Set(current).add(row.id));
    touch(row.id);
    setSelection([...selection, row.id]);
    if (resolutions[row.id] === 'skip') {
      const next = { ...resolutions };
      delete next[row.id];
      setResolutions(next);
    }
  }
  function selectExpenses(candidates: StatementCandidate[]) {
    if (!privacy.canReveal() || running.current) return;
    const eligible = candidates.filter(
      (row) =>
        !removed.has(row.id) &&
        !attemptsRef.current[row.id] &&
        resolutions[row.id] !== 'skip' &&
        !needsConfirmation(row) &&
        inputFor(row) !== null
    );
    const next = eligible.slice(0, IMPORT_SAVE_LIMIT).map((row) => row.id);
    touch(...selection, ...next);
    setSelection(next);
  }
  function remove(row: StatementCandidate) {
    if (!privacy.canReveal() || running.current || attemptsRef.current[row.id])
      return false;
    // Updaters, not captured values: two removes before a commit must both land.
    setRemoved((current) => new Set(current).add(row.id));
    touch(row.id);
    setSelection((current) => current.filter((key) => key !== row.id));
    // A restored row must start clean, not with stale decisions.
    const drop = <T>(record: Record<string, T>) => {
      const { [row.id]: _dropped, ...rest } = record;
      return rest;
    };
    setConfirmed((current) => {
      const next = new Set(current);
      next.delete(row.id);
      return next;
    });
    setResolutions(drop);
    setChecks(drop);
    setSavedMatches(drop);
    setAutoMatches(drop);
    return true;
  }
  function restore(row: StatementCandidate) {
    if (!privacy.canReveal() || running.current) return;
    setRemoved((current) => {
      const next = new Set(current);
      next.delete(row.id);
      return next;
    });
  }
  function clearSelection() {
    if (!privacy.canReveal() || running.current) return;
    touch(...selection);
    setSelection([]);
  }
  function undoAutoMatch(key: string) {
    if (
      !privacy.canReveal() ||
      running.current ||
      attemptsRef.current[key] ||
      !autoMatchedIds.has(key)
    )
      return;
    if (selection.length >= IMPORT_SAVE_LIMIT) {
      setMessage(
        `Select up to ${IMPORT_SAVE_LIMIT} purchases at a time. Save some first, then undo this skip.`
      );
      return;
    }
    touch(key);
    setUndone((current) => new Set(current).add(key));
    setResolutions((current) => ({ ...current, [key]: 'keep' }));
    setSelection((current) =>
      current.includes(key) ? current : [...current, key]
    );
  }
  function resolve(key: string, choice: DuplicateResolution) {
    if (!privacy.canReveal() || running.current || attemptsRef.current[key])
      return;
    touch(key);
    setResolutions({ ...resolutions, [key]: choice });
    if (choice === 'skip')
      setSelection(selection.filter((selected) => selected !== key));
    else if (choice === 'keep' && !selection.includes(key))
      setSelection([...selection, key]);
  }
  function valid(op: number, epoch: number) {
    return (
      alive.current &&
      operation.current === op &&
      privacy.canReveal() &&
      privacy.getHideEpoch() === epoch
    );
  }
  function begin(kind: ImportActivity) {
    running.current = true;
    setBusy(true);
    setActivity(kind);
    setMessage('');
    return { op: ++operation.current, epoch: privacy.getHideEpoch() };
  }
  function finish(op: number) {
    if (operation.current === op) running.current = false;
    if (alive.current && operation.current === op) {
      setBusy(false);
      setActivity(null);
      setRun(null);
    }
  }
  function settle(next: Record<string, Attempt>) {
    const values = Object.values(next);
    if (
      values.length > 0 &&
      values.every((attempt) => attempt.status === 'confirmed')
    )
      setComplete(true);
  }
  function refresh() {
    if (!privacy.canReveal() || !client) return;
    if (client.isMutating()) {
      const query = client
        .getQueryCache()
        .find({ queryKey: EXPENSE_KEY, exact: true });
      if (query) deferredRefresh.current = { query };
      void client.invalidateQueries({
        queryKey: EXPENSE_KEY,
        refetchType: 'none',
      });
    } else {
      deferredRefresh.current = null;
      void client.invalidateQueries({
        queryKey: EXPENSE_KEY,
        refetchType: 'active',
      });
    }
  }
  function liveTargets(): Target[] {
    return liveRows.flatMap((row) => {
      const input = inputById.get(row.id);
      return input && !attemptsRef.current[row.id]
        ? [{ key: row.id, input }]
        : [];
    });
  }
  function currentWindow() {
    return duplicateWindow(
      liveRows.flatMap((row) => inputById.get(row.id)?.date ?? []),
      period
    );
  }
  /** Records what the saved expenses say about `targets`. A check may skip a
   * row unless the owner has already decided on it; a check made by Save
   * changes no tick and returns the rows with a match he has not seen. */
  function applyCheck(
    targets: Target[],
    saved: ExpenseData[],
    source: 'check' | 'save'
  ) {
    const found = matchSavedExpenses(
      liveRows.flatMap((row) => {
        const input = inputById.get(row.id);
        return input
          ? [
              {
                key: row.id,
                row,
                input,
                claimOnly: !!attemptsRef.current[row.id],
              },
            ]
          : [];
      }),
      withinRange(saved, currentWindow())
    );
    const nextChecks = { ...checks };
    const nextMatches = { ...savedMatches };
    const nextAuto = { ...autoMatches };
    const nextResolutions = { ...resolutions };
    const dropped = new Set<string>();
    const blocked: string[] = [];
    let skipped = 0;
    let flagged = 0;
    for (const { key, input } of targets) {
      const seen = (savedMatches[key] ?? autoMatches[key])?.expenseId;
      const decided =
        source === 'save' ||
        (touched.has(key) &&
          (checkedOnce.current.has(key) ||
            resolutions[key] === 'keep' ||
            resolutions[key] === 'skip'));
      checkedOnce.current.add(key);
      nextChecks[key] = signatureOf(input);
      if (!decided || resolutions[key] === 'amend') delete nextResolutions[key];
      delete nextAuto[key];
      delete nextMatches[key];
      const result = undone.has(key) ? undefined : found.get(key);
      const partner = partners.get(key);
      if (source === 'save') {
        const isNew = !!result && result.match.expenseId !== seen;
        if (isNew || partner) blocked.push(key);
        if (partner) blocked.push(partner);
      }
      if (result?.outcome === 'auto' && !decided) {
        nextAuto[key] = result.match;
        nextResolutions[key] = 'skip';
        dropped.add(key);
        skipped++;
        continue;
      }
      if (result?.outcome === 'auto') {
        const { captured: _captured, ...match } = result.match;
        nextMatches[key] = {
          ...match,
          kind: 'saved',
          flag: 'check',
          defaultSkip: false,
        };
      } else if (result) {
        nextMatches[key] = result.match;
        if (result.match.defaultSkip && !decided) {
          nextResolutions[key] = 'skip';
          dropped.add(key);
        }
      }
      if (result || partner) flagged++;
    }
    setChecks(nextChecks);
    setSavedMatches(nextMatches);
    setAutoMatches(nextAuto);
    setResolutions(nextResolutions);
    // The check's own untick is not the owner's, so the row can be ticked again.
    for (const key of dropped) autoTicked.current.delete(key);
    if (dropped.size)
      setSelection((current) => current.filter((key) => !dropped.has(key)));
    return { blocked: [...new Set(blocked)], skipped, flagged };
  }
  /** One read of saved expenses, then `applyCheck`. Returns null when the
   * result must be discarded or the read failed. */
  async function runCheck(targets: Target[], source: 'check' | 'save') {
    setChecking(targets.length);
    const { op, epoch } = begin('check');
    try {
      const range = historyRange(currentWindow(), period.to);
      const expenses = await readRange(range);
      if (!valid(op, epoch)) return null;
      const outcome = applyCheck(targets, expenses, source);
      setSavedRead({ expenses, range });
      setSavedLog(expenses);
      // A read that Save made stands in for an automatic one that failed.
      if (source === 'save')
        setCheckState((current) => (current === 'failed' ? 'done' : current));
      return { ...outcome, op, epoch };
    } catch {
      if (valid(op, epoch)) {
        if (source === 'check') setCheckState('failed');
        setMessage(
          'Expenses could not be checked. Try the duplicate check again before saving.'
        );
      }
      return null;
    } finally {
      // A discarded read must not leave the check looking as if it still runs.
      if (source === 'check' && operation.current === op && !valid(op, epoch))
        setCheckState('idle');
      finish(op);
    }
  }
  /** Checks every row that could still be saved, ticked or not. */
  async function compare() {
    const targets = liveTargets();
    if (!targets.length || running.current || !privacy.canReveal()) return;
    setCheckState('running');
    const outcome = await runCheck(targets, 'check');
    if (!outcome) return;
    setCheckState('done');
    // The action bar reports flagged rows live; a stored count goes stale.
    setMessage(
      outcome.skipped
        ? `${outcome.skipped} row${outcome.skipped === 1 ? '' : 's'} already saved and skipped. Undo any you want imported.`
        : outcome.flagged
          ? ''
          : 'No possible matches found in this read. Concurrent or overlapping imports can still duplicate purchases.'
    );
  }
  /** Rows the owner changed but has not ticked are matched again against the
   * expenses already read, so they can become ready without another read. */
  function rematchChanged() {
    if (running.current || !privacy.canReveal() || checkState !== 'done')
      return;
    if (!savedRead) return;
    const window = currentWindow();
    if (window.from < savedRead.range.from || window.to > savedRead.range.to)
      return;
    const targets = liveTargets().filter(
      ({ key, input }) => !selection.includes(key) && !isChecked(key, input)
    );
    if (targets.length) applyCheck(targets, savedRead.expenses, 'check');
  }
  /** Ticks each ready row once, and takes back its own tick from a row that
   * stops being ready. */
  function syncAutoTicks(isReady: (key: string) => boolean, tick: boolean) {
    if (running.current || !privacy.canReveal() || checkState !== 'done')
      return;
    const owned = (key: string) =>
      touched.has(key) || !!attemptsRef.current[key];
    const drop = new Set(
      selection.filter(
        (key) =>
          autoTicked.current.has(key) &&
          !owned(key) &&
          !held.has(key) &&
          !isReady(key)
      )
    );
    const add = !tick
      ? []
      : liveRows
          .filter(
            (row) =>
              !autoTicked.current.has(row.id) &&
              !owned(row.id) &&
              !selection.includes(row.id) &&
              resolutions[row.id] !== 'skip' &&
              isReady(row.id) &&
              isChecked(row.id, inputById.get(row.id) ?? null)
          )
          .slice(
            0,
            Math.max(0, IMPORT_SAVE_LIMIT - selection.length + drop.size)
          )
          .map((row) => row.id);
    if (!add.length && !drop.size) return;
    for (const key of drop) autoTicked.current.delete(key);
    for (const key of add) autoTicked.current.add(key);
    setSelection((current) => [
      ...current.filter((key) => !drop.has(key)),
      ...add.filter((key) => !current.includes(key)),
    ]);
  }
  /** A category chosen for a whole group is the owner's decision, so it ticks
   * the rows itself; a total that differs or a failed read cannot stop it. Rows
   * over the batch limit stay untouched for the automatic tick to pick up. */
  function acceptGroup(keys: string[]) {
    if (running.current || !privacy.canReveal()) return;
    for (const key of keys) autoTicked.current.delete(key);
    const add = liveRows
      .filter(
        (row) =>
          keys.includes(row.id) &&
          !selection.includes(row.id) &&
          !attemptsRef.current[row.id] &&
          resolutions[row.id] !== 'skip' &&
          !needsConfirmation(row) &&
          inputById.get(row.id)
      )
      .slice(0, Math.max(0, IMPORT_SAVE_LIMIT - selection.length))
      .map((row) => row.id);
    touch(...add, ...keys.filter((key) => selection.includes(key)));
    setSelection((current) => [
      ...current,
      ...add.filter((key) => !current.includes(key)),
    ]);
  }
  function cancelCheck() {
    if (activity !== 'check') return;
    operation.current++;
    running.current = false;
    setBusy(false);
    setActivity(null);
    // A cancelled automatic check must not start itself again.
    if (checkState === 'running') setCheckState('failed');
  }

  async function dispatch(batch: Array<[string, Attempt]>) {
    if (running.current || !privacy.canReveal()) return;
    const groups: Array<Array<[string, Attempt]>> = [];
    for (let offset = 0; offset < batch.length; ) {
      const group: Array<[string, Attempt]> = [];
      let bytes = 2;
      while (offset < batch.length && group.length < IMPORT_SAVE_GROUP_SIZE) {
        const next = batch[offset];
        const size =
          new TextEncoder().encode(JSON.stringify(next[1].input)).length + 1;
        if (group.length && bytes + size > IMPORT_SAVE_MAX_BYTES) break;
        group.push(next);
        bytes += size;
        offset++;
      }
      groups.push(group);
    }
    const { op, epoch } = begin('save');
    const keys = batch.map(([key]) => key);
    let confirmed = false;
    try {
      for (const [index, group] of groups.entries()) {
        if (!valid(op, epoch)) break;
        setRun({ keys, group: index + 1, groups: groups.length });
        const pendingAttempts = { ...attemptsRef.current };
        for (const [key, attempt] of group)
          pendingAttempts[key] = { ...attempt, status: 'pending' };
        updateAttempts(pendingAttempts);
        let results: ImportExpenseOutcome[] = [];
        try {
          results = await withImportDeadline(
            insertImportedExpenses(group.map(([, attempt]) => attempt.input))
          );
        } catch {
          // Timeout or transport failure never establishes rollback.
        }
        if (!valid(op, epoch)) {
          if (alive.current && operation.current === op) {
            const next = { ...attemptsRef.current };
            for (const [key, attempt] of group)
              next[key] = { ...attempt, status: 'unconfirmed' };
            updateAttempts(next);
          }
          break;
        }
        const next = { ...attemptsRef.current };
        let stopped = false;
        for (const [key, attempt] of group) {
          const matches = Array.isArray(results)
            ? results.filter((result) => result?.id === attempt.input.id)
            : [];
          const result = matches.length === 1 ? matches[0] : undefined;
          const status =
            result &&
            ['confirmed', 'not_saved', 'unconfirmed', 'conflict'].includes(
              result.status
            )
              ? result.status
              : 'unconfirmed';
          next[key] = { ...attempt, status, reason: result?.reason };
          if (status === 'confirmed') confirmed = true;
          if (status === 'unconfirmed' || status === 'conflict') stopped = true;
        }
        updateAttempts(next);
        if (stopped) {
          setMessage(
            'Import paused. Check saved expenses before continuing; do not start the same import again.'
          );
          break;
        }
        if (group.some(([key]) => next[key].status === 'not_saved')) {
          setMessage(notSavedMessage(group.map(([key]) => next[key].reason)));
          break;
        }
      }
    } finally {
      const current = alive.current && operation.current === op;
      finish(op);
      if (current && confirmed && valid(op, epoch)) {
        refresh();
        settle(attemptsRef.current);
      }
    }
  }

  async function save() {
    if (
      !ready ||
      awaitingAmend > 0 ||
      running.current ||
      !privacy.canReveal() ||
      Object.values(attemptsRef.current).some((attempt) =>
        ['pending', 'unconfirmed', 'conflict'].includes(attempt.status)
      )
    )
      return;
    setBlockedRowIds([]);
    const stale = entries.flatMap(({ row, input }) =>
      input && !isChecked(row.id, input) ? [{ key: row.id, input }] : []
    );
    if (stale.length) {
      const outcome = await runCheck(stale, 'save');
      if (!outcome || !valid(outcome.op, outcome.epoch)) return;
      if (outcome.blocked.length) {
        setHeld((current) => new Set([...current, ...outcome.blocked]));
        setBlockedRowIds(outcome.blocked);
        setMessage(
          'Nothing was saved. A changed row may already exist; compare it, then save again.'
        );
        return;
      }
    }
    const next = { ...attemptsRef.current };
    const batch: Array<[string, Attempt]> = [];
    for (const { row, input } of entries) {
      if (input && !next[row.id]) {
        next[row.id] = { input, status: 'not_started' };
        batch.push([row.id, next[row.id]]);
      }
    }
    updateAttempts(next);
    setSelection([]);
    await dispatch(batch);
  }
  async function check() {
    if (running.current || !privacy.canReveal()) return;
    const unconfirmed = Object.values(attemptsRef.current)
      .filter((attempt) => attempt.status === 'unconfirmed')
      .map((attempt) => attempt.input);
    if (!unconfirmed.length) return;
    const { op, epoch } = begin('verify');
    try {
      const saved = await readRange(
        duplicateWindow(
          unconfirmed.map((input) => input.date),
          period
        )
      );
      if (!valid(op, epoch)) return;
      const next = { ...attemptsRef.current };
      for (const key of Object.keys(next)) {
        if (next[key].status === 'unconfirmed')
          next[key] = {
            ...next[key],
            status: checkImportOutcome(next[key].input, saved),
          };
      }
      updateAttempts(next);
      if (Object.values(next).some((attempt) => attempt.status === 'confirmed'))
        refresh();
      setMessage(
        'Checked saved expenses. Missing records remain unconfirmed; retry could recreate an expense deleted elsewhere.'
      );
      settle(next);
    } catch {
      if (valid(op, epoch))
        setMessage(
          'Saved expenses could not be checked. Frozen submissions are retained.'
        );
    } finally {
      finish(op);
    }
  }
  function cancelRejected(key: string) {
    if (
      !privacy.canReveal() ||
      running.current ||
      attemptsRef.current[key]?.status !== 'not_saved'
    )
      return;
    const next = { ...attemptsRef.current };
    delete next[key];
    updateAttempts(next);
  }
  function allowDiscard() {
    if (running.current) return false;
    // Only unresolved saves risk a duplicate or lost outcome; selections do not.
    const values = Object.values(attemptsRef.current);
    if (
      values.every((attempt) =>
        ['confirmed', 'not_saved', 'not_started'].includes(attempt.status)
      )
    )
      return true;
    return window.confirm(
      'Close the import? Some saves are unconfirmed and may still complete. Their retry identities will be lost.'
    );
  }
  function reset() {
    operation.current++;
    running.current = false;
    ids.current.clear();
    updateAttempts({});
    setSelection([]);
    setRemoved(new Set());
    setConfirmed(new Set());
    setChecks({});
    setSavedMatches({});
    setAutoMatches({});
    setUndone(new Set());
    setSavedLog([]);
    setResolutions({});
    setMessage('');
    setBusy(false);
    setActivity(null);
    setRun(null);
    setComplete(false);
    setCheckState('idle');
    setSavedRead(null);
    setTouched(new Set());
    setHeld(new Set());
    setBlockedRowIds([]);
    autoTicked.current.clear();
    checkedOnce.current.clear();
  }
  const unresolved = Object.values(attempts).some((attempt) =>
    ['unconfirmed', 'conflict', 'pending'].includes(attempt.status)
  );
  useEffect(() => {
    if (!busy && !unresolved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy, unresolved]);
  const attempted = Object.keys(attempts);
  return {
    selection,
    attempts,
    busy,
    activity,
    message,
    checkState,
    savedRead: savedRead?.expenses ?? null,
    blockedRowIds,
    isTouched: (key: string) => touched.has(key),
    isHeld: (key: string) => held.has(key),
    rematchChanged,
    syncAutoTicks,
    acceptGroup,
    ready,
    reviewed,
    complete,
    checking,
    pendingCount: pending.length,
    recheck,
    awaitingAmend,
    duplicateCount: matched.length,
    kept: attempted.filter((key) => resolutions[key] === 'keep').length,
    skipped: Object.entries(resolutions).filter(
      ([key, choice]) => choice === 'skip' && !autoMatchedIds.has(key)
    ).length,
    autoMatched,
    isAutoMatched: (key: string) => autoMatchedIds.has(key),
    undoAutoMatch,
    unmatchedCaptures: findUnmatchedCaptures(
      savedLog,
      new Set([
        ...autoMatched.map(({ match }) => match.expenseId),
        ...Object.values(savedMatches).map((match) => match.expenseId),
      ]),
      period
    ),
    progress: run && {
      done: run.keys.filter(
        (key) =>
          attempts[key] &&
          !['pending', 'not_started'].includes(attempts[key].status)
      ).length,
      total: run.keys.length,
      group: run.group,
      groups: run.groups,
    },
    matchFor,
    resolutionFor: (key: string): DuplicateResolution | undefined =>
      resolutions[key],
    isStale: (key: string) => {
      const entry = entries.find(({ row }) => row.id === key);
      return !!entry && key in checks && !isChecked(key, entry.input);
    },
    toggle,
    remove,
    restore,
    isRemoved: (key: string) => removed.has(key),
    needsConfirmation,
    isConfirmed: (key: string) => confirmed.has(key),
    confirmRow,
    removedCount: removed.size,
    selectExpenses,
    clearSelection,
    resolve,
    inputFor,
    compare,
    cancelCheck,
    save,
    check,
    allowDiscard,
    cancelRejected,
    reset,
    dismissComplete: () => setComplete(false),
    locked: (key: string) => !!attemptsRef.current[key],
    total:
      entries.reduce((sum, { input }) => sum + (input?.cents ?? 0), 0) / 100,
    savedTotal:
      Object.values(attempts)
        .filter((attempt) => attempt.status === 'confirmed')
        .reduce((sum, attempt) => sum + attempt.input.cents, 0) / 100,
    retry: (key: string) => {
      const attempt = attemptsRef.current[key];
      if (attempt?.status === 'not_saved') void dispatch([[key, attempt]]);
    },
    continueBatch: () => {
      if (!unresolved)
        void dispatch(
          Object.entries(attemptsRef.current).filter(
            ([, attempt]) => attempt.status === 'not_started'
          )
        );
    },
    unresolved,
  };
}
