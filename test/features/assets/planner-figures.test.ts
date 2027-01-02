import { describe, expect, it } from 'vitest';

import { latestSalaryRecord } from '@/features/assets/lib/planner-figures';
import type { IncomeLineType, SalaryData } from '@/features/salary';

function record(id: string, ...types: IncomeLineType[]): SalaryData {
  return { id, lines: types.map((type) => ({ type })) } as SalaryData;
}

describe('latestSalaryRecord', () => {
  it('picks the latest record that has a salary line', () => {
    const records = [
      record('2026-01', 'salary'),
      record('2026-02', 'bonus', 'salary'),
    ];
    expect(latestSalaryRecord(records)?.id).toBe('2026-02');
  });

  it('skips a later record without a salary line', () => {
    const records = [record('2026-01', 'salary'), record('2026-02', 'bonus')];
    expect(latestSalaryRecord(records)?.id).toBe('2026-01');
  });

  it('is undefined when no record has a salary line', () => {
    expect(latestSalaryRecord([])).toBeUndefined();
    expect(latestSalaryRecord([record('2026-01', 'bonus')])).toBeUndefined();
  });
});
