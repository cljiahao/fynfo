'use client';

import { IMPORT_SAVE_LIMIT, type ExpenseType } from '@/features/expenses';
import {
  builtInCategory,
  matchMerchantRules,
  type useMerchantRulebook,
} from '@/features/merchant-rules';
import { useAmountVisibility } from '@/features/privacy';
import { useEffect, useMemo } from 'react';
import { createCategoryHistory } from '../lib/category-history';
import { groupByMerchant } from '../lib/merchant-groups';
import { applyRulesToStatement } from '../lib/merchant-rules';
import { getRowReadiness } from '../lib/row-readiness';
import {
  allowsAutomaticTicks,
  reconcileStatement,
} from '../lib/statement-guards';
import type {
  RowReadiness,
  StatementBank,
  StatementCandidate,
  StatementPeriod,
  StatementTotalBlock,
} from '../types';
import { useStatementSave } from './use-statement-save';

interface ImportReadinessOptions {
  rows: StatementCandidate[];
  setRows: (
    update: (current: StatementCandidate[]) => StatementCandidate[]
  ) => void;
  bank: StatementBank;
  period: StatementPeriod;
  totalBlocks: StatementTotalBlock[];
  rulebook: Pick<
    ReturnType<typeof useMerchantRulebook>,
    'stage' | 'rules' | 'book'
  >;
}

export interface NeedsYouRow {
  row: StatementCandidate;
  readiness: Extract<RowReadiness, { status: 'needs-you' }>;
}

/** Runs the duplicate check, applies rule, history and built-in list categories
 * and ticks the safe rows, on top of the selection and saving state. */
