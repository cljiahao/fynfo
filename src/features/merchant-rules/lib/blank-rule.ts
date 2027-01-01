import type { MerchantRule } from '../types';

/** What the form holds beyond the rule itself; it is not saved as is. */
export type RuleDraft = MerchantRule & {
  /** Typed into the names box but not yet added. */
  pendingText?: string;
};

export function createBlankRule(): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: '',
    enabled: true,
    matchMode: 'contains',
    matchTexts: [],
    bank: null,
    displayName: null,
    category: 'other',
  };
}

/** A saved rule as the form opens it: the retired match types are not offered. */
export function forEditing(rule: MerchantRule): MerchantRule {
  const matchMode =
    rule.matchMode === 'exact'
      ? 'name_start'
      : rule.matchMode === 'phrase'
        ? 'contains'
        : rule.matchMode;
  return { ...rule, matchMode };
}

function sameFields(draft: RuleDraft, other: MerchantRule) {
  return (
    !draft.pendingText &&
    (Object.keys(other) as Array<keyof MerchantRule>).every(
      (key) =>
        key === 'id' ||
        (key === 'matchTexts'
          ? JSON.stringify(draft.matchTexts) ===
            JSON.stringify(other.matchTexts)
          : draft[key] === other[key])
    )
  );
}

/**
 * True for a new rule nothing was entered into, so dropping it loses nothing.
 * A saved rule emptied out is an edit, not a blank rule.
 */
export function isBlankNewRule(draft: RuleDraft, saved: MerchantRule[]) {
  if (saved.some((rule) => rule.id === draft.id)) return false;
  return sameFields(draft, createBlankRule());
}

/**
 * True when closing the form loses nothing the owner did. `prefill` is what a
 * form filled in for the owner opened with.
 */
export function isUntouchedDraft(
  draft: RuleDraft,
  saved: MerchantRule[],
  prefill?: MerchantRule
) {
  const stored = saved.find((rule) => rule.id === draft.id);
  if (stored) return sameFields(draft, forEditing(stored));
  return prefill?.id === draft.id
    ? sameFields(draft, prefill)
    : isBlankNewRule(draft, saved);
}
