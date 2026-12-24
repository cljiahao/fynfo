// @vitest-environment jsdom
import { TaxReliefsDialog } from '@/features/salary/components/tax-reliefs-dialog';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  error: false,
  data: [] as { reliefKey: string; amount: number }[],
  refetch: vi.fn(),
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
  toast: vi.fn(),
  saveNsman: vi.fn(),
  hidden: false,
}));
vi.mock('@/features/privacy', () => ({
  AmountsHiddenNotice: () => null,
  useAmountVisibility: () => ({
    hidden: state.hidden,
    mask: (value: string) => (state.hidden ? '••••' : value),
    canReveal: () => !state.hidden,
  }),
}));
vi.mock('@/features/salary/hooks/use-tax-reliefs', () => ({
  useTaxReliefs: () => ({
    data: state.data,
    isLoading: false,
    isError: state.error,
    refetch: state.refetch,
  }),
  useUpsertTaxReliefs: () => ({
    mutate: state.mutate,
    mutateAsync: state.mutateAsync,
  }),
}));
vi.mock('@/features/salary/components/relief-row', () => ({
  ReliefRow: ({
    def,
    state,
    onUpdate,
  }: {
    def: { key: string };
    state: { enabled: boolean; amount: number };
    onUpdate: (update: { enabled: boolean; amount: number }) => void;
  }) =>
    def.key === 'parent' ? (
      <>
        <button onClick={() => onUpdate({ enabled: true, amount: 5500 })}>
          add-parent
        </button>
        <output>{state.enabled ? state.amount : 'no parent'}</output>
      </>
    ) : null,
  ReliefLabel: ({ label }: { label: string }) => <span>{label}</span>,
}));
vi.mock('sonner', () => ({ toast: { error: state.toast } }));
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  state.error = false;
  state.hidden = false;
  state.data = [];
  state.mutateAsync.mockResolvedValue(undefined);
  state.saveNsman.mockResolvedValue(undefined);
});
const props = {
  open: true,
  earnedIncomeRelief: 1000,
  isNsman: false,
  onSaveNsman: state.saveNsman,
  isNonResident: false,
};
const nsmanBox = () => screen.getByRole('checkbox', { name: 'NSMan Relief' });
const addParent = () =>
  fireEvent.click(screen.getByRole('button', { name: 'add-parent' }));
const confirmButton = () => screen.getByRole('button', { name: 'Confirm' });
async function confirmAndSettle() {
  await act(async () => {
    fireEvent.click(confirmButton());
  });
}
it('blocks replacement after failed cached read and retries', () => {
  state.error = true;
  render(<TaxReliefsDialog {...props} onOpenChange={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refetch).toHaveBeenCalledOnce();
});
it('waits for successful save before committing totals and closing', async () => {
  let resolveSave: () => void = () => {};
  state.mutateAsync.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveSave = resolve;
      })
  );
  const close = vi.fn();
  const confirm = vi.fn();
  render(
    <TaxReliefsDialog {...props} onOpenChange={close} onConfirm={confirm} />
  );
  await act(async () => {});
  confirm.mockClear();
  addParent();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(close).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
  await act(async () => resolveSave());
  expect(close).toHaveBeenCalledWith(false);
  expect(confirm).toHaveBeenCalledOnce();
});
it('keeps draft open and totals unchanged on rejection', async () => {
  state.mutateAsync.mockRejectedValue(new Error('private detail'));
  const close = vi.fn();
  const confirm = vi.fn();
  render(
    <TaxReliefsDialog {...props} onOpenChange={close} onConfirm={confirm} />
  );
  await act(async () => {});
  confirm.mockClear();
  addParent();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  await waitFor(() =>
    expect(state.toast).toHaveBeenCalledWith('Could not save your tax reliefs')
  );
  expect(close).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});

