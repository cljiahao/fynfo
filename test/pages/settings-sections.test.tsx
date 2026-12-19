// @vitest-environment jsdom
import { PlannerSection } from '@/app/dashboard/settings/_sections/planner-section';
import { TaxReliefsSection } from '@/app/dashboard/settings/_sections/tax-reliefs-section';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  save: vi.fn().mockResolvedValue(undefined),
  settings: { data: undefined as unknown, isError: false, isPending: false },
  onChange: undefined as ((p: object) => void) | undefined,
  onSave: undefined as ((n: object) => Promise<void>) | undefined,
  stats: {} as Record<string, unknown>,
  canReveal: true,
}));

vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    hidden: false,
    canReveal: () => h.canReveal,
    getHideEpoch: () => 0,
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
  useUpsertPlannerSettings: () => ({ mutate: h.mutate }),
  useFreedomAssumptions: () => ({
    assumptions: {},
    save: h.save,
    isSaving: false,
  }),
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

beforeEach(() => {
  vi.useFakeTimers();
  h.mutate.mockClear();
  h.save.mockClear();
  h.canReveal = true;
  h.settings = { data: saved, isError: false, isPending: false };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('debounces a planner edit and keeps stored freedom fields', () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  expect(h.mutate).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(800));
  expect(h.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ emergencyMonths: 9, freedomTargetYear: 2045 })
  );
});

it('flushes a pending edit on unmount', () => {
  const view = render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  view.unmount();
  expect(h.mutate).toHaveBeenCalledOnce();
});

it('flushes a pending edit before saving freedom assumptions', async () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  await act(async () => {
    await h.onSave?.({});
  });
  expect(h.mutate).toHaveBeenCalledOnce();
  expect(h.save).toHaveBeenCalledOnce();
  act(() => void vi.advanceTimersByTime(2000));
  expect(h.mutate).toHaveBeenCalledOnce();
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
