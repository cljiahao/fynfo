import { MERCHANT_RULE_LIMITS } from '../constants';

export function RuleLimitsText() {
  return (
    <p>
      You can save up to {MERCHANT_RULE_LIMITS.rules} rules, each with up to{' '}
      {MERCHANT_RULE_LIMITS.names} names. Very long names can fill the space
      sooner. When rules disagree, Starts with beats Contains, then the longer
      name wins. If they are equally long, you choose. Older Exact rules still
      come first.
    </p>
  );
}
