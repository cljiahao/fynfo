import { estimateRecordedCpf } from '@/features/salary/lib/cpf-estimate';
import {
  monthlyEmployeeCpf,
  monthlyTakeHome,
} from '@/features/salary/lib/take-home';
import { describe, expect, it } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

describe('monthlyTakeHome', () => {
  it('is gross pay less employee CPF, bonus included', () => {
    expect(monthlyTakeHome([salaryRow('2026-03', 5000, 0)], '2026-03')).toBe(
      4000
    );
    expect(monthlyTakeHome([salaryRow('2026-03', 5000, 2000)], '2026-03')).toBe(
      5600
    );
  });

  it('is unknown for a month without a record or before the CPF table', () => {
    const records = [salaryRow('2022-03', 5000, 0)];
    expect(monthlyTakeHome(records, '2022-04')).toBeNull();
    expect(monthlyTakeHome(records, '2022-03')).toBeNull();
  });

  it('caps 2027 ordinary wages at S$8,000', () => {
    const records = [salaryRow('2027-01', 9000, 0)];
    expect(monthlyEmployeeCpf(records, '2027-01')).toBe(1600);
  });

  it('uses the newest ceiling for later years, which the plain estimate does not', () => {
    const records = [salaryRow('2028-01', 9000, 0)];
    expect(monthlyTakeHome(records, '2028-01')).toBe(7400);
    expect(estimateRecordedCpf(records, 2028)).toBeNull();
    expect(monthlyEmployeeCpf(records, '2028-01')).toBeNull();
  });
});

describe('monthlyTakeHome once the Additional Wage ceiling binds', () => {
  // Each month's floor can take a dollar more off the bonus than the new month adds.
  const year = (december: number) =>
    Array.from({ length: 12 }, (_, i) =>
      salaryRow(
        `2026-${String(i + 1).padStart(2, '0')}`,
        i === 11 ? december : 6001,
        i === 0 ? 60000 : 0
      )
    );

  it('reads a rounding-sized negative as no CPF, without changing the published figure', () => {
    expect(monthlyTakeHome(year(6001), '2026-12')).toBe(6001);
    expect(monthlyEmployeeCpf(year(6001), '2026-12')).toBeNull();
  });

  it('stays unknown when the difference is more than rounding', () => {
    // A month under the CPF threshold adds nothing but still trims the bonus.
    expect(monthlyTakeHome(year(500), '2026-12')).toBeNull();
  });
});
