import { deriveSgxCode } from '@/features/equity';

export interface PublishedHolding {
  ticker: string;
  market: 'SG' | 'US';
  shares: number;
}

/**
 * Callers build Yahoo symbols from the published ticker, so SG holdings go out as SGX codes
 * rather than display names. Trades saved under a name and under its code collapse to one
 * entry, since both would otherwise publish the same symbol twice.
 */
export function toPublishedHoldings(
  holdings: readonly PublishedHolding[]
): PublishedHolding[] {
  const merged = new Map<string, PublishedHolding>();
  for (const { ticker, market, shares } of holdings) {
    const out = market === 'SG' ? deriveSgxCode(ticker) : ticker;
    const key = `${market}:${out}`;
    const existing = merged.get(key);
    if (existing) existing.shares += shares;
    else merged.set(key, { ticker: out, market, shares });
  }
  return [...merged.values()];
}
