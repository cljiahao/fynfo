// @vitest-environment jsdom
import type { ImportedExpenseInput } from '@/features/expenses/lib/import-expense';
import { ImportActionBar } from '@/features/import-review/components/import-action-bar';
import { StatementReconciliationNotice } from '@/features/import-review/components/statement-reconciliation-notice';
import { StatementRowCard } from '@/features/import-review/components/statement-row-card';
import { useStatementSave } from '@/features/import-review/hooks/use-statement-save';
import {
  parseStatementLines,
  positionedStatementLines,
} from '@/features/import-review/lib/statement-parser';
import type { PositionedStatementText } from '@/features/import-review/types';
import { AmountVisibilityProvider } from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock('@/features/expenses', async () => ({
  ...(await import('@/features/expenses/lib/import-expense')),
  ...(await import('@/features/expenses/constants')),
  getExpenses: api.read,
  getExpensesInRange: api.read,
  insertImportedExpenses: api.save,
}));

const period = { from: '2026-10-01', to: '2026-10-31' };

function rowItems(
  y: number,
  name: string,
  amount: string,
  confidence?: number
): PositionedStatementText[] {
  const extra = confidence === undefined ? {} : { confidence };
  return [
    { text: '01 OCT', x: 40, y, ...extra },
    { text: name, x: 120, y, ...extra },
    { text: amount, x: 500, y, ...extra },
  ];
}