it('moves the total with the NSman checkbox before anything is saved', () => {
  render(<TaxReliefsDialog {...props} onOpenChange={vi.fn()} />);
  expect(screen.getAllByText('$1,000.00')).toHaveLength(2);
  fireEvent.click(nsmanBox());
  expect(screen.getByText('$2,500.00')).toBeTruthy();
  fireEvent.click(nsmanBox());
  expect(screen.queryByText('$2,500.00')).toBeNull();
  expect(state.saveNsman).not.toHaveBeenCalled();
});
it.each([
  ['nothing', false, false],
  ['NSman', true, false],
  ['reliefs', false, true],
  ['both', true, true],
])('saves only what changed: %s', async (_, tickNsman, editReliefs) => {
  const close = vi.fn();
  render(<TaxReliefsDialog {...props} onOpenChange={close} />);
  if (tickNsman) fireEvent.click(nsmanBox());
  if (editReliefs) addParent();
  await confirmAndSettle();
  expect(state.saveNsman.mock.calls).toEqual(tickNsman ? [[true]] : []);
  expect(state.mutateAsync.mock.calls).toEqual(
    editReliefs ? [[[{ reliefKey: 'parent', amount: 5500 }]]] : []
  );
  expect(close).toHaveBeenCalledWith(false);
});
it.each(['NSman', 'reliefs'])(
  'keeps the dialog open when the %s save fails and retries only that one',
  async (failing) => {
    const failed = failing === 'NSman' ? state.saveNsman : state.mutateAsync;
    const other = failing === 'NSman' ? state.mutateAsync : state.saveNsman;
    failed.mockRejectedValueOnce(new Error('private detail'));
    const close = vi.fn();
    render(<TaxReliefsDialog {...props} onOpenChange={close} />);
    fireEvent.click(nsmanBox());
    addParent();
    await confirmAndSettle();
    expect(close).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith('Could not save your tax reliefs');
    expect(nsmanBox().getAttribute('aria-checked')).toBe('true');
    await confirmAndSettle();
    expect(failed).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledWith(false);
  }
);
it('sends a saved value again when it is reverted before the retry', async () => {
  state.mutateAsync.mockRejectedValueOnce(new Error('private detail'));
  render(<TaxReliefsDialog {...props} onOpenChange={vi.fn()} />);
  fireEvent.click(nsmanBox());
  addParent();
  await confirmAndSettle();
  fireEvent.click(nsmanBox());
  await confirmAndSettle();
  expect(state.saveNsman.mock.calls).toEqual([[true], [false]]);
});
it('disables the NSman checkbox and saves nothing while amounts are hidden', async () => {
  const onOpenChange = vi.fn();
  const view = render(
    <TaxReliefsDialog {...props} onOpenChange={onOpenChange} />
  );
  fireEvent.click(nsmanBox());
  addParent();
  state.hidden = true;
  view.rerender(<TaxReliefsDialog {...props} onOpenChange={onOpenChange} />);
  expect(nsmanBox()).toHaveProperty('disabled', true);
  await confirmAndSettle();
  expect(state.saveNsman).not.toHaveBeenCalled();
  expect(state.mutateAsync).not.toHaveBeenCalled();
});
it('offers non-residents no NSman row', () => {
  render(<TaxReliefsDialog {...props} isNonResident onOpenChange={vi.fn()} />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByText('NSMan Relief')).toBeNull();
});

function mountDialog() {
  const onOpenChange = vi.fn();
  const element = (over: { open?: boolean; isNsman?: boolean }) => (
    <TaxReliefsDialog {...props} {...over} onOpenChange={onOpenChange} />
  );
  const view = render(element({}));
  return {
    onOpenChange,
    update: (over: { open?: boolean; isNsman?: boolean }) =>
      view.rerender(element(over)),
  };
}
const checked = () => nsmanBox().getAttribute('aria-checked');
const parent = () => screen.getByRole('status').textContent;

it('discards everything entered when closed without Confirm', async () => {
  const { update } = mountDialog();
  fireEvent.click(nsmanBox());
  addParent();
  update({ open: false });
  update({ open: true });
  expect(checked()).toBe('false');
  expect(parent()).toBe('no parent');
  await confirmAndSettle();
  expect(state.saveNsman).not.toHaveBeenCalled();
  expect(state.mutateAsync).not.toHaveBeenCalled();
});
it('discards the entries of a failed save once closed', async () => {
  state.saveNsman.mockRejectedValue(new Error('private detail'));
  const { update } = mountDialog();
  fireEvent.click(nsmanBox());
  await confirmAndSettle();
  update({ open: false });
  update({ open: true });
  expect(checked()).toBe('false');
});
it('opens with values saved elsewhere while it was closed', () => {
  const { update } = mountDialog();
  update({ open: false });
  state.data = [{ reliefKey: 'parent', amount: 9000 }];
  update({ open: false, isNsman: true });
  update({ open: true, isNsman: true });
  expect(checked()).toBe('true');
  expect(parent()).toBe('9000');
});
it('follows a newly saved value while untouched and writes nothing', async () => {
  const { update } = mountDialog();
  state.data = [{ reliefKey: 'parent', amount: 9000 }];
  update({ isNsman: true });
  expect(checked()).toBe('true');
  expect(parent()).toBe('9000');
  await confirmAndSettle();
  expect(state.saveNsman).not.toHaveBeenCalled();
  expect(state.mutateAsync).not.toHaveBeenCalled();
});
it('keeps entries through a refetch and compares them with the new saved value', async () => {
  const { update } = mountDialog();
  fireEvent.click(nsmanBox());
  fireEvent.click(nsmanBox());
  addParent();
  state.data = [{ reliefKey: 'parent', amount: 9000 }];
  update({ isNsman: true });
  expect(checked()).toBe('false');
  expect(parent()).toBe('5500');
  await confirmAndSettle();
  expect(state.saveNsman.mock.calls).toEqual([[false]]);
  expect(state.mutateAsync.mock.calls).toEqual([
    [[{ reliefKey: 'parent', amount: 5500 }]],
  ]);
});
it('cannot be dismissed while a save is in flight', async () => {
  let resolveSave: () => void = () => {};
  state.saveNsman.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveSave = resolve;
      })
  );
  const { onOpenChange } = mountDialog();
  fireEvent.click(nsmanBox());
  await confirmAndSettle();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(onOpenChange).not.toHaveBeenCalled();
  await act(async () => resolveSave());
  expect(onOpenChange.mock.calls).toEqual([[false]]);
});
