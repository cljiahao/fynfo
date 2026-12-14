// @vitest-environment jsdom
import type { SnapshotRecord } from '@/features/assets/types';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { ExportDataCard } from '@/features/profile/components/export-data-card';
import { useExportData } from '@/features/profile/hooks/use-export-data';
import { openBackup } from '@/features/profile/lib/backup-envelope';
import type { ExportData } from '@/features/profile/lib/export-data';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

vi.mock('@/features/profile/actions/restore-actions', () => ({
  restorePersonalData: vi.fn(),
}));

function renderCard() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ExportDataCard />
    </QueryClientProvider>
  );
}

const state = vi.hoisted(() => ({
  profile: vi.fn(),
  snapshots: vi.fn(),
  expenses: vi.fn(),
  salary: vi.fn(),
  taxReliefs: vi.fn(),
  trades: vi.fn(),
  dividends: vi.fn(),
  plannerSettings: vi.fn(),
  scenarios: vi.fn(),
  merchantRules: vi.fn(),
  recurringTemplates: vi.fn(),
  cardMap: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/features/assets', () => ({
  getScenarios: state.scenarios,
  getPlannerSettings: state.plannerSettings,
  getSnapshots: state.snapshots,
}));
vi.mock('@/features/equity', () => ({
  getTrades: state.trades,
  getDividends: state.dividends,
}));
vi.mock('@/features/expenses', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/expenses')>()),
  getExpenses: state.expenses,
  getCardMap: state.cardMap,
}));
vi.mock('@/features/salary', () => ({
  getAllTaxReliefs: state.taxReliefs,
  getSalaryRecords: state.salary,
}));
vi.mock('@/features/recurring-expenses/actions/recurring-actions', () => ({
  getRecurringRulebook: state.recurringTemplates,
  mutateRecurringRulebook: vi.fn(),
}));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: state.merchantRules,
  saveMerchantRulebook: vi.fn(),
}));
vi.mock('@/features/profile/actions/profile-actions', () => ({
  getProfile: state.profile,
}));
vi.mock('sonner', () => ({
  toast: { success: state.success, error: state.error },
}));

