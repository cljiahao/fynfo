import {
  cardLabelsForBank,
  resolveCardLabel,
  type CardMapEntry,
} from '@/features/expenses';
import type { StatementBank, StatementBankChoice } from '../types';

export interface CardSelection {
  labels: string[];
  label: string | null;
}

/**
 * Card labels on offer and the one that applies to this import. Under
 * Auto-detect the pick only counts once a bank has resolved and owns the
 * label, so a label chosen for one bank never carries over to another.
 */
export function selectCardLabel(
  cardMap: readonly CardMapEntry[],
  bankChoice: StatementBankChoice,
  resolvedBank: StatementBank | null,
  cardChoice: string | null
): CardSelection {
  if (bankChoice !== 'auto')
    return {
      labels: cardLabelsForBank(cardMap, bankChoice),
      label: resolveCardLabel(cardMap, bankChoice, cardChoice),
    };
  const labels = [...new Set(cardMap.map((entry) => entry.cardLabel))];
  const label =
    cardChoice &&
    labels.includes(cardChoice) &&
    (!resolvedBank ||
      cardLabelsForBank(cardMap, resolvedBank).includes(cardChoice))
      ? cardChoice
      : null;
  return { labels, label };
}
