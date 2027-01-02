'use client';

import { useAmountVisibility } from '@/features/privacy';
import { formatSGD } from '@/lib/utils/currency';
import { cn } from '@/lib/utils/index';
import { Plus } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ColorSwatch } from '@/components/widgets/color-swatch';

import { SAFETY_TOP_UP_MONTHS } from '../constants';
import type { ExpenseTrend } from '../lib/expense-trend';
import type { ExpensesBasis } from '../lib/planner-expenses';
import { HALF_CENT } from '../lib/safety-funds';
import type { SalaryPlan } from '../lib/salary-plan';
import { PLANNER_LINE_COLORS, type PlannerLineKey } from './planner-split-bar';

const BUFFER_ADD_PCT = 5;

// Compact with a mouse, full size on touch, where 16px text also stops iOS zooming.
const FIELD_CLASS = 'h-8 px-2 pointer-coarse:h-10 md:pointer-coarse:text-base';
const PANEL_BUTTON_CLASS = 'text-xs pointer-coarse:h-10';
const ACTION_CLASS =
  'text-primary w-12 shrink-0 text-right text-xs leading-5 underline';
// Rows bleed into the card padding so the hover fill does not shift any text.
const ROW_CLASS = '-mx-2 flex min-h-10 items-start gap-3 rounded-md px-2 py-2';

export interface ExpensesReasonInput {
  /** What the user picked. */
  chosen: ExpensesBasis;
  /** What the plan uses; differs when the 3-month average cannot be trusted. */
  effective: ExpensesBasis;
  /** How many of the last 3 full months have spending. */
  monthsWithSpend: number;
  trend: ExpenseTrend | null;
  hasExpenses: boolean;
}

export function expensesReason(
  {
    chosen,
    effective,
    monthsWithSpend,
    trend,
    hasExpenses,
  }: ExpensesReasonInput,
  mask: (value: string | number) => string
): string {
  if (effective === 'own') return 'Your own figure';
  if (!hasExpenses) return 'No expenses recorded yet';
  if (chosen === 'avg3' && effective === 'avg12' && monthsWithSpend < 3) {
    return `12-month average: ${mask(3 - monthsWithSpend)} of the last 3 months have no expenses.`;
  }
  const base = effective === 'avg3' ? '3-month average' : '12-month average';
  // A month with nothing imported would read as lower spending.
  if (monthsWithSpend < 3 || !trend || trend.direction === 'steady') {
    return base;
  }
  const change = `${mask(trend.pct)}% ${trend.direction === 'up' ? 'higher' : 'lower'}`;
  return effective === 'avg3'
    ? `${base}; ${change} than your 12-month average`
    : `${base}; last 3 months ${change}`;
}

export interface PlannerLineValues {
  titheEnabled: boolean;
  tithePctInput: number;
  allowanceEnabled: boolean;
  allowancePctInput: number;
  expenseBufferPct: number;
  insurancePct: number;
}

export type HouseholdRow =
  | { state: 'ready'; panel: ReactNode }
  | {
      state: 'locked';
      pending: boolean;
      onUnlock: (abandonFocus: () => void) => void;
    }
  | {
      state: 'failed';
      retrying: boolean;
      onRetry: (abandonFocus: () => void) => void;
    };

export interface PlannerLinesProps {
  plan: SalaryPlan;
  values: PlannerLineValues;
  onChange: (patch: Partial<PlannerLineValues>) => void;
  /** Average premiums as a percent of take-home; null when unknown. */
  premiumsPct: number | null;
  expensesReason: ExpensesReasonInput;
  expensesPanel: ReactNode;
  /** Null with no household, or before it is known whether there is one. */
  household: HouseholdRow | null;
  /** What the safety funds still miss. */
  remaining: number;
}

const clampPct = (value: number) => Math.min(100, Math.max(0, value));