const EMPTY: ExportData = {
  profile: null,
  snapshots: [],
  expenses: [],
  salary: [],
  taxReliefs: [],
  trades: [],
  dividends: [],
  plannerSettings: null,
  scenarios: [],
  merchantRules: [],
  recurringTemplates: [],
  cardMap: [],
};
const NONEMPTY: ExportData = {
  cardMap: [
    {
      walletCard: 'Synthetic Wallet Card',
      bank: 'dbs',
      cardLabel: 'Synthetic Card',
    },
  ],
  recurringTemplates: [
    {
      definition: {
        id: '13800000-0000-4000-8000-000000000003',
        name: 'Synthetic monthly bill',
        enabled: true,
        preferredDay: 31,
        startMonth: '2026-01',
        endMonth: null,
        cents: 2500,
        category: 'bills',
        item: 'Synthetic merchant',
        info: '',
      },
      archived: true,
      occurrences: [
        {
          month: '2026-02',
          requestId: '13800000-0000-4000-8000-000000000004',
          outcome: 'confirmed',
          expense: {
            id: '13800000-0000-4000-8000-000000000005',
            date: '2026-03-01',
            category: 'bills',
            item: 'Original merchant',
            info: 'Frozen receipt',
            cents: 2450,
          },
        },
      ],
    },
  ],
  merchantRules: [
    {
      id: '851af27a-e752-4aa5-8294-44b02bd911ca',
      label: 'Synthetic market',
      enabled: true,
      matchMode: 'exact',
      matchText: 'MARKET',
      bank: null,
      displayName: 'Market',
      category: 'groceries',
    },
  ],
  scenarios: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      creationRequestId: '22222222-2222-4222-8222-222222222222',
      revision: '9007199254740993',
      createdAt: '2026-10-10T00:00:00.000Z',
      updatedAt: '2026-10-10T00:00:00.000Z',
      payload: {
        schemaVersion: 1,
        name: 'Synthetic scenario',
        model: 'allocation-flat-cpf-v1',
        currency: 'SGD',
        capturedAt: '2026-10-10T00:00:00.000Z',
        inputs: {
          salary: 5000,
          expenses: 1000,
          emergencyMonths: 3.5,
          warChestMonths: 9,
          titheEnabled: false,
          tithePctInput: 10,
          allowanceEnabled: true,
          allowancePctInput: 5,
          currentSavings: -100,
          currentBonds: 200,
        },
      },
    },
  ],
  profile: { birthYear: 1990, isNsman: false, residencyStatus: 'resident' },
  snapshots: [
    {
      id: '2026-01',
      entries: [
        { category: 'savings', account: 'Synthetic account', amount: 123.45 },
      ],
    },
  ],
  expenses: [
    {
      id: 'fixture-expense',
      date: '2026-01-02',
      type: 'shopping',
      item: 'Fixture item',
      info: 'Fixture note',
      amount: 10.5,
      splitType: 'shared',
      splits: [{ person: 'Fixture person', amount: 5.25, settled: false }],
    },
  ],
  salary: [salaryRow('2026-01', 5000.25, 100.5)],
  taxReliefs: [{ year: 2026, reliefKey: 'fixture-relief', amount: 100.25 }],
  trades: [
    {
      id: 'fixture-trade',
      date: '2026-01-01',
      broker: 'Fixture broker',
      ticker: 'ABC',
      action: 'buy',
      shares: 2,
      price: 50.25,
      fees: 1.25,
      isCdp: true,
      isPO: false,
    },
  ],
  dividends: [
    {
      id: 'fixture-dividend',
      ticker: 'ABC',
      date: '2026-01-03',
      amount: 12.34,
      currency: 'USD',
    },
  ],
  plannerSettings: {
    emergencyMonths: 3,
    warChestMonths: 6,
    titheEnabled: false,
    tithePct: 10,
    allowanceEnabled: true,
    allowancePct: 5,
  },
};
const PASS = 'synthetic passphrase 1';
const DOMAINS = Object.keys(EMPTY) as Array<keyof ExportData>;
const download = vi.fn((_blob: Blob) => 'blob:fixture-export');
const revoke = vi.fn();
function seed(data: ExportData) {
  for (const domain of DOMAINS)
    state[domain].mockResolvedValue(
      domain === 'merchantRules'
        ? {
            id: '851af27a-e752-4aa5-8294-44b02bd911ca',
            revision: '12',
            payload: {
              schemaVersion: 1,
              requestId: 'ff65feb2-8ffa-427c-a057-8779580f162f',
              rules: data.merchantRules,
            },
          }
        : domain === 'recurringTemplates'
          ? {
              id: '13800000-0000-4000-8000-000000000001',
              revision: '9007199254740993',
              payload: {
                schemaVersion: 1,
                requestId: '13800000-0000-4000-8000-000000000002',
                templates: data.recurringTemplates,
              },
            }
          : data[domain]
    );
}
function readBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  seed(EMPTY);
  download.mockReturnValue('blob:fixture-export');
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: download,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: revoke,
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  ['empty', EMPTY],
  ['all eleven nonempty domains', NONEMPTY],
])(
  'downloads versioned %s export without changing values',
  async (_label, data) => {
    seed(data);
    const view = renderHook(() => useExportData());
    await act(async () => {
      await view.result.current.exportData(PASS);
    });
    const parsed: unknown = await openBackup(
      await readBlob(download.mock.calls[0][0]),
      PASS
    );
    expect(parsed).toEqual({
      version: 7,
      app: 'fynfo',
      exportedAt: expect.any(String),
      data,
    });
    for (const domain of DOMAINS) expect(state[domain]).toHaveBeenCalledOnce();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith('blob:fixture-export');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(state.success).toHaveBeenCalledWith('Data exported');
    expect(state.error).not.toHaveBeenCalled();
    expect(view.result.current.isExporting).toBe(false);
  }
);

it('omits internal snapshot identity and lossless revision from the export', async () => {
  seed(NONEMPTY);
  const versioned: SnapshotRecord = {
    ...NONEMPTY.snapshots[0],
    snapshotId: 'fixture-parent',
    revision: '9007199254740993',
  };
  state.snapshots.mockResolvedValue([versioned]);
  const view = renderHook(() => useExportData());
  await act(async () => {
    await view.result.current.exportData(PASS);
  });
  const parsed: unknown = await openBackup(
    await readBlob(download.mock.calls[0][0]),
    PASS
  );
  expect(parsed).toEqual({
    version: 7,
    app: 'fynfo',
    exportedAt: expect.any(String),
    data: NONEMPTY,
  });
});

it.each(DOMAINS)(
  'rejects failed %s read without a partial download or private error',
  async (domain) => {
    seed(NONEMPTY);
    state[domain].mockRejectedValueOnce(new Error('private upstream detail'));
    const view = renderHook(() => useExportData());
    await act(async () => {
      await view.result.current.exportData(PASS);
    });
    expect(download).not.toHaveBeenCalled();
    expect(state.success).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith(
      'Export failed. Make sure your vault is unlocked.'
    );
    expect(view.result.current.isExporting).toBe(false);
    await act(async () => {
      await view.result.current.exportData(PASS);
    });
    expect(download).toHaveBeenCalledOnce();
  }
);

