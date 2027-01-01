import type {
  PlannerSettingsData,
  ScenarioRecord,
  SnapshotData,
} from '@/features/assets';
import type { DividendData, EquityTradeData } from '@/features/equity';
import type { ExpenseData } from '@/features/expenses';
import type { MerchantRule } from '@/features/merchant-rules';
import type { SalaryData, TaxReliefData } from '@/features/salary';
import type { ProfileData } from '../types';

/** Envelope schema version. Bump when `ExportData` shape changes; a future
 *  import branches on this to migrate older backups. */
export const EXPORT_VERSION = 8;

/** A tax-relief row carrying its year (reliefs are stored per year). */
export type TaxReliefExport = TaxReliefData & { year: number };

export interface ExportData {
  profile: ProfileData | null;
  snapshots: SnapshotData[];
  expenses: ExpenseData[];
  salary: SalaryData[];
  taxReliefs: TaxReliefExport[];
  trades: EquityTradeData[];
  dividends: DividendData[];
  plannerSettings: PlannerSettingsData | null;
  scenarios: ScenarioRecord[];
  merchantRules: MerchantRule[];
  dismissedRuleTexts: string[];
  /** Absent means on, so only the opt-out is ever written. */
  builtInMerchants?: false;
}

export interface ExportEnvelope {
  version: number;
  app: 'fynfo';
  // ISO timestamp
  exportedAt: string;
  data: ExportData;
}

/** Wrap the decrypted domain data in the versioned export envelope. Pure. */
export function buildExportEnvelope(
  data: ExportData,
  exportedAt: string
): ExportEnvelope {
  return { version: EXPORT_VERSION, app: 'fynfo', exportedAt, data };
}
