// @vitest-environment jsdom
import { PlannerSection } from '@/app/dashboard/settings/_sections/planner-section';
import { TaxReliefsSection } from '@/app/dashboard/settings/_sections/tax-reliefs-section';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  mutateAsync: vi.fn().mockResolvedValue(undefined),
  settings: { data: undefined as unknown, isError: false, isPending: false },
  onChange: undefined as ((p: object) => void) | undefined,
  onSave: undefined as ((n: object) => Promise<void>) | undefined,
  stats: {} as Record<string, unknown>,
  canReveal: true,
  epoch: 0,
}));

vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    hidden: false,
    canReveal: () => h.canReveal,
    getHideEpoch: () => h.epoch,
  }),
}));
vi.mock('@/features/assets', () => ({
  DEFAULT_PLANNER_SETTINGS: {
    emergencyMonths: 3,
    warChestMonths: 6,
    titheEnabled: true,
    tithePct: 10,
    allowanceEnabled: false,
    allowancePct: 5,
    expenseBufferPct: 0,
    insurancePct: 2,
    dividendSpendThresholdPct: 1,
    dividendSpendSharePct: 1,
  },
  usePlannerSettings: () => h.settings,
  useUpsertPlannerSettings: () => ({
    mutate: h.mutate,
    mutateAsync: h.mutateAsync,
  }),
  useFreedomAssumptions: () => ({ assumptions: {} }),
  PlannerSettingsSheet: (p: { onChange: (x: object) => void }) => {
    h.onChange = p.onChange;
    return <div>sheet</div>;
  },
  FreedomAssumptionsForm: (p: { onSave: (n: object) => Promise<void> }) => {
    h.onSave = p.onSave;
    return <div>freedom</div>;
  },
}));
vi.mock('@/features/profile', () => ({ useProfile: () => ({}) }));
vi.mock('@/features/salary', () => ({
  useSalaryRecords: () => ({ data: [] }),
  useSalaryYtdStats: () => h.stats,
  TaxReliefsDialog: () => null,
}));

const saved = {
  emergencyMonths: 3,
  warChestMonths: 6,
  titheEnabled: true,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  freedomTargetYear: 2045,
};
const freedom = {
  realReturnPct: 4,
  withdrawalRatePct: 3.5,
  targetYear: 2050,
};

beforeEach(() => {
  vi.useFakeTimers();
  h.mutate.mockClear();
  h.mutateAsync.mockClear();
  h.canReveal = true;
  h.epoch = 0;
  h.settings = { data: saved, isError: false, isPending: false };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([
  ['plain', (ui: ReactElement) => ui],
  ['StrictMode', (ui: ReactElement) => <StrictMode>{ui}</StrictMode>],
])('does not save on first render or an idle unmount (%s)', (_name, wrap) => {
  const view = render(wrap(<PlannerSection />));
  act(() => void vi.advanceTimersByTime(5000));
  view.unmount();
  expect(h.mutate).not.toHaveBeenCalled();
  expect(h.mutateAsync).not.toHaveBeenCalled();
});

it('debounces a planner edit and keeps stored freedom fields', () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  expect(h.mutate).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(800));
  expect(h.mutate).toHaveBeenCalledOnce();
  expect(h.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ emergencyMonths: 9, freedomTargetYear: 2045 })
  );
});

it('does not save when the amounts were hidden before the timer fired', () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  h.canReveal = false;
  act(() => void vi.advanceTimersByTime(800));
  expect(h.mutate).not.toHaveBeenCalled();
});

it('does not save when the hide epoch changed before the timer fired', () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  h.epoch = 1;
  act(() => void vi.advanceTimersByTime(800));
  expect(h.mutate).not.toHaveBeenCalled();
});

it('flushes the pending edit on unmount with the full payload', () => {
  const view = render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  view.unmount();
  expect(h.mutate).toHaveBeenCalledOnce();
  expect(h.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ emergencyMonths: 9, freedomTargetYear: 2045 })
  );
});

it('does not flush on unmount while hidden', () => {
  const view = render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  h.canReveal = false;
  view.unmount();
  expect(h.mutate).not.toHaveBeenCalled();
});

it('saves a pending planner edit and the freedom values in one upsert', async () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  await act(async () => {
    await h.onSave?.(freedom);
  });
  expect(h.mutateAsync).toHaveBeenCalledOnce();
  expect(h.mutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      emergencyMonths: 9,
      freedomRealReturnPct: 4,
      freedomWithdrawalRatePct: 3.5,
      freedomTargetYear: 2050,
    })
  );
  act(() => void vi.advanceTimersByTime(2000));
  expect(h.mutate).not.toHaveBeenCalled();
});

it('keeps freedom values saved earlier when a later planner edit saves', async () => {
  render(<PlannerSection />);
  await act(async () => {
    await h.onSave?.(freedom);
  });
  act(() => h.onChange?.({ warChestMonths: 12 }));
  act(() => void vi.advanceTimersByTime(800));
  expect(h.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      warChestMonths: 12,
      freedomRealReturnPct: 4,
      freedomTargetYear: 2050,
    })
  );
});

it('keeps the editor when a background refetch fails', () => {
  h.settings = { data: saved, isError: true, isPending: false };
  render(<PlannerSection />);
  expect(screen.getByText('sheet')).toBeTruthy();
});

it('shows the error only when nothing loaded', () => {
  h.settings = { data: undefined, isError: true, isPending: false };
  render(<PlannerSection />);
  expect(screen.getByRole('alert')).toBeTruthy();
});

it('offers tax reliefs when the profile is complete but there are no records', () => {
  h.stats = {
    profileState: 'ready',
    reliefState: 'ready',
    estSummary: null,
    taxProfile: { residencyStatus: 'resident' },
  };
  render(<TaxReliefsSection />);
  expect(screen.getByRole('button', { name: 'Edit tax reliefs' })).toBeTruthy();
  expect(screen.queryByText(/Complete your profile/)).toBeNull();
});

it('asks for the profile only when it is incomplete', () => {
  h.stats = { profileState: 'incomplete', reliefState: 'ready' };
  render(<TaxReliefsSection />);
  expect(screen.getByText(/Complete your profile/)).toBeTruthy();
});
