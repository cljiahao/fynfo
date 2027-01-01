import { MERCHANT_RULE_LIMITS } from '../constants';
import type {
  MerchantRule,
  MerchantRulebookPayload,
  MerchantRuleV1,
  StoredRulebookPayload,
} from '../types';

export function upgradeRuleV1({
  id,
  label,
  enabled,
  matchMode,
  matchText,
  bank,
  displayName,
  category,
}: MerchantRuleV1): MerchantRule {
  return {
    id,
    label,
    enabled,
    // Version 1 `starts` matches anywhere in the name, which is `contains`.
    matchMode: matchMode === 'starts' ? 'contains' : matchMode,
    matchTexts: [matchText],
    bank,
    displayName,
    category,
  };
}

/** The stored payload in the shape used in memory. */
export function upgradeRulebook(
  stored: StoredRulebookPayload
): MerchantRulebookPayload {
  const { requestId } = stored;
  if (stored.schemaVersion === 1)
    return {
      schemaVersion: 2,
      requestId,
      rules: stored.rules.map(upgradeRuleV1),
      dismissed: [],
    };
  return {
    schemaVersion: 2,
    requestId,
    rules: stored.rules,
    dismissed: stored.dismissed,
    // Absent means on, so only the opt-out is carried.
    ...(stored.builtInMerchants === false ? { builtInMerchants: false } : {}),
  };
}

/** A generated rule name, cut to the limit without leaving half a character. */
export function ruleLabel(label: string): string {
  return label
    .slice(0, MERCHANT_RULE_LIMITS.text)
    .replace(/[\uD800-\uDBFF]$/, '');
}

export function dismissedRuleLabel(text: string): string {
  return ruleLabel(`Dismissed: ${text}`);
}

function isDismissalRow(rule: MerchantRule): boolean {
  return (
    !rule.enabled &&
    rule.matchMode === 'contains' &&
    rule.bank === null &&
    rule.displayName === null &&
    rule.matchTexts.length === 1 &&
    rule.label === dismissedRuleLabel(rule.matchTexts[0])
  );
}

/**
 * Turns the disabled rows that Dismiss saved into dismissals. Rows past the
 * limit stay rules, because a dropped one would be suggested again.
 */
export function moveDismissedRules(
  payload: MerchantRulebookPayload
): MerchantRulebookPayload {
  const dismissed = new Set(payload.dismissed);
  const rules = payload.rules.filter((rule) => {
    if (!isDismissalRow(rule)) return true;
    const text = rule.matchTexts[0];
    if (
      !dismissed.has(text) &&
      dismissed.size >= MERCHANT_RULE_LIMITS.dismissed
    )
      return true;
    dismissed.add(text);
    return false;
  });
  return { ...payload, rules, dismissed: [...dismissed] };
}

/** What the app works with after reading a stored or restored rulebook. */
export function toCurrentRulebook(
  stored: StoredRulebookPayload
): MerchantRulebookPayload {
  return moveDismissedRules(upgradeRulebook(stored));
}
