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

  it('uses the newest ceiling for later years, which the plain estimate does not', () => {
    const records = [salaryRow('2027-01', 9000, 0)];
    expect(monthlyTakeHome(records, '2027-01')).toBe(7400);
    expect(estimateRecordedCpf(records, 2027)).toBeNull();
    expect(monthlyEmployeeCpf(records, '2027-01')).toBeNull();
  });
});
