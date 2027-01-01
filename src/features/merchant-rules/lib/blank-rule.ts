import type { MerchantRule } from '../types';

export function createBlankRule(): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: '',
    enabled: true,
    matchMode: 'exact',
    matchTexts: [''],
    bank: null,
    displayName: null,
    category: 'other',
  };
}

/**
 * True for a new rule nothing was entered into, so dropping it loses nothing.
 * A saved rule emptied out is an edit, not a blank rule.
 */
export function isBlankNewRule(draft: MerchantRule, saved: MerchantRule[]) {
  if (saved.some((rule) => rule.id === draft.id)) return false;
  const blank = createBlankRule();
  return (Object.keys(blank) as Array<keyof MerchantRule>).every(
    (key) =>
      key === 'id' ||
      (key === 'matchTexts'
        ? draft.matchTexts.join('\n') === blank.matchTexts.join('\n')
        : draft[key] === blank[key])
  );
}
