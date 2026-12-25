import type { NeedsYouRow } from '../hooks/use-import-readiness';
import type { MerchantGroup, StatementCandidate } from '../types';
import { groupByMerchant } from './merchant-groups';
import { merchantKey } from './merchant-key';

export type ReviewLayout = 'pending' | 'grouped' | 'flat';

/** Where a card was when it took focus. It stays there until focus leaves, so
 * it never moves while the owner is working in it. */
export interface HeldCard {
  rowId: string;
  layout: ReviewLayout;
  section: 'needs' | 'ready' | 'flat';
  readiness: NeedsYouRow['readiness'] | null;
  groupKey: string | null;
}

export type NeedsItem =
  | { kind: 'group'; group: MerchantGroup }
  | {
      kind: 'row';
      rowId: string;
      /** Null for a removed line, which only offers Restore. */
      readiness: NeedsYouRow['readiness'] | null;
    };

export function groupKeyOf(
  row: StatementCandidate,
  readiness: NeedsYouRow['readiness'] | null
): string | null {
  return readiness?.categoryOnly ? merchantKey(row.description) : null;
}

/** Merchant groups, single cards and removed lines in statement order; a group
 * sits where its first line is. */
export function buildNeedsItems(
  rows: StatementCandidate[],
  needsYou: NeedsYouRow[],
  held: readonly HeldCard[],
  removedStubs: ReadonlySet<string>
): NeedsItem[] {
  const open = new Map(needsYou.map((entry) => [entry.row.id, entry]));
  // A card held in a list of every line says nothing about these sections.
  const entries = rows.flatMap((row) => {
    const card = held.find((entry) => entry.rowId === row.id);
    if (card && card.section !== 'flat')
      return card.section === 'needs' && card.readiness
        ? [{ row, readiness: card.readiness, key: card.groupKey }]
        : [];
    const readiness = open.get(row.id)?.readiness;
    return readiness
      ? [{ row, readiness, key: groupKeyOf(row, readiness) }]
      : [];
  });
  const keys = new Map(entries.map((entry) => [entry.row.id, entry.key]));
  const groups = new Map(
    groupByMerchant(
      entries.filter((entry) => entry.key !== null),
      (row) => keys.get(row.id) ?? row.id
    ).map((group) => [group.rowIds[0], group])
  );
  const byId = new Map(entries.map((entry) => [entry.row.id, entry]));
  return rows.flatMap((row): NeedsItem[] => {
    if (removedStubs.has(row.id))
      return [{ kind: 'row', rowId: row.id, readiness: null }];
    const entry = byId.get(row.id);
    if (!entry) return [];
    if (entry.key === null)
      return [{ kind: 'row', rowId: row.id, readiness: entry.readiness }];
    const group = groups.get(row.id);
    return group ? [{ kind: 'group', group }] : [];
  });
}

export function itemRowIds(item: NeedsItem): string[] {
  return item.kind === 'group' ? item.group.rowIds : [item.rowId];
}
