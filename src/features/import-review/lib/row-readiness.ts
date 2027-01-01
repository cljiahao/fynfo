import type { ExpenseType } from '@/features/expenses';
import type { MerchantMatch } from '@/features/merchant-rules';
import {
  NEEDS_YOU_REASON_LABELS,
  STATEMENT_DUPLICATE_ISSUE,
} from '../constants';
import type {
  CategoryHistoryResult,
  DuplicateMatch,
  NeedsYouReason,
  RowReadiness,
  StatementCandidate,
  StatementPeriod,
} from '../types';
import {
  isScanVerified,
  type StatementReconciliation,
} from './statement-guards';
import { getStatementReview } from './statement-parser';

function needsYou(
  reason: Exclude<NeedsYouReason, 'invalid'>,
  suggestedCategory: ExpenseType | null = null
): RowReadiness {
  return {
    status: 'needs-you',
    reason,
    message: NEEDS_YOU_REASON_LABELS[reason],
    categoryOnly: reason === 'new-merchant' || reason === 'mixed-history',
    suggestedCategory,
  };
}

/** Whether a line is safe to tick without the owner looking at it. The checks
 * run in a fixed order and only the first failure is reported, so a category
 * reason means nothing else is open. A total that differs somewhere else on the
 * statement is not a property of the line; see `allowsAutomaticTicks`. */
export function getRowReadiness({
  row,
  period,
  duplicate,
  rule,
  history,
  builtIn,
  reconciliation,
  confirmed = false,
}: {
  row: StatementCandidate;
  period: StatementPeriod;
  duplicate: DuplicateMatch | null;
  rule: MerchantMatch;
  history: CategoryHistoryResult;
  /** The built-in merchant list's category, absent when the list is not used. */
  builtIn?: ExpenseType;
  reconciliation: StatementReconciliation;
  /** The owner compared this scanned line with the statement image. */
  confirmed?: boolean;
}): RowReadiness {
  if (row.classification !== 'expense' || row.sourceCredit || row.isSummary)
    return needsYou('not-purchase');
  // The parser's in-statement flag is never cleared by edits, so the current
  // duplicate match decides that instead.
  const { issues } = getStatementReview(
    {
      ...row,
      issues: row.issues.filter((issue) => issue !== STATEMENT_DUPLICATE_ISSUE),
    },
    period
  );
  if (issues.length)
    return {
      status: 'needs-you',
      reason: 'invalid',
      message: issues[0],
      categoryOnly: false,
      suggestedCategory: null,
    };
  if (!confirmed && !isScanVerified(row, reconciliation))
    return needsYou('scanned');
  if (duplicate) return needsYou('duplicate');
  // A hand-set category is the owner's answer to two rules that disagree.
  if (row.manualMerchant.category)
    return { status: 'ready', category: row.category as ExpenseType };
  if (rule.status === 'conflict') return needsYou('rule-conflict');
  if (rule.status === 'suggestion' && rule.suggestion.category !== null)
    return { status: 'ready', category: rule.suggestion.category };
  if (history.status === 'known')
    return { status: 'ready', category: history.category };
  if (history.status === 'mixed')
    return needsYou('mixed-history', history.category);
  return builtIn
    ? { status: 'ready', category: builtIn }
    : needsYou('new-merchant');
}
