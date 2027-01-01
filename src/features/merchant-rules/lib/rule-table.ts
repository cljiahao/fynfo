import { EXPENSE_TYPE_LABELS, type ExpenseType } from '@/lib/expense-types';
import { MERCHANT_MATCH_MODE_LABELS } from '../constants';
import type { MerchantBank, MerchantRule } from '../types';
import { normalizeMerchant } from './matching';

export const RULE_SORT_KEYS = [
  'rule',
  'matches',
  'bank',
  'category',
  'status',
] as const;
export type RuleSortKey = (typeof RULE_SORT_KEYS)[number];
export type RuleSort = { key: RuleSortKey; direction: 'asc' | 'desc' };
export const DEFAULT_RULE_SORT: RuleSort = { key: 'rule', direction: 'asc' };

// `every` and `none` are the rules that name no bank or keep the current category.
export type RuleFilters = {
  query: string;
  bank: 'all' | 'every' | MerchantBank;
  category: 'all' | 'none' | ExpenseType;
  status: 'all' | 'active' | 'paused';
};
export const DEFAULT_RULE_FILTERS: RuleFilters = {
  query: '',
  bank: 'all',
  category: 'all',
  status: 'all',
};

export function ruleBankLabel(rule: MerchantRule): string {
  return rule.bank?.toUpperCase() ?? 'All banks';
}

export function ruleCategoryLabel(rule: MerchantRule): string {
  return rule.category
    ? EXPENSE_TYPE_LABELS[rule.category]
    : 'Keep current category';
}

/** The match type and the first two names, such as "Contains: steak, wagyu +2". */
export function ruleMatchesLabel(rule: MerchantRule): string {
  const more = rule.matchTexts.length - 2;
  return `${MERCHANT_MATCH_MODE_LABELS[rule.matchMode]}: ${rule.matchTexts.slice(0, 2).join(', ')}${more > 0 ? ` +${more}` : ''}`;
}

export function ruleStatusLabel(rule: MerchantRule): string {
  return rule.enabled ? 'Active' : 'Paused';
}

function matchesQuery(rule: MerchantRule, words: string[]): boolean {
  // A rule with no category has no label to find, so the placeholder stays out.
  const text = normalizeMerchant(
    [
      rule.label,
      MERCHANT_MATCH_MODE_LABELS[rule.matchMode],
      ...rule.matchTexts,
      rule.displayName ?? '',
      rule.category ? EXPENSE_TYPE_LABELS[rule.category] : '',
    ].join(' ')
  );
  return words.every((word) => text.includes(word));
}

export function filterRules(
  rules: MerchantRule[],
  { query, bank, category, status }: RuleFilters
): MerchantRule[] {
  const words = normalizeMerchant(query).split(' ').filter(Boolean);
  return rules.filter(
    (rule) =>
      (bank === 'all' || (rule.bank ?? 'every') === bank) &&
      (category === 'all' || (rule.category ?? 'none') === category) &&
      (status === 'all' || rule.enabled === (status === 'active')) &&
      matchesQuery(rule, words)
  );
}

const SORT_TEXT: Record<RuleSortKey, (rule: MerchantRule) => string> = {
  rule: (rule) => rule.label,
  matches: (rule) =>
    `${rule.matchTexts.join(', ')} ${MERCHANT_MATCH_MODE_LABELS[rule.matchMode]}`,
  bank: ruleBankLabel,
  category: ruleCategoryLabel,
  status: ruleStatusLabel,
};

/** Ties stay in rule-name order whichever way the chosen column runs. */
export function sortRules(
  rules: MerchantRule[],
  { key, direction }: RuleSort
): MerchantRule[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...rules].sort(
    (a, b) =>
      sign * SORT_TEXT[key](a).localeCompare(SORT_TEXT[key](b)) ||
      a.label.localeCompare(b.label)
  );
}
