// @vitest-environment jsdom
import { TaxReliefsList } from '@/features/salary/components/tax-reliefs-list';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  stats: {} as Record<string, unknown>,
  hidden: false,
  canReveal: vi.fn(() => true),
}));

vi.mock('@/features/salary/hooks/use-salary-ytd-stats', () => ({
  useSalaryYtdStats: () => state.stats,
}));
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    hidden: state.hidden,
    mask: (v: string) => (state.hidden ? '••••' : v),
    canReveal: state.canReveal,
  }),
}));
vi.mock('@/features/salary/components/tax-reliefs-dialog', () => ({
  TaxReliefsDialog: ({ open }: { open: boolean }) =>
    open ? <p>reliefs-dialog</p> : null,
}));

const profile = {
  data: null,
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

function ready(over: Record<string, unknown> = {}) {
  state.stats = {
    profileState: 'ready',
    reliefState: 'ready',
    retryProfile: vi.fn(),
    retryReliefs: vi.fn(),
    taxProfile: { residencyStatus: 'resident' },
    estSummary: {
      earnedIncomeRelief: 1000,
      nsmanRelief: 0,
      isNonResident: false,
    },
    reliefItems: [],
    ...over,
  };
}

afterEach(() => {
  cleanup();
  state.hidden = false;
  state.canReveal.mockClear();
});

describe('TaxReliefsList', () => {
  it('lists saved reliefs without opening the dialog', () => {
    ready({ reliefItems: [{ label: 'Parent Relief', amount: 9000 }] });
    render(<TaxReliefsList records={[]} profile={profile} />);
    expect(screen.getByText('Earned Income Relief')).toBeVisible();
    expect(screen.getByText('Parent Relief')).toBeVisible();
    expect(screen.getByText('$9,000.00')).toBeVisible();
    expect(screen.queryByText('reliefs-dialog')).toBeNull();
  });

  it('says so when no other reliefs are saved', () => {
    ready();
    render(<TaxReliefsList records={[]} profile={profile} />);
    expect(screen.getByText('No other reliefs added yet.')).toBeVisible();
  });

  it('opens the edit dialog from the inline action', () => {
    ready();
    render(<TaxReliefsList records={[]} profile={profile} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit tax reliefs' }));
    expect(screen.getByText('reliefs-dialog')).toBeVisible();
  });

  it('shows only a placeholder while amounts are hidden', () => {
    state.hidden = true;
    state.canReveal.mockReturnValue(false);
    ready({ reliefItems: [{ label: 'Parent Relief', amount: 9000 }] });
    render(<TaxReliefsList records={[]} profile={profile} />);
    expect(
      screen.getByText('Show amounts to see your tax reliefs.')
    ).toBeVisible();
    expect(screen.queryByText(/Relief/)).toBeNull();
    expect(screen.queryByText('No other reliefs added yet.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit tax reliefs' }));
    expect(screen.queryByText('reliefs-dialog')).toBeNull();
  });

  it('hides the residency note while amounts are hidden', () => {
    state.hidden = true;
    ready({ estSummary: { isNonResident: true } });
    render(<TaxReliefsList records={[]} profile={profile} />);
    expect(screen.queryByText(/Non-resident/)).toBeNull();
  });

  it('links to Profile when the profile is incomplete', () => {
    ready({ profileState: 'incomplete' });
    render(<TaxReliefsList records={[]} profile={profile} />);
    expect(screen.getByRole('link', { name: 'Go to Profile' })).toHaveAttribute(
      'href',
      '/dashboard/settings?section=profile'
    );
    expect(screen.queryByText('Edit tax reliefs')).toBeNull();
  });
});