function PercentField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const { hidden, canReveal } = useAmountVisibility();
  // Holds the typed text, so "0." survives until the decimal is typed.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        min="0"
        max="100"
        placeholder="0"
        className={cn(FIELD_CLASS, 'w-20')}
        disabled={hidden}
        value={hidden ? '' : (draft ?? (value || ''))}
        onChange={(e) => {
          if (!canReveal()) return;
          const raw = e.target.value;
          const typed = Number(raw) || 0;
          const next = clampPct(typed);
          setDraft(next === typed ? raw : String(next));
          onChange(next);
        }}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}

interface Line {
  key: PlannerLineKey;
  name: string;
  reason: string;
  /** Text stands in for a figure that is not available. */
  amount: number | string;
  /** Absent for rows that cannot be opened. */
  panel?: ReactNode;
  /** Words on the row's own button when they are not "Edit" and "Done". */
  words?: { closed: string; open: string };
  /** The control of a row that cannot be opened. */
  action?: ReactNode;
}

/**
 * The control of a row that cannot be opened, 40px tall for touch. Busy is
 * aria-disabled because a disabled button drops keyboard focus.
 */
function RowAction({
  busy,
  onPress,
  ...props
}: Pick<ComponentProps<'button'>, 'aria-label' | 'children'> & {
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        ACTION_CLASS,
        'focus-visible:ring-ring/50 -my-2 flex min-h-10 items-start justify-end rounded-md py-2 outline-none focus-visible:ring-[3px] aria-disabled:opacity-50'
      )}
      aria-disabled={busy}
      onClick={() => {
        if (!busy) onPress();
      }}
      {...props}
    />
  );
}

