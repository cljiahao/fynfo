export { getAllTaxReliefs } from './actions/relief-actions';
export { getSalaryRecords } from './actions/salary-actions';
export * from './components';
export * from './hooks';
export { estimateRecordedCpf } from './lib/cpf-estimate';
export {
  recurringByEmployer,
  summarizeMonth,
  trailingTwelveMonths,
} from './lib/income-aggregates';
export { monthlyEmployeeCpf, monthlyTakeHome } from './lib/take-home';
export {
  calculateMonthlyCpf,
  calculateMonthlyCpfForPlanning,
  calculateTax,
  calculateTaxSummary,
  type TaxSummary,
} from './lib/tax-cpf';
export type {
  IncomeLine,
  IncomeLineType,
  SalaryData,
  SalaryMonth,
  TaxReliefData,
} from './types';

export {
  NON_RESIDENT_RATE,
  PERSONAL_RELIEF_CAP,
  RELIEF_CATALOG,
  SALARY_KEY,
} from './constants';
