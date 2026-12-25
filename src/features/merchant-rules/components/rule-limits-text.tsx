import { MERCHANT_RULE_LIMITS } from '../constants';

export function RuleLimitsText() {
  return (
    <p>
      Up to {MERCHANT_RULE_LIMITS.rules} rules; text fields allow 256 characters
      and the rulebook allows 128 KiB. Exact matches take precedence.
      Conflicting suggestions require your choice.
    </p>
  );
}
