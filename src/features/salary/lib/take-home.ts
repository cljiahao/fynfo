import { fromCents, toCents } from '@/lib/money';
import type { SalaryData } from '../types';
import { estimateRecordedCpf, type CpfEstimateOptions } from './cpf-estimate';

type TakeHomeRecord = Pick<
  SalaryData,
  'id' | 'salary' | 'bonus' | 'lines' | 'total'
>;

/** The year's estimate up to and including `month`, minus the same up to the month before. */
function cpfIncrement(
  records: readonly Omit<TakeHomeRecord, 'total'>[],
  month: string,
  options?: CpfEstimateOptions
): number | null {
  const year = Number(month.slice(0, 4));
  const yearRecords = records.filter(
    (r) => r.id.slice(0, 4) === month.slice(0, 4)
  );
  const upTo = estimateRecordedCpf(
    yearRecords.filter((r) => r.id <= month),
    year,
    options
  );
  const before = estimateRecordedCpf(
    yearRecords.filter((r) => r.id < month),
    year,
    options
  );
  return upTo === null || before === null ? null : upTo - before;
}

/**
 * Employee CPF attributable to `month`: the year's recorded estimate up to and including the
 * month, minus the same up to the month before, so the annual AW ceiling and per-employer OW
 * ceilings apply as they do for the whole year. Null when either estimate is unknown or the
 * difference is negative (a later month's wages lowered an earlier bonus's AW allowance).
 */
export function monthlyEmployeeCpf(
  records: readonly Omit<TakeHomeRecord, 'total'>[],
  month: string
): number | null {
  const increment = cpfIncrement(records, month);
  return increment !== null && increment >= 0 ? increment : null;
}

/**
 * Gross pay of the recorded month minus employee CPF; income tax is not deducted. Years past
 * the ceiling table use its newest entry, so a new year does not read as unrecorded.
 *
 * The estimate rounds down row by row, so once the annual ceiling trims earlier bonuses the
 * difference can fall a dollar below zero per trimmed row. That much is read as no CPF.
 */
export function monthlyTakeHome(
  records: readonly TakeHomeRecord[],
  month: string
): number | null {
  const record = records.find((r) => r.id === month);
  if (!record) return null;
  const increment = cpfIncrement(records, month, { useNewestCeiling: true });
  const bonusRows = records.filter(
    (r) => r.id.slice(0, 4) === month.slice(0, 4) && r.id < month && r.bonus > 0
  ).length;
  if (increment === null || increment < -bonusRows) return null;
  const cpf = Math.max(increment, 0);
  return fromCents(toCents(record.total) - toCents(cpf));
}
