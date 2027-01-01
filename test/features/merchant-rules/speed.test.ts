import { matchMerchantRules } from '@/features/merchant-rules/lib/matching';
import {
  suggestRules,
  type SuggestionExpense,
} from '@/features/merchant-rules/lib/suggest-rules';
import type { MerchantRule } from '@/features/merchant-rules/types';
import { expect, it } from 'vitest';

const rules = (count: number): MerchantRule[] =>
  Array.from({ length: count }, (_, i) => ({
    id: crypto.randomUUID(),
    label: `Rule ${i}`,
    enabled: i % 4 !== 0,
    matchMode: (['exact', 'name_start', 'phrase', 'contains'] as const)[i % 4],
    matchTexts: [`stall ${i}`, `stall ${i} north`, `kedai ${i}`],
    bank: null,
    displayName: null,
    category: 'groceries',
  }));

// Loose ceilings, because shared test runners are slow and unsteady.
it('suggests from 5,000 expenses within the ceiling', () => {
  const expenses: SuggestionExpense[] = Array.from(
    { length: 5000 },
    (_, i) => ({
      item: `${i % 5 ? '' : 'NETS '}${['tian', 'kim', 'ah', 'lee'][i % 4]}${i % 900} corner hawker #${i}`,
      date: '2026-10-01',
      type: 'groceries',
    })
  );
  const saved = rules(500);
  const dismissed = Array.from({ length: 300 }, (_, i) => `turned down ${i}`);
  const start = performance.now();
  const result = suggestRules(expenses, saved, '2026-10-02', dismissed);
  const elapsed = performance.now() - start;
  process.stdout.write(`suggestions: ${Math.round(elapsed)} ms\n`);
  expect(result).toHaveLength(3);
  expect(elapsed).toBeLessThan(3000);
});

it('matches 500 statement rows against 500 rules', () => {
  const saved = rules(500);
  const rows = Array.from(
    { length: 500 },
    (_, i) => `NETS QR STALL ${i} NORTH SINGAPORE SG ${i * 7}`
  );
  const start = performance.now();
  const found = rows.filter(
    (row) => matchMerchantRules(row, 'uob', saved).status !== 'none'
  );
  const elapsed = performance.now() - start;
  process.stdout.write(`statement rows: ${Math.round(elapsed)} ms\n`);
  expect(found.length).toBeGreaterThan(300);
  expect(elapsed).toBeLessThan(200);
});
