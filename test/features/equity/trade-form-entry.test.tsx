// @vitest-environment jsdom
import { TradeFormDialog } from '@/features/equity/components/trade-form';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { selectValue } from '../import-review/select-helpers';

const api = vi.hoisted(() => ({
  getTrades: vi.fn(),
  createTrade: vi.fn(),
  updateTrade: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/features/equity/actions/equity-actions', () => api);
vi.mock('sonner', () => ({
  toast: { success: api.success, error: api.error },
}));

beforeEach(() => {
  vi.resetAllMocks();
  api.getTrades.mockResolvedValue([{ id: 'a', ticker: 'D05', market: 'SG' }]);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const user = userEvent.setup();
  const client = new QueryClient();
  let hideAmounts = () => {};
  function HideHandle() {
    ({ hideAmounts } = useAmountVisibility());
    return null;
  }
  const dialog = (open: boolean) => (
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <HideHandle />
        <TradeFormDialog open={open} onOpenChange={vi.fn()} />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  const view = render(dialog(true));
  return {
    user,
    show: (open: boolean) => view.rerender(dialog(open)),
    hide: () => act(() => hideAmounts()),
  };
}

type User = ReturnType<typeof userEvent.setup>;

async function chooseTicker(user: User, name: RegExp) {
  await user.click(screen.getByRole('combobox', { name: 'Ticker' }));
  await user.click(await screen.findByRole('option', { name }));
}

/** A priced trade on a broker with a fee formula. */
async function fillCalculable(user: User) {
  await selectValue(screen.getByLabelText('Broker'), 'Moomoo');
  await user.type(screen.getByLabelText('Shares'), '100');
  await user.type(screen.getByLabelText('Price per Share'), '10');
  await chooseTicker(user, /D05/);
}

const fees = () => screen.getByLabelText('Fees') as HTMLInputElement;

it('keeps a typed fee when the ticker or shares change', async () => {
  const { user } = setup();
  await user.type(fees(), '7.5');
  await fillCalculable(user);
  await user.type(screen.getByLabelText('Shares'), '0');
  expect(fees()).toHaveValue('7.5');
});

it('calculates the fee again once the box is cleared', async () => {
  const { user } = setup();
  await fillCalculable(user);
  const calculated = fees().value;
  expect(calculated).not.toBe('');
  await user.clear(fees());
  await user.type(fees(), '7.5');
  await user.clear(fees());
  await user.type(screen.getByLabelText('Price per Share'), '0');
  expect(Number(fees().value)).toBeGreaterThan(0);
  expect(fees()).not.toHaveValue('7.5');

  await user.clear(fees());
  await user.tab();
  expect(Number(fees().value)).toBeGreaterThan(0);
});

it('saves the calculated fee on Enter in a cleared box', async () => {
  const { user } = setup();
  await fillCalculable(user);
  const calculated = Number(fees().value);
  await user.clear(fees());
  await user.type(fees(), '{Enter}');
  await waitFor(() => expect(api.createTrade).toHaveBeenCalled());
  expect(api.createTrade.mock.calls[0][0].fees).toBe(calculated);
});

it('saves a typed zero fee as zero', async () => {
  const { user } = setup();
  await user.type(fees(), '0');
  await fillCalculable(user);
  await user.type(fees(), '{Enter}');
  await waitFor(() => expect(api.createTrade).toHaveBeenCalled());
  expect(api.createTrade.mock.calls[0][0].fees).toBe(0);
});

it('calculates again for a new trade after reopening', async () => {
  const { user, show } = setup();
  await user.type(fees(), '7.5');
  show(false);
  show(true);
  await fillCalculable(user);
  expect(Number(fees().value)).toBeGreaterThan(0);
  expect(fees()).not.toHaveValue('7.5');
});

it('names a missing new ticker and saves nothing', async () => {
  const { user } = setup();
  await chooseTicker(user, /Add new ticker/);
  await user.type(screen.getByLabelText('New ticker'), '  ');
  await user.type(screen.getByLabelText('Shares'), '10');
  await user.type(screen.getByLabelText('Price per Share'), '5');
  await user.click(screen.getByRole('button', { name: 'Add Trade' }));
  expect(await screen.findByText('Enter a ticker')).toBeInTheDocument();
  expect(screen.getByLabelText('New ticker')).toHaveAttribute(
    'aria-invalid',
    'true'
  );
  expect(api.error).toHaveBeenCalledWith('Please fill in all required fields');
  expect(api.createTrade).not.toHaveBeenCalled();

  await user.type(screen.getByLabelText('New ticker'), 'A');
  expect(screen.queryByText('Enter a ticker')).not.toBeInTheDocument();
});

it('shows the ticker message with the shares and price messages', async () => {
  const { user } = setup();
  await user.click(screen.getByRole('button', { name: 'Add Trade' }));
  expect(await screen.findByText('Enter a ticker')).toBeInTheDocument();
  expect(screen.getByText('Shares must be greater than 0')).toBeInTheDocument();
  expect(screen.getByText('Price must be greater than 0')).toBeInTheDocument();
  expect(api.createTrade).not.toHaveBeenCalled();
});

it.each(['12 dollars', 'US$12', '1,20'])(
  'does not save a trade with the unreadable fee %s',
  async (text) => {
    const { user } = setup();
    await fillCalculable(user);
    await user.clear(fees());
    await user.type(fees(), text);
    await user.tab();
    expect(fees()).toHaveValue(text);
    expect(fees()).toBeInvalid();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number only');

    await user.click(screen.getByRole('button', { name: 'Add Trade' }));
    await user.type(fees(), '{Enter}');
    expect(fees()).toHaveValue(text);
    expect(api.createTrade).not.toHaveBeenCalled();
  }
);

it('saves grouped and dollar-signed figures as numbers', async () => {
  const { user } = setup();
  await selectValue(screen.getByLabelText('Broker'), 'Moomoo');
  await user.type(screen.getByLabelText('Shares'), '1,200');
  await user.type(screen.getByLabelText('Price per Share'), '$1,200');
  await chooseTicker(user, /D05/);
  await user.clear(fees());
  await user.type(fees(), '$7.5');
  await user.click(screen.getByRole('button', { name: 'Add Trade' }));
  await waitFor(() => expect(api.createTrade).toHaveBeenCalled());
  expect(api.createTrade.mock.calls[0][0]).toMatchObject({
    shares: 1200,
    price: 1200,
    fees: 7.5,
  });
});

const price = () => screen.getByLabelText('Price per Share');

it.each(['US$12', '12 dollars', '1,20'])(
  'does not fill over the unreadable fee %s',
  async (text) => {
    const { user } = setup();
    await user.type(fees(), text);
    await fillCalculable(user);
    await user.type(price(), '0');
    await selectValue(screen.getByLabelText('Broker'), 'DBS Vickers');

    expect(fees()).toHaveValue(text);
    expect(fees()).toBeInvalid();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number only');
    await user.click(screen.getByRole('button', { name: 'Add Trade' }));
    expect(api.createTrade).not.toHaveBeenCalled();
  }
);

it('calculates the fee again once unreadable text is cleared', async () => {
  const { user } = setup();
  await fillCalculable(user);
  await user.clear(fees());
  await user.type(fees(), 'US$12');
  await user.clear(fees());
  await user.type(price(), '0');
  expect(Number(fees().value)).toBeGreaterThan(0);
});

it('calculates the fee again after hiding drops unreadable text', async () => {
  const { user, hide } = setup();
  await fillCalculable(user);
  await user.clear(fees());
  await user.type(fees(), 'US$12');
  await user.type(price(), '0');
  expect(fees()).toHaveValue('US$12');

  hide();
  await user.click(screen.getByRole('button', { name: 'Show amounts' }));
  expect(fees()).toHaveValue('');
  await user.type(price(), '0');
  expect(Number(fees().value)).toBeGreaterThan(0);
});

it('calculates for a new trade after closing on unreadable text', async () => {
  const { user, show } = setup();
  await user.type(fees(), 'US$12');
  show(false);
  show(true);
  await fillCalculable(user);
  expect(Number(fees().value)).toBeGreaterThan(0);
});

it('returns focus to what opened it', async () => {
  function Page() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open trade</button>
        <TradeFormDialog open={open} onOpenChange={setOpen} />
      </>
    );
  }
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AmountVisibilityProvider>
        <Page />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  const opener = screen.getByRole('button', { name: 'Open trade' });
  await user.click(opener);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(document.activeElement).toBe(opener));
});
