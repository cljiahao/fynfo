// @vitest-environment jsdom
import { CaptureConfirm } from '@/features/expenses/components/capture-confirm';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock('@/features/expenses/actions/capture-actions', () => ({
  captureExpense: mocks.capture,
}));

const at = new Date(Date.now() - 3_600_000).toISOString();

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <CaptureConfirm />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mocks.capture.mockReset();
  mocks.capture.mockResolvedValue({ status: 'saved' });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('CaptureConfirm', () => {
  it('reads the fragment, clears it and saves once on double click', async () => {
    window.history.replaceState(
      null,
      '',
      `/dashboard/expenses/capture#amt=4.50&cur=SGD&merchant=Cafe&card=Visa&cat=food_drink&at=${encodeURIComponent(at)}`
    );
    renderPage();
    expect(window.location.hash).toBe('');
    expect(await screen.findByDisplayValue('4.50')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(mocks.capture).toHaveBeenCalledTimes(1);
    expect(mocks.capture).toHaveBeenCalledWith(
      expect.objectContaining({
        amountCents: 450,
        merchant: 'Cafe',
        type: 'food_drink',
        sgd: true,
        saveAsNew: false,
      })
    );
  });

  it('shows nothing to capture without calling the action', async () => {
    renderPage();
    expect(await screen.findByText('Nothing to capture')).toBeInTheDocument();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('offers save as new after a duplicate', async () => {
    window.history.replaceState(
      null,
      '',
      `/x#amt=4.50&merchant=Cafe&card=Visa&at=${encodeURIComponent(at)}`
    );
    mocks.capture.mockResolvedValueOnce({ status: 'duplicate' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save as new anyway' })
    );
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(mocks.capture).toHaveBeenLastCalledWith(
      expect.objectContaining({ saveAsNew: true })
    );
  });
});