function review(scan: boolean) {
  const items = [
    { text: 'UOB SGD billed', x: 40, y: 700 },
    ...rowItems(600, 'CLEAR SHOP', '10.00', scan ? 95 : undefined),
    ...rowItems(580, 'BLURRY SHOP', '20.00', scan ? 79 : undefined),
  ];
  const rows = parseStatementLines(
    positionedStatementLines(items, 1),
    'uob',
    period
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const hook = renderHook(() => useStatementSave(rows, 'uob', period), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { rows, ...hook };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.read.mockResolvedValue([]);
  api.save.mockImplementation(async (inputs: ImportedExpenseInput[]) =>
    inputs.map(({ id }) => ({ id, status: 'confirmed' }))
  );
});
afterEach(cleanup);

describe('flagged OCR rows', () => {
  it('are skipped by select all and need a per-row confirm before ticking', () => {
    const { rows, result } = review(true);
    const [clear, blurry] = rows;
    act(() => result.current.selectExpenses(rows));
    expect(result.current.selection).toEqual([clear.id]);

    act(() => result.current.toggle(blurry));
    expect(result.current.selection).toEqual([clear.id]);
    expect(result.current.needsConfirmation(blurry)).toBe(true);

    act(() => result.current.confirmRow(blurry));
    expect(result.current.isConfirmed(blurry.id)).toBe(true);
    act(() => result.current.toggle(blurry));
    expect(result.current.selection).toEqual([clear.id, blurry.id]);
  });

  it('join select all once confirmed, and stay out until then', () => {
    const { rows, result } = review(true);
    const [clear, blurry] = rows;
    act(() => result.current.selectExpenses(rows));
    expect(result.current.selection).toEqual([clear.id]);

    act(() => result.current.confirmRow(blurry));
    act(() => result.current.selectExpenses(rows));
    expect(result.current.selection).toEqual([clear.id, blurry.id]);
  });

  it('import once confirmed and ticked', async () => {
    const { rows, result } = review(true);
    act(() => result.current.confirmRow(rows[1]));
    act(() => result.current.toggle(rows[1]));
    await act(() => result.current.compare());
    await act(() => result.current.save());
    expect(api.save).toHaveBeenCalledTimes(1);
    const sent = api.save.mock.calls[0][0] as ImportedExpenseInput[];
    expect(sent.map(({ description }) => description)).toEqual(['BLURRY SHOP']);
  });

  it('never confirms an unflagged row', () => {
    const { rows, result } = review(true);
    act(() => result.current.confirmRow(rows[0]));
    expect(result.current.isConfirmed(rows[0].id)).toBe(false);
    expect(result.current.needsConfirmation(rows[0])).toBe(false);
  });
});

describe('text-layer imports', () => {
  it('have no flags and select every row', () => {
    const { rows, result } = review(false);
    expect(rows.every((row) => row.confidence === undefined)).toBe(true);
    act(() => result.current.selectExpenses(rows));
    expect(result.current.selection).toHaveLength(2);
    expect(rows.some((row) => result.current.needsConfirmation(row))).toBe(
      false
    );
  });
});

function withPrivacy(node: ReactNode) {
  return <AmountVisibilityProvider>{node}</AmountVisibilityProvider>;
}

describe('reconciliation notice', () => {
  it('says when the statement has no total to check', () => {
    render(
      withPrivacy(
        <StatementReconciliationNotice
          reconciliation={{
            status: 'unchecked',
            scanned: true,
            matchedRowIds: new Set(),
          }}
          rowNumber={() => 1}
          onGoToRow={() => {}}
        />
      )
    );
    expect(screen.getByRole('status').textContent).toBe(
      'This statement has no total to check'
    );
  });

  it('shows the difference on a mismatch and jumps to the target row', () => {
    const onGoToRow = vi.fn();
    render(
      withPrivacy(
        <StatementReconciliationNotice
          reconciliation={{
            status: 'mismatch',
            scanned: true,
            matchedRowIds: new Set(),
            mismatches: [
              {
                totalCents: 3000,
                parsedCents: 2950,
                differenceCents: -50,
                targetRowId: 'r16',
              },
            ],
          }}
          rowNumber={() => 16}
          onGoToRow={onGoToRow}
        />
      )
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(
      "Differs from the bank's total by SGD 0.50"
    );
    expect(alert.textContent).toContain('Select all is off');
    expect(alert.textContent).toContain('difference -SGD 0.50');
    fireEvent.click(screen.getByRole('button', { name: 'Go to row 16' }));
    expect(onGoToRow).toHaveBeenCalledWith('r16');
  });

  it('says when the lines match the bank total', () => {
    render(
      withPrivacy(
        <StatementReconciliationNotice
          reconciliation={{
            status: 'matched',
            scanned: false,
            matchedRowIds: new Set(),
          }}
          rowNumber={() => 1}
          onGoToRow={() => {}}
        />
      )
    );
    expect(screen.getByRole('status').textContent).toBe(
      "Matches the bank's total"
    );
  });
});

describe('action bar with a blocked select all', () => {
  function bar(blocked: boolean) {
    const { result } = review(true);
    render(
      withPrivacy(
        <ImportActionBar
          save={result.current}
          eligibleCount={1}
          onSelectAll={() => {}}
          selectAllBlocked={blocked}
        />
      )
    );
  }

  it('disables select all', () => {
    bar(true);
    expect(
      (screen.getByRole('button', { name: /select all/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('keeps select all on when not blocked', () => {
    bar(false);
    expect(
      (screen.getByRole('button', { name: /select all/i }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
  });
});

describe('flagged row card', () => {
  function card(confirmed: boolean) {
    const { rows } = review(true);
    const row = {
      ...rows[1],
      review: { issues: [], suggestions: [] },
    } as unknown as Parameters<typeof StatementRowCard>[0]['row'];
    const save = new Proxy(
      {
        isConfirmed: () => confirmed,
        isRemoved: () => false,
        locked: () => false,
        busy: false,
        matchFor: () => undefined,
        resolutionFor: () => undefined,
        inputFor: () => null,
        selection: [],
      },
      { get: (target, key) => (target as never)[key] ?? (() => undefined) }
    ) as unknown as Parameters<typeof StatementRowCard>[0]['save'];
    const noop = vi.fn();
    render(
      <AmountVisibilityProvider>
        <StatementRowCard
          row={row}
          number={2}
          isSelected={false}
          controlId="t"
          bank="uob"
          hasRuleDraft={false}
          save={save}
          merchant={{ rules: [], canEdit: false } as never}
          onFocus={noop}
          onCompare={noop}
          onRestore={noop}
          onRemove={noop}
          onCreateRule={noop}
          onEdit={noop}
          onClassify={noop}
          onSplit={noop}
          peopleSuggestions={[]}
          onApplySuggestion={noop}
          describeRow={() => ({}) as never}
          onJumpToRow={noop}
        />
      </AmountVisibilityProvider>
    );
    return document.getElementById(`t-${row.id}-card`);
  }

  it('shows the warning box until confirmed', () => {
    card(false);
    expect(screen.getByText(/Check against statement/)).toBeTruthy();
  });

  it('swaps the box for a border and an accessible cue once confirmed', () => {
    const fieldset = card(true);
    expect(screen.queryByText(/Check against statement/)).toBeNull();
    expect(fieldset?.className).toContain('border-warning');
    expect(screen.getByText('Confirmed against statement')).toBeTruthy();
  });
});
