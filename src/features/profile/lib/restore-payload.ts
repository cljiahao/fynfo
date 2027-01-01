import {
  MERCHANT_RULE_LIMITS,
  merchantRulebookV2PayloadSchema,
  toCurrentRulebook,
  type MerchantRulebookPayload,
} from '@/features/merchant-rules';
import type { ExportEnvelopeParsed } from './export-validation';

export interface RestorePayloadCounts {
  snapshots: number;
  expenses: number;
  salary: number;
  taxReliefs: number;
  trades: number;
  dividends: number;
  scenarios: number;
  merchantRules: number;
}

export interface RestorePayloadResult {
  payload: Record<string, unknown>;
  counts: RestorePayloadCounts;
}

interface Dependencies {
  encrypt: (plain: string) => string;
  newId: () => string;
}

// Mirrors the per-RPC ciphertext caps so an oversized book fails before the
// database call rather than as an opaque constraint error.
const SCENARIO_CIPHERTEXT_MAX = 32_768;

export class RestorePayloadError extends Error {}

function seal(
  encrypt: (plain: string) => string,
  value: unknown,
  max: number
): string {
  const ciphertext = encrypt(JSON.stringify(value));
  if (new TextEncoder().encode(ciphertext).length > max)
    throw new RestorePayloadError('too-large');
  return ciphertext;
}

/** Null when the file holds nothing a rulebook would keep. */
function merchantBook(
  envelope: ExportEnvelopeParsed,
  requestId: () => string
): MerchantRulebookPayload | null {
  if (envelope.version === 8) {
    const { merchantRules, dismissedRuleTexts, builtInMerchants } =
      envelope.data;
    if (
      merchantRules.length === 0 &&
      dismissedRuleTexts.length === 0 &&
      builtInMerchants !== false
    )
      return null;
    return {
      schemaVersion: 2,
      requestId: requestId(),
      rules: merchantRules,
      dismissed: dismissedRuleTexts,
      ...(builtInMerchants === false ? { builtInMerchants } : {}),
    };
  }
  const rules =
    'merchantRules' in envelope.data ? envelope.data.merchantRules : [];
  return rules.length > 0
    ? toCurrentRulebook({ schemaVersion: 1, requestId: requestId(), rules })
    : null;
}

function sealMerchantBook(
  encrypt: (plain: string) => string,
  book: MerchantRulebookPayload
): string {
  if (!merchantRulebookV2PayloadSchema.safeParse(book).success)
    throw new RestorePayloadError('too-large');
  return seal(encrypt, book, MERCHANT_RULE_LIMITS.ciphertextBytes);
}

/** Turns a validated export into the encrypted row payload that
 * `restore_personal_data` inserts. Pure: keys and ids come from `deps`. */
