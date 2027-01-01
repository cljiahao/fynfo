// @vitest-environment jsdom
import { AdvancedSection } from '@/app/dashboard/settings/_sections/advanced-section';
import { ApplePaySheet } from '@/app/dashboard/spending/apple-pay-sheet';
import {
  ADD_EXPENSE_BUTTON_ID,
  APPLE_PAY_SETUP_BUTTON_ID,
} from '@/app/dashboard/spending/spending-views';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ query: '', replace: vi.fn() }));
const actions = vi.hoisted(() => ({
  listCaptureKeys: vi.fn(),
  createCaptureKeyAction: vi.fn(),
  revokeCaptureKeyAction: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ replace: nav.replace }),
}));
vi.mock('@/features/capture-keys/actions/capture-keys-actions', () => actions);
vi.mock('@/features/expenses', async () => ({
  ApplePaySetup: (
    await import('@/features/expenses/components/apple-pay-setup')
  ).ApplePaySetup,
}));
vi.mock('@/features/investment-api', () => ({
  CallersManager: () => <p>callers</p>,
}));

const KEY = {
  id: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-12-23T00:00:00Z',
  lastUsedAt: null,
};
const SECRET = 'fynfo_cap_test-secret';

beforeEach(() => {
  nav.query = 'setup=apple-pay';
  nav.replace.mockReset();
  actions.listCaptureKeys.mockReset().mockResolvedValue([]);
  actions.createCaptureKeyAction
    .mockReset()
    .mockResolvedValue({ ok: true, keyId: 'k', secret: SECRET, reset: false });
  actions.revokeCaptureKeyAction
    .mockReset()
    .mockResolvedValue({ ok: true, discarded: 0 });
});
afterEach(cleanup);

// The page's buttons that the sheet can hand focus back to.
function renderSheet(
  buttonIds: string[] = [ADD_EXPENSE_BUTTON_ID, APPLE_PAY_SETUP_BUTTON_ID]
) {
  const client = new QueryClient();
  const tree = () => (
    <QueryClientProvider client={client}>
      {buttonIds.map((id) => (
        <button key={id} id={id}>
          {id}
        </button>
      ))}
      <ApplePaySheet />
    </QueryClientProvider>
  );
  const view = render(tree());
  return { rerender: () => view.rerender(tree()) };
}

const sheet = () => screen.queryByRole('dialog', { name: 'Apple Pay setup' });

async function tryToDismiss(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard('{Escape}');
  await user.click(
    document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]')!
  );
}

describe('Apple Pay setup sheet', () => {
  it('shows the intro, then the key card, then the steps open', async () => {
    renderSheet();
    const create = await screen.findByRole('button', { name: 'Create key' });
    const steps = screen.getByText('Set up the Apple Pay Shortcut');
    expect(steps.closest('details')).toHaveAttribute('open');
    expect(create.compareDocumentPosition(steps)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(sheet()).toHaveTextContent('with the key card above');
  });

  it('returns focus to the Apple Pay setup button on close', async () => {
    const { rerender } = renderSheet();
    nav.query = '';
    rerender();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: APPLE_PAY_SETUP_BUTTON_ID })
      ).toHaveFocus()
    );
  });

  it('returns focus to Add expense when the button is not on the page', async () => {
    const { rerender } = renderSheet([ADD_EXPENSE_BUTTON_ID]);
    nav.query = '';
    rerender();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: ADD_EXPENSE_BUTTON_ID })
      ).toHaveFocus()
    );
  });

  it('closes to the same tab when no key is showing', async () => {
    nav.query = 'view=rules&setup=apple-pay';
    renderSheet();
    await userEvent.keyboard('{Escape}');
    expect(nav.replace).toHaveBeenCalledWith('/dashboard/spending?view=rules', {
      scroll: false,
    });
  });

  it('cannot be dismissed while a new key shows, and can after Done', async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Create key' }));
    await screen.findByTestId('capture-key-secret');
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    await tryToDismiss(user);
    expect(nav.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('capture-key-secret')).toHaveTextContent(SECRET);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(nav.replace).toHaveBeenCalledWith('/dashboard/spending', {
      scroll: false,
    });
  });

  it('stays open through browser Back until Done', async () => {
    const user = userEvent.setup();
    const { rerender } = renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Create key' }));
    await screen.findByTestId('capture-key-secret');
    nav.query = '';
    rerender();
    expect(screen.getByTestId('capture-key-secret')).toHaveTextContent(SECRET);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sheet()).toBeNull());
  });

  it('revokes an existing key', async () => {
    actions.listCaptureKeys.mockResolvedValue([KEY]);
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Revoke' }));
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(actions.revokeCaptureKeyAction).toHaveBeenCalledWith({
        keyId: KEY.id,
        discardPending: false,
      })
    );
  });
});

describe('Settings, Advanced', () => {
  it('keeps API callers and has no Apple Pay card', () => {
    render(<AdvancedSection />);
    expect(screen.getByText('callers')).toBeInTheDocument();
    expect(screen.queryByText(/Apple Pay/)).toBeNull();
  });
});
