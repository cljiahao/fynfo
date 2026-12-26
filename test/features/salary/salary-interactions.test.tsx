import type { ComponentProps } from 'react';
// @vitest-environment jsdom
import { useProfile } from '@/features/profile/hooks/use-profile';
import { SalaryFormDialog } from '@/features/salary/components/salary-form';
import { SalarySummary as SalarySummaryBase } from '@/features/salary/components/salary-summary';
import { SalarySummaryCards as SalarySummaryCardsBase } from '@/features/salary/components/salary-summary-cards';
import { SalaryTable } from '@/features/salary/components/salary-table';
import { TaxReliefsDialog } from '@/features/salary/components/tax-reliefs-dialog';
import type { SalaryData } from '@/features/salary/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow, savedMonth } from '../../helpers/salary-fixture';

function SalarySummary(
  props: Pick<ComponentProps<typeof SalarySummaryBase>, 'records'>
) {
  return (
    <SalarySummaryBase
      {...props}
      profile={useProfile()}
      onSaveNsman={vi.fn()}
    />
  );
}

function SalarySummaryCards(
  props: Omit<ComponentProps<typeof SalarySummaryCardsBase>, 'profile'>
) {
  return <SalarySummaryCardsBase {...props} profile={useProfile()} />;
}

const actions = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getSalaryRecord: vi.fn(),
  upsertSalaryRecord: vi.fn(),
  deleteSalaryRecord: vi.fn(),
  getProfile: vi.fn(),
  getTaxReliefs: vi.fn(),
  upsertTaxReliefs: vi.fn(),
}));
vi.mock('@/features/salary/actions/salary-actions', () => actions);
vi.mock('@/features/salary/actions/relief-actions', () => actions);
vi.mock('@/features/profile/actions/profile-actions', () => actions);

function mount(ui: React.ReactNode, staleTime = 0) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime },
      mutations: { retry: false },
    },
  });
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  actions.getSalaryRecords.mockResolvedValue([]);
  actions.getTaxReliefs.mockResolvedValue([]);
  actions.getProfile.mockResolvedValue({
    birthYear: 1990,
    isNsman: true,
    residencyStatus: 'resident',
  });
  actions.upsertSalaryRecord.mockResolvedValue(undefined);
  actions.deleteSalaryRecord.mockResolvedValue(undefined);
  actions.upsertTaxReliefs.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('uses saved SRS relief in both projected salary tax displays', async () => {
  actions.getProfile.mockResolvedValue({
    birthYear: 1990,
    isNsman: false,
    residencyStatus: 'resident',
  });
  actions.getTaxReliefs.mockResolvedValue([{ reliefKey: 'srs', amount: 100 }]);
  const records = [salaryRow(`${new Date().getFullYear()}-01`, 5000, 0)];
  mount(
    <>
      <section aria-label="Summary cards">
        <SalarySummaryCards records={records} />
      </section>
      <section aria-label="Salary details">
        <SalarySummary records={records} />
      </section>
    </>,
    5 * 60 * 1000
  );
  const cards = screen.getByRole('region', { name: 'Summary cards' });
  const details = screen.getByRole('region', { name: 'Salary details' });
  await waitFor(() =>
    expect(within(cards).getByText('$1,033')).toBeInTheDocument()
  );
  expect(within(details).getByText('$1,033.00')).toBeInTheDocument();
  expect(actions.getTaxReliefs).toHaveBeenCalledTimes(1);
});

it('associates the month label with its input and names each line field', async () => {
  mount(<SalaryFormDialog open onOpenChange={vi.fn()} />);
  const month = screen.getByLabelText('Month');
  await userEvent.click(screen.getByText('Month', { selector: 'label' }));
  expect(month).toHaveFocus();
  expect(
    screen.getByRole('spinbutton', { name: 'Line 1 amount' })
  ).toBeEnabled();
  expect(screen.getByRole('textbox', { name: 'Line 1 label' })).toBeEnabled();
});

