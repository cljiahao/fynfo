import { importedExpenseSchema } from '@/features/expenses/lib/import-expense';
import { savedImportMatches } from '@/features/import-review/lib/import-selection';
import { describe, expect, it } from 'vitest';

const base = {
  id: 'a3610806-7c64-4a2a-9a3d-1842d82c993d',
  date: '2026-10-01',
  type: 'groceries',
  description: 'Invented Market',
  cents: 1230,
  bank: 'uob',
  period: { from: '2026-10-01', to: '2026-10-31' },
  suggestedClassification: 'expense',
  classification: 'expense',
  source: [{ page: 1, line: 3, text: '01 OCT INVENTED MARKET SGD 12.30' }],
};
const legacySaved = {
  id: 'saved',
  date: '2026-10-01',
  type: 'groceries' as const,
  item: 'Invented Market',
  info: '',
  amount: 12.3,
  splitType: 'self' as const,
  splits: [],
};

describe('savedImportMatches kind comparison', () => {
  it('matches a legacy record without kind against an expense input', () => {
    const input = importedExpenseSchema.parse(base);
    expect(savedImportMatches([input], [legacySaved]).size).toBe(1);
  });

  it('does not match a legacy record against a transfer input', () => {
    const input = importedExpenseSchema.parse({
      ...base,
      suggestedClassification: 'transfer',
      classification: 'transfer',
    });
    expect(savedImportMatches([input], [legacySaved]).size).toBe(0);
  });
});
