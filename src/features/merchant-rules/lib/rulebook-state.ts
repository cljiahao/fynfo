import type { MerchantRulebook, SaveRulebookInput } from '../types';
import { toCurrentRulebook } from './upgrade-rulebook';

export function checkRulebookSave(
  input: SaveRulebookInput,
  current: MerchantRulebook | null
): 'saved' | 'unconfirmed' | 'conflict' {
  if (!current) return 'unconfirmed';
  if (current.id !== input.id) return 'conflict';
  if (current.revision === input.expectedRevision) return 'unconfirmed';
  return current.revision ===
    String(BigInt(input.expectedRevision) + BigInt(1)) &&
    current.version === 2 &&
    // A read moves generated rows into the dismissals, so both sides are moved.
    JSON.stringify(toCurrentRulebook(current.payload)) ===
      JSON.stringify(toCurrentRulebook(input.payload))
    ? 'saved'
    : 'conflict';
}