it('keeps salary dialog label targets distinct across mounted instances', () => {
  mount(
    <>
      <SalaryFormDialog open onOpenChange={vi.fn()} />
      <SalaryFormDialog open onOpenChange={vi.fn()} />
    </>
  );
  const dialogs = screen.getAllByRole('dialog', { hidden: true });
  const ids: string[] = [];
  for (const dialog of dialogs) {
    for (const name of ['Month']) {
      const label = within(dialog).getByText(name, { selector: 'label' });
      const target = label.getAttribute('for');
      expect(target).toBeTruthy();
      const input = dialog.querySelector(`[id="${target}"]`);
      expect(input).toBeTruthy();
      ids.push(target!);
    }
  }
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(2);
});

describe('salary recording through real forms and queries', () => {
  it('prefills a new record with the latest salary lines and drops bonus lines', async () => {
    actions.getSalaryRecords.mockResolvedValue([
      salaryRow('2026-01', 4000, 0),
      salaryRow('2026-02', 4200, 500),
    ]);
    mount(<SalaryFormDialog open onOpenChange={vi.fn()} />);
    await waitFor(() =>
      expect(
        screen.getByRole('spinbutton', { name: 'Line 1 amount' })
      ).toHaveValue(4200)
    );
    expect(screen.getByRole('textbox', { name: 'Line 1 label' })).toHaveValue(
      'Salary'
    );
    expect(
      screen.queryByRole('spinbutton', { name: 'Line 2 amount' })
    ).toBeNull();
  });

  it('warns that saving a new record replaces an existing month', async () => {
    actions.getSalaryRecords.mockResolvedValue([salaryRow('2026-02', 4200, 0)]);
    mount(<SalaryFormDialog open onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Month'), {
      target: { value: '2026-02' },
    });
    expect(
      await screen.findByText(
        '2026-02 already has a record. Saving replaces it.'
      )
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Month'), {
      target: { value: '2026-03' },
    });
    expect(screen.queryByText(/already has a record/)).toBeNull();
  });

  it('keeps tax calculations unavailable until a missing profile is completed', async () => {
    actions.getProfile.mockResolvedValue(null);
    mount(
      <>
        <SalarySummaryCards records={[salaryRow('2026-01', 5000, 0)]} />
        <SalarySummary records={[]} />
      </>
    );
    expect(
      await screen.findByRole('link', { name: 'Complete profile' })
    ).toBeTruthy();
    expect(
      screen.getByText('Complete your profile for tax estimates')
    ).toBeTruthy();
    expect(screen.queryByText('Estimated Annual')).toBeNull();
    expect(screen.getByText('Current Salary')).toBeTruthy();
  });

  it('retries a failed profile read before revealing tax estimates', async () => {
    actions.getProfile
      .mockRejectedValueOnce(new Error('private profile error'))
      .mockResolvedValue({
        birthYear: 1990,
        residencyStatus: 'resident',
        isNsman: false,
      });
    mount(<SalarySummary records={[]} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Retry tax profile' })
    );
    expect(await screen.findByText('Estimated Annual')).toBeTruthy();
    expect(
      screen.getByText(/CPF assumes age 55 and below and full employee rates/)
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Resident personal reliefs, including CPF, are capped at SGD 80,000/
      )
    ).toBeTruthy();
    expect(screen.queryByText('private profile error')).toBeNull();
  });
  it('saves entered month and numeric salary, then closes only after the write finishes', async () => {
    let finish!: () => void;
    actions.upsertSalaryRecord.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const close = vi.fn();
    mount(<SalaryFormDialog open onOpenChange={close} />);
    fireEvent.change(screen.getByLabelText('Month'), {
      target: { value: '2026-03' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
    const inputs = screen.getAllByRole('spinbutton');
    fireEvent.change(inputs[0], { target: { value: '5000.25' } });
    fireEvent.change(inputs[1], { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(actions.upsertSalaryRecord).toHaveBeenCalledWith(
        savedMonth('2026-03', 5000.25, 300)
      )
    );
    expect(close).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    finish();
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  });

  it('loads an edit without allowing the month to change and retains the form after a failed write', async () => {
    actions.getSalaryRecord.mockResolvedValue(salaryRow('2026-02', 4000, 100));
    actions.upsertSalaryRecord.mockRejectedValue(new Error('offline'));
    const close = vi.fn();
    mount(<SalaryFormDialog open editId="2026-02" onOpenChange={close} />);
    await waitFor(() =>
      expect(
        (screen.getAllByRole('spinbutton')[0] as HTMLInputElement).value
      ).toBe('4000')
    );
    expect((screen.getByLabelText('Month') as HTMLInputElement).disabled).toBe(
      true
    );
    fireEvent.change(screen.getAllByRole('spinbutton')[1], {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() =>
      expect(actions.upsertSalaryRecord).toHaveBeenCalledWith(
        savedMonth('2026-02', 4000, 0)
      )
    );
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Update' }) as HTMLButtonElement)
          .disabled
      ).toBe(false)
    );
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(close).toHaveBeenCalledWith(false);
  });

  it('retries a failed record read before displaying editable amounts', async () => {
    actions.getSalaryRecord
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(salaryRow('2026-01', 2500, 0));
    mount(<SalaryFormDialog open editId="2026-01" onOpenChange={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(
        (screen.getAllByRole('spinbutton')[0] as HTMLInputElement).value
      ).toBe('2500')
    );
  });

  it('paginates latest first, edits the selected row, and refreshes history after confirmed deletion', async () => {
    let records: SalaryData[] = Array.from({ length: 11 }, (_, i) =>
      salaryRow(
        `2026-${String(i + 1).padStart(2, '0')}`,
        1000 + i,
        i === 10 ? 500 : 0
      )
    );
    actions.getSalaryRecords.mockImplementation(async () => records);
    actions.deleteSalaryRecord.mockImplementation(async (id: string) => {
      records = records.filter((r) => r.id !== id);
    });
    const edit = vi.fn();
    mount(<SalaryTable onEdit={edit} />);
    const first = await screen.findByText('Nov 2026');
    const row = first.closest('tr')!;
    expect(within(row).getByText('$1,510.00')).toBeTruthy();
    fireEvent.click(
      within(row).getByRole('button', { name: 'Edit salary record' })
    );
    expect(edit).toHaveBeenCalledWith('2026-11');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Jan 2026')).toBeTruthy();
    expect(screen.queryByText('Nov 2026')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    fireEvent.click(
      within(screen.getByText('Nov 2026').closest('tr')!).getByRole('button', {
        name: 'Delete salary record',
      })
    );
    expect(screen.getByRole('dialog').textContent).toContain(
      'the record for Nov 2026?'
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /^Delete$/,
      })
    );
    await waitFor(() => expect(screen.queryByText('Nov 2026')).toBeNull());
    expect(actions.deleteSalaryRecord).toHaveBeenCalledWith('2026-11');
  });

  it('keeps the dialog open with a failure message when deletion fails', async () => {
    actions.getSalaryRecords.mockResolvedValue([salaryRow('2026-11', 1000, 0)]);
    actions.deleteSalaryRecord.mockRejectedValue(new Error('boom'));
    mount(<SalaryTable />);
    const row = (await screen.findByText('Nov 2026')).closest('tr')!;
    fireEvent.click(
      within(row).getByRole('button', { name: 'Delete salary record' })
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /^Delete$/,
      })
    );
    expect(
      await within(screen.getByRole('dialog')).findByText(
        'Failed to delete salary record'
      )
    ).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'Failed to delete salary record'
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /cancel/i,
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(
      within(row).getByRole('button', { name: 'Delete salary record' })
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an empty history rather than invented salary records', async () => {
    mount(<SalaryTable />);
    expect(await screen.findByText('No salary records yet')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('salary calculations and relief controls', () => {
  it('changes child count and parent arrangement, omits disabled reliefs, and clears standard amounts', async () => {
    actions.getTaxReliefs.mockResolvedValue([
      { reliefKey: 'child', amount: 8000 },
      { reliefKey: 'parent', amount: 9000 },
      { reliefKey: 'spouse', amount: 2000 },
    ]);
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: vi.fn(),
      configurable: true,
    });
    mount(
      <TaxReliefsDialog
        open
        onOpenChange={vi.fn()}
        earnedIncomeRelief={1000}
        isNsman={true}
        onSaveNsman={vi.fn()}
        isNonResident={false}
      />
    );
    const child = (
      await screen.findByRole('checkbox', { name: 'Qualifying Child Relief' })
    ).closest('div.flex') as HTMLElement;
    fireEvent.keyDown(within(child).getByRole('combobox'), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: /^3$/ }));
    expect(within(child).getByText('$12,000.00')).toBeTruthy();
    const parent = screen
      .getByRole('checkbox', { name: 'Parent Relief' })
      .closest('div.flex') as HTMLElement;
    fireEvent.keyDown(within(parent).getByRole('combobox'), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Not staying' }));
    expect(within(parent).getByText('$5,500.00')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Qualifying Child Relief' })
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Parent Relief' }));
    const spouse = screen
      .getByRole('checkbox', { name: 'Spouse Relief' })
      .closest('div.flex') as HTMLElement;
    fireEvent.change(within(spouse).getByRole('textbox'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(actions.upsertTaxReliefs).toHaveBeenCalledWith(
        new Date().getFullYear(),
        [{ reliefKey: 'spouse', amount: 0 }]
      )
    );
  });

  it('shows zero-income summaries without annualizing absent records', async () => {
    mount(
      <>
        <SalarySummaryCards records={[]} />
        <SalarySummary records={[]} />
      </>
    );
    expect(
      await screen.findByText('No salary data for this year')
    ).toBeTruthy();
    expect(
      screen.getByText(`No records for ${new Date().getFullYear()}`)
    ).toBeTruthy();
    expect(
      screen.getByText('Based on 0 recorded month(s); provisional AW ceiling')
    ).toBeTruthy();
  });

  it('applies the loaded non-resident profile to summaries and hides resident relief actions', async () => {
    actions.getProfile.mockResolvedValue({
      birthYear: 1960,
      isNsman: false,
      residencyStatus: 'non_resident',
    });
    mount(
      <SalarySummary
        records={[salaryRow(`${new Date().getFullYear()}-01`, 5000, 0)]}
      />
    );
    await screen.findByText('Estimated Annual');
    await waitFor(() =>
      expect(screen.queryAllByRole('button', { name: 'Reliefs' })).toHaveLength(
        0
      )
    );
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Relief breakdown' })[0]
    );
    expect(screen.getByText('No personal reliefs')).toBeTruthy();
    expect(
      screen.getByText(
        'Non-resident employment: higher of 15% or resident rates'
      )
    ).toBeTruthy();
  });
  it('excludes older years from YTD and annualizes only the current records', async () => {
    const year = new Date().getFullYear();
    mount(
      <>
        <SalarySummaryCards
          records={[
            salaryRow(`${year - 1}-12`, 99999, 99999),
            salaryRow(`${year}-01`, 5000, 1000),
          ]}
        />
        <SalarySummary records={[salaryRow(`${year}-01`, 5000, 1000)]} />
      </>
    );
    expect(screen.getByText('$6,000')).toBeTruthy();
    expect(screen.getByText('$72,000')).toBeTruthy();
    await screen.findByText('Estimated Annual');
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Relief breakdown' })[0]
    );
    expect(await screen.findByText('Earned Income Relief')).toBeTruthy();
    expect(screen.getByText('NSMan Relief')).toBeTruthy();
  });

  it('persists enabled standard and child relief amounts through actual controls', async () => {
    const confirm = vi.fn();
    const close = vi.fn();
    mount(
      <TaxReliefsDialog
        open
        onOpenChange={close}
        earnedIncomeRelief={1000}
        isNsman={false}
        onSaveNsman={vi.fn()}
        isNonResident={false}
        onConfirm={confirm}
      />
    );
    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'Spouse Relief' })
    );
    const spouse = screen
      .getByRole('checkbox', { name: 'Spouse Relief' })
      .closest('div.flex')!;
    fireEvent.change(within(spouse as HTMLElement).getByRole('textbox'), {
      target: { value: '2500' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Qualifying Child Relief' })
    );
    expect(screen.getByText('$7,500.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(actions.upsertTaxReliefs).toHaveBeenCalledWith(
      new Date().getFullYear(),
      [
        { reliefKey: 'spouse', amount: 2500 },
        { reliefKey: 'child', amount: 4000 },
      ]
    );
    expect(confirm).toHaveBeenLastCalledWith([
      { label: 'Spouse Relief', amount: 2500 },
      { label: 'Qualifying Child Relief', amount: 4000 },
    ]);
  });

  it('does not offer resident relief edits to a non-resident', async () => {
    mount(
      <TaxReliefsDialog
        open
        onOpenChange={vi.fn()}
        earnedIncomeRelief={0}
        isNsman={false}
        onSaveNsman={vi.fn()}
        isNonResident
      />
    );
    expect(
      await screen.findByText(
        /Non-resident employment uses the higher of 15% or resident rates/
      )
    ).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
  });
});

it('calculates recorded CPF per month rather than annualising the OW ceiling', async () => {
  const year = new Date().getFullYear();
  mount(<SalarySummary records={[salaryRow(`${year}-01`, 20000, 0)]} />);
  const title = await screen.findByText(`Recorded YTD (${year})`);
  const card = title.closest('[data-slot="card"]');
  expect(card).not.toBeNull();
  expect(within(card as HTMLElement).getByText('-$1,600.00')).toBeTruthy();
  expect(
    screen.getByText(/eligibility and PR-stage rates are not established/)
  ).toBeTruthy();
  expect(screen.queryByText(`True Annual (${year})`)).toBeNull();
});

it('preserves gross income when the CPF rules for a future year are unsupported', async () => {
  const year = vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2030);
  try {
    mount(
      <>
        <SalarySummary records={[salaryRow('2030-01', 5000, 0)]} />
        <SalarySummaryCards records={[salaryRow('2030-01', 5000, 0)]} />
      </>
    );
    expect(
      await screen.findByText('Tax and CPF estimates unavailable')
    ).toBeTruthy();
    expect(screen.getByText('CPF estimate unavailable')).toBeTruthy();
    expect(screen.getByText('$60,000')).toBeTruthy();
    expect(screen.queryByText('Infinity')).toBeNull();
  } finally {
    year.mockRestore();
  }
});

it('withholds projected tax as well as recorded estimates for duplicate salary months', async () => {
  const year = new Date().getFullYear();
  const records = [
    salaryRow(`${year}-01`, 5000, 0),
    salaryRow(`${year}-01`, 5000, 0),
  ];
  mount(
    <>
      <SalarySummary records={records} />
      <SalarySummaryCards records={records} />
    </>
  );
  expect(
    await screen.findByText('Tax and CPF estimates unavailable')
  ).toBeTruthy();
  expect(screen.getByText('CPF estimate unavailable')).toBeTruthy();
  expect(screen.queryByText('Projected annual gross')).toBeNull();
});

it('withholds overflowing income projections rather than formatting infinity', async () => {
  const year = new Date().getFullYear();
  mount(
    <SalarySummaryCards
      records={[salaryRow(`${year}-01`, Number.MAX_VALUE, Number.MAX_VALUE)]}
    />
  );
  await screen.findByText('CPF estimate unavailable');
  expect(screen.queryByText(/∞|Infinity/)).toBeNull();
  expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
});

describe('saved relief readiness across salary displays', () => {
  function displays() {
    const records = [salaryRow(`${new Date().getFullYear()}-01`, 5000, 0)];
    actions.getProfile.mockResolvedValue({
      birthYear: 1990,
      isNsman: false,
      residencyStatus: 'resident',
    });
    return mount(
      <>
        <section aria-label="Summary cards">
          <SalarySummaryCards records={records} />
        </section>
        <section aria-label="Salary details">
          <SalarySummary records={records} />
        </section>
      </>,
      5 * 60 * 1000
    );
  }

  async function expectTax(card: string, detail: string) {
    await waitFor(() =>
      expect(
        within(
          screen.getByRole('region', { name: 'Summary cards', hidden: true })
        ).getByText(card)
      ).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(
        within(
          screen.getByRole('region', { name: 'Salary details', hidden: true })
        ).getByText(detail)
      ).toBeInTheDocument()
    );
  }

  it('retains gross income while a delayed saved relief read withholds tax', async () => {
    let resolve!: (rows: { reliefKey: string; amount: number }[]) => void;
    actions.getTaxReliefs.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    displays();
    await screen.findByText('Loading saved tax reliefs');
    expect(screen.getAllByText('$5,000').length).toBeGreaterThan(0);
    expect(screen.queryByText('$1,040')).toBeNull();
    expect(screen.queryByText('$1,033')).toBeNull();
    resolve([{ reliefKey: 'srs', amount: 100 }]);
    await expectTax('$1,033', '$1,033.00');
    expect(actions.getTaxReliefs).toHaveBeenCalledTimes(1);
  });

  it('retries a failed relief read without re-reading the profile', async () => {
    actions.getTaxReliefs
      .mockRejectedValueOnce(new Error('fixture'))
      .mockResolvedValue([{ reliefKey: 'srs', amount: 100 }]);
    displays();
    await screen.findByText('Saved tax reliefs unavailable');
    expect(screen.queryByText('$1,040')).toBeNull();
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Retry tax reliefs' })[0]
    );
    await expectTax('$1,033', '$1,033.00');
    expect(actions.getTaxReliefs).toHaveBeenCalledTimes(2);
    expect(actions.getProfile).toHaveBeenCalledTimes(1);
  });

  it('withholds cached estimates after a failed refresh and recovers with new saved values', async () => {
    actions.getTaxReliefs
      .mockResolvedValueOnce([{ reliefKey: 'srs', amount: 100 }])
      .mockRejectedValueOnce(new Error('fixture'))
      .mockResolvedValue([{ reliefKey: 'srs', amount: 200 }]);
    const { client } = displays();
    await expectTax('$1,033', '$1,033.00');
    await client.refetchQueries({
      queryKey: ['tax-reliefs', new Date().getFullYear()],
    });
    await screen.findByText('Saved tax reliefs unavailable');
    expect(
      client.getQueryData(['tax-reliefs', new Date().getFullYear()])
    ).toEqual([{ reliefKey: 'srs', amount: 100 }]);
    expect(screen.queryByText('$1,033')).toBeNull();
    expect(screen.queryByText('$1,033.00')).toBeNull();
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Retry tax reliefs' })[0]
    );
    await expectTax('$1,026', '$1,026.00');
  });

  it('does not restore a late saved relief response after unmount and cache clear', async () => {
    let resolve!: (rows: { reliefKey: string; amount: number }[]) => void;
    const response = new Promise<{ reliefKey: string; amount: number }[]>(
      (done) => {
        resolve = done;
      }
    );
    actions.getTaxReliefs.mockReturnValue(response);
    const { client, unmount } = displays();
    await screen.findByText('Loading saved tax reliefs');
    expect(actions.getTaxReliefs).toHaveBeenCalledTimes(1);
    unmount();
    client.clear();
    resolve([{ reliefKey: 'srs', amount: 100 }]);
    await response;
    expect(
      client.getQueryData(['tax-reliefs', new Date().getFullYear()])
    ).toBeUndefined();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('treats a successful empty relief list as confirmed zero', async () => {
    displays();
    await expectTax('$1,040', '$1,040.00');
    expect(actions.getTaxReliefs).toHaveBeenCalledTimes(1);
  });

  it('does not suppress non-resident estimates for an irrelevant relief failure', async () => {
    actions.getTaxReliefs.mockRejectedValue(new Error('fixture'));
    const records = [salaryRow(`${new Date().getFullYear()}-01`, 5000, 0)];
    actions.getProfile.mockResolvedValue({
      birthYear: 1990,
      isNsman: false,
      residencyStatus: 'non_resident',
    });
    mount(
      <>
        <section aria-label="Summary cards">
          <SalarySummaryCards records={records} />
        </section>
        <section aria-label="Salary details">
          <SalarySummary records={records} />
        </section>
      </>,
      5 * 60 * 1000
    );
    await expectTax('$9,000', '$9,000.00');
    expect(
      screen.queryByRole('button', { name: 'Retry tax reliefs' })
    ).toBeNull();
  });

  it('keeps canceled and failed drafts out of estimates and refreshes both displays after saving', async () => {
    let saved = [{ reliefKey: 'srs', amount: 100 }];
    actions.getTaxReliefs.mockImplementation(async () => saved);
    actions.upsertTaxReliefs
      .mockRejectedValueOnce(new Error('fixture'))
      .mockImplementation(async (_year: number, rows: typeof saved) => {
        saved = rows;
      });
    displays();
    await expectTax('$1,033', '$1,033.00');
    fireEvent.click(screen.getByRole('button', { name: 'Edit tax reliefs' }));
    const checkbox = await screen.findByRole('checkbox', {
      name: 'SRS Relief',
    });
    const row = checkbox.closest('.flex')!;
    fireEvent.change(within(row as HTMLElement).getByRole('textbox'), {
      target: { value: '200' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await expectTax('$1,033', '$1,033.00');
    expect(actions.upsertTaxReliefs).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit tax reliefs' }));
    // Closing discarded the first draft, so the amount is entered again.
    const reopened = (
      await screen.findByRole('checkbox', { name: 'SRS Relief' })
    ).closest('.flex') as HTMLElement;
    expect(within(reopened).getByRole('textbox')).toHaveValue('100');
    fireEvent.change(within(reopened).getByRole('textbox'), {
      target: { value: '200' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(actions.upsertTaxReliefs).toHaveBeenCalledTimes(1)
    );
    await expectTax('$1,033', '$1,033.00');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await expectTax('$1,026', '$1,026.00');
    expect(actions.upsertTaxReliefs).toHaveBeenLastCalledWith(
      new Date().getFullYear(),
      [{ reliefKey: 'srs', amount: 200 }]
    );
    expect(actions.getTaxReliefs).toHaveBeenCalledTimes(2);
  });
});

describe('tax reliefs total and pencil', () => {
  const edit = () => screen.queryByRole('button', { name: 'Edit tax reliefs' });
  const profile = (over: Record<string, unknown> = {}) => ({
    birthYear: 1990,
    isNsman: true,
    residencyStatus: 'resident',
    ...over,
  });

  it('is the only way to open the reliefs dialog for a resident', async () => {
    actions.getTaxReliefs.mockResolvedValue([
      { reliefKey: 'srs', amount: 100 },
    ]);
    mount(<SalarySummary records={[]} />);
    // 1,000 earned income + 1,500 NSman + 100 SRS.
    expect(await screen.findAllByText('-$2,600.00')).toHaveLength(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('button', { name: /reliefs/i })).toHaveLength(1);
    fireEvent.click(edit()!);
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('closes the breakdown with the total the row shows', async () => {
    mount(<SalarySummary records={[]} />);
    const trigger = (
      await screen.findAllByRole('button', { name: 'Relief breakdown' })
    )[0];
    // 1,000 earned income + 1,500 NSman, on the row of each column.
    expect(screen.getAllByText('-$2,500.00')).toHaveLength(2);
    fireEvent.click(edit()!);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.contains(edit())).toBe(false);
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Close',
      })
    );
    fireEvent.click(trigger);
    const closing = screen.getByText('Requested reliefs (excluding CPF)');
    expect(closing.parentElement!.textContent).toContain('-$2,500.00');
  });

  it('gives a non-resident no total or pencil', async () => {
    actions.getProfile.mockResolvedValue(
      profile({ residencyStatus: 'non_resident' })
    );
    mount(<SalarySummary records={[]} />);
    const triggers = await screen.findAllByRole('button', {
      name: 'Relief breakdown',
    });
    expect(
      triggers[0].closest('[data-slot="accordion-item"]')!.textContent
    ).toBe('Relief breakdown');
    expect(edit()).toBeNull();
    fireEvent.click(triggers[0]);
    expect(screen.getByText('No personal reliefs')).toBeTruthy();
  });

  it('waits for the reliefs before offering the pencil', async () => {
    actions.getTaxReliefs.mockReturnValue(new Promise(() => {}));
    mount(<SalarySummary records={[]} />);
    expect(
      await screen.findByText('Loading your saved tax reliefs…')
    ).toBeTruthy();
    expect(edit()).toBeNull();
  });

  it('offers retry instead of the pencil when the reliefs fail to load', async () => {
    actions.getTaxReliefs.mockRejectedValue(new Error('private detail'));
    mount(<SalarySummary records={[]} />);
    expect(
      await screen.findByRole('button', { name: 'Retry tax reliefs' })
    ).toBeTruthy();
    expect(edit()).toBeNull();
  });

  it('still allows editing when the estimate is unsupported', async () => {
    const year = new Date().getFullYear();
    // A negative month is outside what the CPF estimate supports.
    mount(<SalarySummary records={[salaryRow(`${year}-01`, -5000, 0)]} />);
    expect(
      await screen.findByText('Tax and CPF estimates unavailable')
    ).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: 'Edit tax reliefs' })
    ).toHaveLength(1);
    fireEvent.click(edit()!);
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });
});
