// @vitest-environment jsdom
import IncomePage from '@/app/dashboard/income/page';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({
  query: '',
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}));
vi.mock('@/features/profile', () => ({ useProfile: () => ({}) }));
vi.mock('@/features/salary', () => ({
  useSalaryRecords: () => ({
    data: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  SalarySummaryCards: () => <p>summary-cards</p>,
  SalaryChart: () => <p>salary-chart</p>,
  SalaryTable: ({ onEdit }: { onEdit: (id: string) => void }) => (
    <button onClick={() => onEdit('rec-1')}>records-table</button>
  ),
  SalarySummary: () => <p>tax-summary</p>,
  TaxReliefsList: () => <p>reliefs-list</p>,
  SalaryFormDialog: ({
    open,
    editId,
    onOpenChange,
  }: {
    open: boolean;
    editId?: string;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div>
        <p>record-dialog {editId ?? 'new'}</p>
        <button onClick={() => onOpenChange(false)}>close-dialog</button>
      </div>
    ) : null,
}));

afterEach(() => {
  cleanup();
  nav.push.mockClear();
  nav.replace.mockClear();
});

describe('income page', () => {
  it('shows the Salary tab by default with Tax & CPF hidden', () => {
    nav.query = '';
    render(<IncomePage />);
    expect(screen.getByText('summary-cards')).toBeVisible();
    expect(screen.getByText('salary-chart')).toBeVisible();
    expect(screen.getByText('records-table')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Salary' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.queryByText('reliefs-list')).toBeNull();
    expect(screen.queryByText('record-dialog new')).toBeNull();
  });

  it('opens Tax & CPF for ?view=tax with the reliefs list and estimate', () => {
    nav.query = 'view=tax';
    render(<IncomePage />);
    expect(screen.getByRole('button', { name: 'Tax & CPF' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByText('reliefs-list')).toBeVisible();
    expect(screen.getByText('tax-summary')).toBeVisible();
    expect(screen.queryByText('salary-chart')).toBeNull();
  });

  it('falls back to Salary for an unknown view', () => {
    nav.query = 'view=bogus';
    render(<IncomePage />);
    expect(screen.getByRole('button', { name: 'Salary' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('writes the view to the URL when switching tabs', () => {
    nav.query = '';
    render(<IncomePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Tax & CPF' }));
    expect(nav.replace).toHaveBeenCalledWith('/dashboard/income?view=tax', {
      scroll: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salary' }));
    expect(nav.replace).toHaveBeenLastCalledWith('/dashboard/income', {
      scroll: false,
    });
  });

  it('pushes ?add=record from the Add record button', () => {
    nav.query = '';
    render(<IncomePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add record' }));
    expect(nav.push).toHaveBeenCalledWith('/dashboard/income?add=record');
  });

  it('opens the dialog for ?add=record and replaces the URL on close', () => {
    nav.query = 'add=record';
    render(<IncomePage />);
    expect(screen.getByText('record-dialog new')).toBeVisible();
    fireEvent.click(screen.getByText('close-dialog'));
    expect(nav.replace).toHaveBeenCalledWith('/dashboard/income', {
      scroll: false,
    });
  });

  it('opens the dialog to edit a record without touching the URL', () => {
    nav.query = '';
    render(<IncomePage />);
    fireEvent.click(screen.getByText('records-table'));
    expect(screen.getByText('record-dialog rec-1')).toBeVisible();
    fireEvent.click(screen.getByText('close-dialog'));
    expect(screen.queryByText(/record-dialog/)).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
  });
});
