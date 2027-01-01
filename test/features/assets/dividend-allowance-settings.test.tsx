// @vitest-environment jsdom
import { DividendAllowanceSettings } from '@/features/assets/components/dividend-allowance-settings';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getPlannerSettings: vi.fn(),
  saveDividendAllowance: vi.fn(),
}));
vi.mock('@/features/assets/actions/planner-actions', () => api);

const SETTINGS = {
  dividendSpendThresholdPct: 35,
  dividendSpendSharePct: 60,
};
const THRESHOLD = 'Dividend allowance starts at coverage';
const SHARE = 'Share of dividends above it';

function Hider() {
  const { hideAmounts } = useAmountVisibility();
  return <button onClick={hideAmounts}>Hide amounts</button>;
}

function setup(settings: unknown = SETTINGS) {
  api.getPlannerSettings.mockResolvedValue(settings);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <Hider />
        <DividendAllowanceSettings />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  return { ...view, client };
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const save = () =>
  fireEvent.click(
    screen.getByRole('button', { name: 'Save dividend allowance' })
  );

beforeEach(() => {
  window.localStorage.clear();
  api.saveDividendAllowance.mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('DividendAllowanceSettings', () => {
  it('opens from a summary and shows the stored values', async () => {
    const { container } = setup();
    const summary = screen.getByText('Dividend allowance');
    expect(summary.tagName).toBe('SUMMARY');
    fireEvent.click(summary);
    expect(container.querySelector('details')).toHaveAttribute('open');
    await waitFor(() => expect(field(THRESHOLD).value).toBe('35'));
    expect(field(SHARE).value).toBe('60');
  });

  it('shows the defaults when nothing is stored', async () => {
    setup(null);
    await waitFor(() => expect(field(THRESHOLD).value).toBe('25'));
    expect(field(SHARE).value).toBe('50');
  });

  it('saves only on Save, clamped, then refetches the settings', async () => {
    setup();
    await waitFor(() => expect(field(THRESHOLD).value).toBe('35'));
    type(THRESHOLD, '140');
    type(SHARE, '-5');
    expect(api.saveDividendAllowance).not.toHaveBeenCalled();
    api.getPlannerSettings.mockResolvedValue({
      dividendSpendThresholdPct: 100,
      dividendSpendSharePct: 0,
    });
    save();
    await waitFor(() =>
      expect(api.getPlannerSettings).toHaveBeenCalledTimes(2)
    );
    expect(api.saveDividendAllowance).toHaveBeenCalledWith({
      spendThresholdPct: 100,
      spendSharePct: 0,
    });
    expect(field(THRESHOLD).value).toBe('100');
    expect(field(SHARE).value).toBe('0');
  });

  it.each([
    ['keeps the saved value of an emptied field', '', 35],
    ['saves a typed zero', '0', 0],
  ])('%s', async (_name, typed, sent) => {
    setup();
    await waitFor(() => expect(field(THRESHOLD).value).toBe('35'));
    type(THRESHOLD, typed);
    api.getPlannerSettings.mockResolvedValue({
      dividendSpendThresholdPct: sent,
      dividendSpendSharePct: 60,
    });
    save();
    await waitFor(() =>
      expect(api.saveDividendAllowance).toHaveBeenCalledWith({
        spendThresholdPct: sent,
        spendSharePct: 60,
      })
    );
    expect(field(THRESHOLD).value).toBe(String(sent));
  });

  it('keeps what is being typed when the settings refetch', async () => {
    const { client } = setup();
    await waitFor(() => expect(field(THRESHOLD).value).toBe('35'));
    type(THRESHOLD, '4');
    api.getPlannerSettings.mockResolvedValue({
      dividendSpendThresholdPct: 70,
      dividendSpendSharePct: 80,
    });
    await client.invalidateQueries();
    expect(field(THRESHOLD).value).toBe('4');
    expect(field(SHARE).value).toBe('60');
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('down'))],
    ['stores nothing', () => Promise.resolve(false)],
  ])(
    'offers Retry with the values on screen when the save %s',
    async (_name, outcome) => {
      api.saveDividendAllowance.mockImplementationOnce(outcome);
      setup();
      await waitFor(() => expect(field(THRESHOLD).value).toBe('35'));
      type(THRESHOLD, '45');
      save();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not save'
      );
      type(SHARE, '55');
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() =>
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      );
      expect(api.saveDividendAllowance).toHaveBeenLastCalledWith({
        spendThresholdPct: 45,
        spendSharePct: 55,
      });
    }
  );

  it('shows no figure while amounts are hidden', async () => {
    const { container } = setup();
    await waitFor(() => expect(field(THRESHOLD).value).toBe('35'));
    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    for (const label of [THRESHOLD, SHARE]) {
      expect(field(label)).toBeDisabled();
      expect(field(label).value).toBe('');
    }
    expect(
      screen.getByRole('button', { name: 'Save dividend allowance' })
    ).toBeDisabled();
    expect(container.textContent).not.toMatch(/35|60/);
    for (const element of container.querySelectorAll('*')) {
      for (const name of ['aria-label', 'title', 'placeholder', 'value']) {
        expect(element.getAttribute(name) ?? '').not.toMatch(/35|60/);
      }
    }
  });
});