export function useImportReadiness({
  rows,
  setRows,
  bank,
  period,
  totalBlocks,
  rulebook,
}: ImportReadinessOptions) {
  const { hidden, canReveal } = useAmountVisibility();
  const save = useStatementSave(rows, bank, period);
  const { savedRead } = save;
  const history = useMemo(
    () => (savedRead ? createCategoryHistory(savedRead, period.to) : null),
    [savedRead, period.to]
  );
  const totalCheck = reconcileStatement(rows, totalBlocks);
  // While rules are being saved the rulebook lists none, so nothing is judged.
  const rulesReady = rulebook.stage === 'ready';
  const rulesSettled = rulesReady || rulebook.stage === 'error';
  // An unread rulebook hides the switch, and unread history could contradict the
  // owner. No rulebook record means the list is on.
  const listOn =
    rulesReady &&
    rulebook.book?.payload.builtInMerchants !== false &&
    history !== null;
  // A long statement makes the lookup too slow to repeat on every render.
  const listed = useMemo(
    () =>
      new Map(
        listOn
          ? rows.map(({ originalDescription }) => [
              originalDescription,
              builtInCategory(originalDescription),
            ])
          : []
      ),
    [rows, listOn]
  );
  const liveRows = rows.filter(
    (row) => !row.isSummary && !save.isRemoved(row.id)
  );
  const readiness = new Map<string, RowReadiness>();
  // A rule, history or list category holds for a row flagged for another reason too,
  // so ticking it by hand does not save it under the import default.
  const known = new Map<string, ExpenseType>();
  for (const row of liveRows) {
    const rule = matchMerchantRules(
      row.originalDescription,
      bank,
      rulebook.rules
    );
    const past = history ? history(row) : ({ status: 'none' } as const);
    const builtIn = listed.get(row.originalDescription);
    readiness.set(
      row.id,
      getRowReadiness({
        row,
        period,
        duplicate: save.matchFor(row.id),
        rule,
        history: past,
        builtIn,
        reconciliation: totalCheck,
        confirmed: save.isConfirmed(row.id),
      })
    );
    const category =
      rule.status === 'conflict'
        ? null
        : ((rule.status === 'suggestion' ? rule.suggestion.category : null) ??
          (past.status === 'known' ? past.category : null) ??
          (past.status === 'none' ? builtIn : null));
    if (category) known.set(row.id, category);
  }

  /** A row nothing knows a category for goes back to the import default, so
   * none is carried over from an earlier description. */
  function categorised(row: StatementCandidate): StatementCandidate {
    const state = readiness.get(row.id);
    if (!state || row.manualMerchant.category || save.locked(row.id))
      return row;
    const category =
      state.status === 'ready'
        ? state.category
        : row.classification === 'expense'
          ? (known.get(row.id) ?? 'other')
          : state.categoryOnly
            ? 'other'
            : row.category;
    return category === row.category ? row : { ...row, category };
  }

  useEffect(() => {
    if (hidden || !canReveal() || save.busy || !rows.length) return;
    if (rulesReady) {
      const ruled = applyRulesToStatement(
        rows,
        bank,
        rulebook.rules,
        save.locked
      );
      // The check reads descriptions, so it waits for the rules to land.
      if (ruled !== rows) {
        setRows(() => ruled);
        return;
      }
    }
    if (!rulesSettled) return;
    if (save.checkState === 'idle') {
      void save.compare();
      return;
    }
    if (save.checkState !== 'done') return;
    if (rows.some((row) => categorised(row) !== row)) {
      setRows((current) => current.map(categorised));
      return;
    }
    save.rematchChanged();
    save.syncAutoTicks(
      (key) => readiness.get(key)?.status === 'ready',
      allowsAutomaticTicks(totalCheck)
    );
  });

  const open = liveRows.filter((row) => !save.locked(row.id));
  const ticked = new Set(save.selection);
  const decided = (key: string) =>
    !save.isHeld(key) &&
    save.resolutionFor(key) !== 'amend' &&
    save.isTouched(key) &&
    (save.resolutionFor(key) === 'skip' || ticked.has(key));
  const needsYou: NeedsYouRow[] = open.flatMap((row) => {
    const state = readiness.get(row.id);
    return state?.status === 'needs-you' &&
      (row.classification === 'expense' || row.classification === 'unknown') &&
      !save.isAutoMatched(row.id) &&
      !decided(row.id)
      ? [{ row, readiness: state }]
      : [];
  });
  const needsYouIds = new Set(needsYou.map(({ row }) => row.id));
  const readyRows = open.filter(
    (row) =>
      !needsYouIds.has(row.id) &&
      !save.isAutoMatched(row.id) &&
      save.resolutionFor(row.id) !== 'skip' &&
      (ticked.has(row.id) || readiness.get(row.id)?.status === 'ready')
  );

  function decideGroup(rowIds: string[], category: ExpenseType) {
    if (hidden || !canReveal() || save.busy) return;
    const targets = open
      .filter((row) => rowIds.includes(row.id) && !row.manualMerchant.category)
      .map((row) => row.id);
    setRows((current) =>
      current.map((row) =>
        targets.includes(row.id)
          ? {
              ...row,
              category,
              manualMerchant: { ...row.manualMerchant, category: true },
            }
          : row
      )
    );
    save.acceptGroup(targets);
  }

  const tickedReady = readyRows.filter((row) => ticked.has(row.id));

  return {
    ...save,
    readiness: readiness as ReadonlyMap<string, RowReadiness>,
    needsYou,
    groups: groupByMerchant(needsYou),
    readyRows,
    /** Ticked rows only, matching what Save sends. */
    readyCount: tickedReady.length,
    readyTotal:
      tickedReady.reduce(
        (sum, row) => sum + (save.inputFor(row)?.cents ?? 0),
        0
      ) / 100,
    /** Ready rows left unticked because the batch is full. */
    leftOut:
      ticked.size < IMPORT_SAVE_LIMIT
        ? 0
        : readyRows.filter(
            (row) => !ticked.has(row.id) && !save.isTouched(row.id)
          ).length,
    retryCheck: () => void save.compare(),
    totalCheck,
    decideGroup,
  };
}