it.each(['resolved', 'rejected'])(
  'suppresses late %s completion after vault unmount',
  async (kind) => {
    let finish: () => void = () => {};
    state.profile.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          finish = () =>
            kind === 'resolved'
              ? resolve(null)
              : reject(new Error('private pending detail'));
        })
    );
    const view = renderHook(() => useExportData());
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = view.result.current.exportData(PASS);
    });
    view.unmount();
    await act(async () => {
      finish();
      await pending;
    });
    expect(download).not.toHaveBeenCalled();
    expect(state.success).not.toHaveBeenCalled();
    expect(state.error).not.toHaveBeenCalled();
  }
);

it('prevents same-tick overlapping exports while reads are pending', async () => {
  let finish: (value: null) => void = () => {};
  state.profile.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = renderHook(() => useExportData());
  let pending: Promise<void> = Promise.resolve();
  act(() => {
    pending = view.result.current.exportData(PASS);
    void view.result.current.exportData(PASS);
  });
  expect(state.profile).toHaveBeenCalledOnce();
  await act(async () => {
    finish(null);
    await pending;
  });
  expect(download).toHaveBeenCalledOnce();
  expect(view.result.current.isExporting).toBe(false);
});

it('releases temporary download resources after click failure and permits retry', async () => {
  vi.mocked(HTMLAnchorElement.prototype.click).mockImplementationOnce(() => {
    throw new Error('private browser detail');
  });
  const view = renderHook(() => useExportData());
  await act(async () => {
    await view.result.current.exportData(PASS);
  });
  expect(revoke).toHaveBeenCalledWith('blob:fixture-export');
  expect(document.querySelector('a[download]')).toBeNull();
  expect(state.success).not.toHaveBeenCalled();
  expect(state.error).toHaveBeenCalledWith(
    'Export failed. Make sure your vault is unlocked.'
  );
  expect(view.result.current.isExporting).toBe(false);
  await act(async () => {
    await view.result.current.exportData(PASS);
  });
  expect(state.success).toHaveBeenCalledOnce();
});

it('explains material export limitations beside the existing action', () => {
  renderCard();
  expect(screen.getByText(/saved planning scenarios/)).not.toBeVisible();
  fireEvent.click(screen.getByText(/What.s included/));
  expect(screen.getByText(/saved planning scenarios/)).toBeVisible();
  expect(screen.getByText(/Household data is not included/)).toBeVisible();
  expect(screen.getByText(/cannot be read/)).toBeVisible();
  expect(screen.getByText(/Do not edit records while exporting/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Export my data' })).toBeEnabled();
});

it('blocks a hidden export before reading any domain', async () => {
  const view = renderHook(
    () => ({ visibility: useAmountVisibility(), exporter: useExportData() }),
    { wrapper: AmountVisibilityProvider }
  );
  act(() => view.result.current.visibility.hideAmounts());
  await act(async () => view.result.current.exporter.exportData(PASS));
  for (const domain of DOMAINS) expect(state[domain]).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
});

it.each([false, true])(
  'suppresses pending download after Hide, even when Show follows: %s',
  async (showAgain) => {
    let finish: (value: null) => void = () => undefined;
    state.profile.mockImplementationOnce(
      () =>
        new Promise<null>((resolve) => {
          finish = resolve;
        })
    );
    const view = renderHook(
      () => ({ visibility: useAmountVisibility(), exporter: useExportData() }),
      { wrapper: AmountVisibilityProvider }
    );
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = view.result.current.exporter.exportData(PASS);
    });
    act(() => {
      view.result.current.visibility.hideAmounts();
      if (showAgain) view.result.current.visibility.showAmounts();
    });
    await act(async () => {
      finish(null);
      await pending;
    });
    expect(download).not.toHaveBeenCalled();
    expect(state.success).not.toHaveBeenCalled();
    act(() => view.result.current.visibility.showAmounts());
    await act(async () => view.result.current.exporter.exportData(PASS));
    expect(download).toHaveBeenCalledOnce();
  }
);

it('rejects short and mismatched passphrases before exporting', async () => {
  renderCard();
  fireEvent.click(screen.getByRole('button', { name: 'Export my data' }));
  const submit = screen.getByRole('button', { name: 'Encrypt and export' });
  const [pass, confirm] = screen.getAllByLabelText(/passphrase/i);
  fireEvent.change(pass, { target: { value: 'too short' } });
  fireEvent.change(confirm, { target: { value: 'too short' } });
  expect(submit).toBeDisabled();
  fireEvent.change(pass, { target: { value: 'long enough passphrase' } });
  expect(submit).toBeDisabled();
  expect(screen.getByText('Passphrases do not match.')).toBeVisible();
  fireEvent.change(confirm, { target: { value: 'long enough passphrase' } });
  expect(submit).toBeEnabled();
  await act(async () => {
    fireEvent.click(submit);
  });
  await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
});
