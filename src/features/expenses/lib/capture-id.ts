import { createHmac } from 'crypto';

/**
 * Keyed by the DEK so a database reader cannot test guesses of
 * merchant/amount/card against the primary key. `card` stays in the input even
 * though it is no longer stored: dropping it would change the id of every
 * already-sent link and break re-open idempotency against existing rows.
 */
export function deriveCaptureId(
  dek: Buffer,
  parts: { amountCents: number; merchant: string; card: string; at: string }
): string {
  const minute = new Date(parts.at).toISOString().slice(0, 16);
  const key = [
    parts.amountCents,
    parts.merchant.trim().toLowerCase(),
    parts.card.trim().toLowerCase(),
    minute,
  ].join('|');
  const digest = createHmac('sha256', dek).update(key).digest('base64url');
  return `cap_${digest.slice(0, 32)}`;
}
