// @vitest-environment jsdom
import { PlannerSection } from '@/app/dashboard/settings/_sections/planner-section';
import { TaxReliefsSection } from '@/app/dashboard/settings/_sections/tax-reliefs-section';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { StrictMode, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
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
    mutateAsync: h.mutateAsync,
    isPending: false,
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
  householdHorizonMonths: 24,
  expenseBufferPct: 5,
  freedomRealReturnPct: 3,
  freedomWithdrawalRatePct: 4,
  freedomTargetYear: 2045,
  dividendSpendThresholdPct: 2,
  dividendSpendSharePct: 50,
  insurancePct: 3,
};
const freedom = {
  realReturnPct: 4,
  withdrawalRatePct: 3.5,
  targetYear: 2050,
};

beforeEach(() => {
  vi.useFakeTimers();
  h.mutateAsync.mockReset();
  h.mutateAsync.mockResolvedValue(undefined);
  h.canReveal = true;
  h.epoch = 0;
  h.settings = { data: saved, isError: false, isPending: false };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const saveButton = () => screen.getByRole('button', { name: 'Save' });

it.each([
  ['plain', (ui: ReactElement) => ui],
  ['StrictMode', (ui: ReactElement) => <StrictMode>{ui}</StrictMode>],
])('does not save on render, timers or unmount (%s)', (_name, wrap) => {
  const view = render(wrap(<PlannerSection />));
  act(() => void vi.advanceTimersByTime(5000));
  view.unmount();
  expect(h.mutateAsync).not.toHaveBeenCalled();
});

it('starts with Save disabled and no timer-driven save after an edit', () => {
  render(<PlannerSection />);
  expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  act(() => void vi.advanceTimersByTime(5000));
  expect(h.mutateAsync).not.toHaveBeenCalled();
  expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText('Unsaved changes')).toBeTruthy();
});

it('sends one upsert with the full row on Save', async () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  await act(async () => {
    fireEvent.click(saveButton());
  });
  expect(h.mutateAsync).toHaveBeenCalledOnce();
  expect(h.mutateAsync).toHaveBeenCalledWith({
    ...saved,
    emergencyMonths: 9,
  });
  expect(screen.getByText('Saved')).toBeTruthy();
});

it('shows an error, keeps the edits and retries after a failed save', async () => {
  h.mutateAsync.mockRejectedValueOnce(new Error('boom'));
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  await act(async () => {
    fireEvent.click(saveButton());
  });
  expect(
    screen.getByText(/Could not save\. Your changes are kept/)
  ).toBeTruthy();
  expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
  await act(async () => {
    fireEvent.click(saveButton());
  });
  expect(h.mutateAsync).toHaveBeenCalledTimes(2);
  expect(h.mutateAsync).toHaveBeenLastCalledWith(
    expect.objectContaining({ emergencyMonths: 9 })
  );
  expect(screen.queryByText(/Could not save\. Your changes/)).toBeNull();
});

it('disables Save while amounts are hidden', () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  h.canReveal = false;
  act(() => h.onChange?.({ warChestMonths: 7 }));
  expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
});

it('does not send when the hide epoch changed after the edit', async () => {
  render(<PlannerSection />);
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  h.epoch = 1;
  await act(async () => {
    fireEvent.click(saveButton());
  });
  expect(h.mutateAsync).not.toHaveBeenCalled();
});

it('blocks the freedom form while the planner is dirty, then saves one row', async () => {
  render(<PlannerSection />);
  expect(screen.queryByText('Save planner changes first')).toBeNull();
  act(() => h.onChange?.({ emergencyMonths: 9 }));
  expect(screen.getByText('Save planner changes first')).toBeTruthy();
  expect(
    (screen.getByText('freedom').closest('fieldset') as HTMLFieldSetElement)
      .disabled
  ).toBe(true);
  await act(async () => {
    fireEvent.click(saveButton());
  });
  expect(screen.queryByText('Save planner changes first')).toBeNull();
  await act(async () => {
    await h.onSave?.(freedom);
  });
  expect(h.mutateAsync).toHaveBeenLastCalledWith({
    ...saved,
    freedomRealReturnPct: 4,
    freedomWithdrawalRatePct: 3.5,
    freedomTargetYear: 2050,
  });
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