export function buildRestorePayload(
  envelope: ExportEnvelopeParsed,
  { encrypt, newId }: Dependencies
): RestorePayloadResult {
  const { data } = envelope;
  const dividends = 'dividends' in data ? data.dividends : [];
  const scenarios = 'scenarios' in data ? data.scenarios : [];
  const merchantRules = 'merchantRules' in data ? data.merchantRules : [];
  const book = merchantBook(envelope, newId);
  const num = (value: number) => encrypt(String(value));

  const payload = {
    profile: data.profile
      ? {
          birth_year: data.profile.birthYear,
          is_nsman: data.profile.isNsman,
          residency_status: data.profile.residencyStatus,
        }
      : null,
    planner: data.plannerSettings
      ? {
          emergency_months: data.plannerSettings.emergencyMonths,
          war_chest_months: data.plannerSettings.warChestMonths,
          tithe_enabled: data.plannerSettings.titheEnabled,
          tithe_pct: data.plannerSettings.tithePct,
          allowance_enabled: data.plannerSettings.allowanceEnabled,
          allowance_pct: data.plannerSettings.allowancePct,
          household_horizon_months:
            data.plannerSettings.householdHorizonMonths ?? null,
          expense_buffer_pct: data.plannerSettings.expenseBufferPct ?? null,
          freedom_real_return_pct:
            data.plannerSettings.freedomRealReturnPct ?? null,
          freedom_withdrawal_rate_pct:
            data.plannerSettings.freedomWithdrawalRatePct ?? null,
          freedom_target_year: data.plannerSettings.freedomTargetYear ?? null,
          insurance_pct: data.plannerSettings.insurancePct ?? null,
          dividend_spend_threshold_pct:
            data.plannerSettings.dividendSpendThresholdPct ?? null,
          dividend_spend_share_pct:
            data.plannerSettings.dividendSpendSharePct ?? null,
        }
      : null,
    snapshots: data.snapshots.map((snapshot) => ({
      id: newId(),
      month: snapshot.id,
      entries: snapshot.entries.map((entry) => ({
        id: newId(),
        category: entry.category,
        account: encrypt(entry.account),
        amount: num(entry.amount),
      })),
    })),
    expenses: data.expenses.map((expense) => ({
      id: expense.id,
      date: new Date(expense.date).toISOString(),
      type: expense.type,
      item: encrypt(expense.item),
      info: encrypt(expense.info),
      amount: num(expense.amount),
      split_type: expense.splitType,
      kind:
        expense.kind && expense.kind !== 'expense'
          ? encrypt(expense.kind)
          : null,
      capture: expense.capture
        ? encrypt(JSON.stringify(expense.capture))
        : null,
      splits:
        expense.splitType === 'shared'
          ? expense.splits.map((split) => ({
              id: newId(),
              person: split.person,
              amount: num(split.amount),
              settled: split.settled,
            }))
          : [],
    })),
    salary: data.salary.map((month) => {
      const lines = month.lines ?? [];
      // The legacy summary row tracks the typed lines the way the app's own
      // month save does; files without lines carry the summary directly.
      const sum = (type: string) =>
        lines
          .filter((line) => line.type === type)
          .reduce((total, line) => total + line.amount, 0);
      return {
        month: month.id,
        salary: num(lines.length > 0 ? sum('salary') : month.salary),
        bonus: num(lines.length > 0 ? sum('bonus') : month.bonus),
        // A zero line stands for a month that only has the summary row; storing
        // it would leave a line the next export cannot restore.
        // Renumbered because reads break a repeated position by the new random
        // id, and the column is a 32-bit integer.
        lines: lines
          .filter((line) => line.amount > 0)
          .map((line, index) => ({ line, order: line.position ?? index }))
          .sort((a, b) => a.order - b.order)
          .map(({ line }, position) => ({
            id: newId(),
            type: line.type,
            label: encrypt(line.label),
            amount: num(line.amount),
            position,
          })),
      };
    }),
    tax_reliefs: data.taxReliefs.map((relief) => ({
      id: newId(),
      year: relief.year,
      relief_key: relief.reliefKey,
      amount: num(relief.amount),
    })),
    trades: data.trades.map((trade) => ({
      id: newId(),
      date: new Date(trade.date).toISOString(),
      broker: trade.broker,
      ticker: encrypt(
        trade.market ? `${trade.market}:${trade.ticker}` : trade.ticker
      ),
      action: trade.action,
      shares: num(trade.shares),
      price: num(trade.price),
      fees: num(trade.fees),
      is_cdp: trade.isCdp ?? false,
      is_po: trade.isPO ?? false,
    })),
    dividends: dividends.map((dividend) => ({
      id: newId(),
      ticker: encrypt(dividend.ticker),
      amount: num(dividend.amount),
      currency: dividend.currency,
      date: new Date(dividend.date).toISOString().slice(0, 10),
    })),
    scenarios: scenarios.map((scenario, index) => ({
      id: scenario.id,
      creation_request_id: scenario.creationRequestId,
      slot: index + 1,
      payload: seal(encrypt, scenario.payload, SCENARIO_CIPHERTEXT_MAX),
      revision: scenario.revision,
      created_at: scenario.createdAt,
      updated_at: scenario.updatedAt,
    })),
    merchant_rulebook: book
      ? { id: newId(), payload: sealMerchantBook(encrypt, book) }
      : null,
  };

  return {
    payload,
    counts: {
      snapshots: data.snapshots.length,
      expenses: data.expenses.length,
      salary: data.salary.length,
      taxReliefs: data.taxReliefs.length,
      trades: data.trades.length,
      dividends: dividends.length,
      scenarios: scenarios.length,
      merchantRules: merchantRules.length,
    },
  };
}