export function PlannerLines({
  plan,
  values,
  onChange,
  premiumsPct,
  expensesReason: reasonInput,
  expensesPanel,
  household,
  remaining,
}: PlannerLinesProps) {
  const { hidden, canReveal, mask } = useAmountVisibility();
  const id = useId();
  const [open, setOpen] = useState<PlannerLineKey | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusAdd = useRef(false);
  const focusInput = useRef<string | null>(null);
  const householdRef = useRef<HTMLButtonElement>(null);
  const focusHousehold = useRef(false);

  // "Add a line" may only appear on the render after a line is removed.
  useEffect(() => {
    if (focusAdd.current && addRef.current) {
      focusAdd.current = false;
      addRef.current.focus();
    }
    // The row becomes openable only once its plan has been read. By then the
    // button that was pressed is gone, so focus anywhere else was moved there.
    if (focusHousehold.current && householdRef.current) {
      focusHousehold.current = false;
      if (document.activeElement === document.body)
        householdRef.current.focus();
    }
  });

  const inputId = (key: PlannerLineKey) => `${id}-${key}-input`;

  const change = (patch: Partial<PlannerLineValues>) => {
    if (canReveal()) onChange(patch);
  };

  const remove = (patch: Partial<PlannerLineValues>) => {
    if (!canReveal()) return;
    onChange(patch);
    setOpen(null);
    focusAdd.current = true;
  };

  const add = (key: PlannerLineKey, patch: Partial<PlannerLineValues>) => {
    if (!canReveal()) return;
    onChange(patch);
    setOpen(key);
    focusInput.current = inputId(key);
  };

  const followHousehold = (start: (abandonFocus: () => void) => void) => {
    focusHousehold.current = true;
    start(() => {
      focusHousehold.current = false;
    });
  };

  const toggle = (key: PlannerLineKey) => {
    const closing = open === key;
    // A buffer closed at 0 takes its row with it, and the focused button too.
    if (closing && key === 'buffer' && !(values.expenseBufferPct > 0))
      focusAdd.current = true;
    setOpen(closing ? null : key);
  };

  const removeButton = (patch: Partial<PlannerLineValues>) => (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn(PANEL_BUTTON_CLASS, 'px-2')}
      disabled={hidden}
      onClick={() => remove(patch)}
    >
      Remove this line
    </Button>
  );

  const premiums =
    premiumsPct === null ? null : Math.round(premiumsPct * 10) / 10;
  const usePremiums = premiums === null ? null : clampPct(premiums);

  const savingsReason = () => {
    if (remaining < HALF_CENT) return 'Safety funds are covered';
    if (plan.savingsAmt < HALF_CENT)
      return 'Nothing left after the lines above';
    const missing = mask(formatSGD(remaining));
    return plan.savingsAmt >= remaining / SAFETY_TOP_UP_MONTHS - HALF_CENT
      ? `A ninth of the ${missing} still missing`
      : `All that is left, towards ${missing} missing`;
  };

  const lines: Line[] = [
    {
      key: 'expenses',
      name: 'Expenses',
      reason: expensesReason(reasonInput, mask),
      amount: plan.expensesAmt,
      panel: expensesPanel,
    },
  ];
  if (values.expenseBufferPct > 0 || open === 'buffer') {
    lines.push({
      key: 'buffer',
      name: 'Buffer',
      reason: `${mask(values.expenseBufferPct)}% on top of expenses`,
      amount: plan.bufferAmt,
      panel: (
        <div className="flex flex-wrap items-end gap-2">
          <PercentField
            id={inputId('buffer')}
            label="Buffer (% of expenses)"
            value={values.expenseBufferPct}
            onChange={(expenseBufferPct) => change({ expenseBufferPct })}
          />
          {removeButton({ expenseBufferPct: 0 })}
        </div>
      ),
    });
  }
  lines.push({
    key: 'insurance',
    name: 'Insurance',
    reason: `${mask(values.insurancePct)}% of take-home${
      premiums === null ? '' : `; premiums average ${mask(premiums)}%`
    }`,
    amount: plan.insuranceAmt,
    panel: (
      <>
        <div className="flex flex-wrap items-end gap-2">
          <PercentField
            id={inputId('insurance')}
            label="Insurance (% of take-home)"
            value={values.insurancePct}
            onChange={(insurancePct) => change({ insurancePct })}
          />
          {usePremiums !== null && usePremiums !== values.insurancePct && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={PANEL_BUTTON_CLASS}
              disabled={hidden}
              onClick={() => {
                change({ insurancePct: usePremiums });
                // The button is gone once the figure is used.
                document.getElementById(inputId('insurance'))?.focus();
              }}
            >
              Use {mask(usePremiums)}%
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs">
          Premiums paid from MediSave do not appear in expenses.
        </p>
      </>
    ),
  });
  if (values.titheEnabled) {
    lines.push({
      key: 'tithe',
      name: 'Tithe',
      reason: `${mask(values.tithePctInput)}% of take-home`,
      amount: plan.titheAmt,
      panel: (
        <div className="flex flex-wrap items-end gap-2">
          <PercentField
            id={inputId('tithe')}
            label="Tithe (% of take-home)"
            value={values.tithePctInput}
            onChange={(tithePctInput) => change({ tithePctInput })}
          />
          {removeButton({ titheEnabled: false })}
        </div>
      ),
    });
  }
  if (values.allowanceEnabled) {
    lines.push({
      key: 'allowance',
      name: 'Allowance',
      reason: `${mask(values.allowancePctInput)}% of take-home`,
      amount: plan.allowanceAmt,
      panel: (
        <div className="flex flex-wrap items-end gap-2">
          <PercentField
            id={inputId('allowance')}
            label="Allowance (% of take-home)"
            value={values.allowancePctInput}
            onChange={(allowancePctInput) => change({ allowancePctInput })}
          />
          {removeButton({ allowanceEnabled: false })}
        </div>
      ),
    });
  }
  if (household !== null) {
    const row = { key: 'household' as const, name: 'Household' };
    if (household.state === 'ready') {
      lines.push({
        ...row,
        reason: 'Your share of goals and budgets',
        amount: plan.householdAmt,
        panel: household.panel,
        words: { closed: 'Details', open: 'Hide' },
      });
    } else {
      lines.push({
        ...row,
        reason: 'Shared goals and budgets are not included',
        ...(household.state === 'locked'
          ? {
              amount: 'Locked',
              action: (
                <RowAction
                  aria-label={
                    household.pending ? undefined : 'Unlock household'
                  }
                  busy={household.pending}
                  onPress={() => followHousehold(household.onUnlock)}
                >
                  {household.pending ? 'Unlocking' : 'Unlock'}
                </RowAction>
              ),
            }
          : {
              amount: 'Not loaded',
              action: (
                <RowAction
                  busy={household.retrying}
                  onPress={() => followHousehold(household.onRetry)}
                >
                  {household.retrying ? 'Retrying' : 'Retry'}
                </RowAction>
              ),
            }),
      });
    }
  }
  lines.push(
    {
      key: 'savings',
      name: 'Savings',
      reason: savingsReason(),
      amount: plan.savingsAmt,
    },
    {
      key: 'investment',
      name: 'Investing',
      reason: 'What is left',
      amount: plan.investmentAmt,
    }
  );

  const offLines = [
    {
      key: 'buffer' as const,
      name: 'Buffer',
      patch: { expenseBufferPct: BUFFER_ADD_PCT },
      off: !(values.expenseBufferPct > 0) && open !== 'buffer',
    },
    {
      key: 'tithe' as const,
      name: 'Tithe',
      patch: { titheEnabled: true },
      off: !values.titheEnabled,
    },
    {
      key: 'allowance' as const,
      name: 'Allowance',
      patch: { allowanceEnabled: true },
      off: !values.allowanceEnabled,
    },
  ].filter((line) => line.off);

  return (
    <div className="space-y-2">
      <ul className="divide-y">
        {lines.map((line) => {
          const openable = line.panel !== undefined;
          const expanded = open === line.key;
          const panelId = `${id}-${line.key}-panel`;
          const summary = (
            <>
              <ColorSwatch
                color={PLANNER_LINE_COLORS[line.key]}
                className="mt-1 size-2.5"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{line.name}</span>{' '}
                <span className="text-muted-foreground block text-xs break-words">
                  {line.reason}
                </span>
              </span>{' '}
              <span className="shrink-0 text-sm tabular-nums">
                {typeof line.amount === 'number'
                  ? mask(formatSGD(line.amount))
                  : line.amount}
              </span>{' '}
            </>
          );
          const words = line.words ?? { closed: 'Edit', open: 'Done' };
          return (
            <li key={line.key}>
              {openable ? (
                <>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    ref={line.key === 'household' ? householdRef : undefined}
                    className={cn(
                      ROW_CLASS,
                      'hover:bg-muted/50 focus-visible:ring-ring/50 w-[calc(100%+1rem)] text-left outline-none focus-visible:ring-[3px]'
                    )}
                    onClick={() => toggle(line.key)}
                  >
                    {summary}
                    <span className={ACTION_CLASS}>
                      {expanded ? words.open : words.closed}
                    </span>
                  </button>
                  <div
                    id={panelId}
                    hidden={!expanded}
                    className="space-y-3 pb-3 pl-5.5 text-sm"
                  >
                    {expanded && line.panel}
                  </div>
                </>
              ) : (
                <div className={ROW_CLASS}>
                  {summary}
                  {line.action ?? <span className="w-12 shrink-0" />}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {offLines.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={addRef}
              type="button"
              variant="ghost"
              size="sm"
              className={PANEL_BUTTON_CLASS}
              disabled={hidden}
            >
              <Plus aria-hidden="true" />
              Add a line
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            onCloseAutoFocus={(event) => {
              // The menu would otherwise return focus to its trigger.
              const target = focusInput.current;
              if (target === null) return;
              focusInput.current = null;
              event.preventDefault();
              document.getElementById(target)?.focus();
            }}
          >
            {offLines.map((line) => (
              <DropdownMenuItem
                key={line.key}
                className="pointer-coarse:min-h-10"
                onSelect={() => add(line.key, line.patch)}
              >
                {line.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
