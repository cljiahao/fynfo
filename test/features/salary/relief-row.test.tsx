// @vitest-environment jsdom
import { TooltipProvider } from '@/components/ui/tooltip';
import { ReliefRow } from '@/features/salary/components/relief-row';
import { RELIEF_CATALOG } from '@/features/salary/constants';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

// A plain (non-countable, non-variant) relief from the catalog.
const standardDef = RELIEF_CATALOG.find((d) => !d.maxCount && !d.variants)!;

function renderRow(onUpdate = vi.fn()) {
  render(
    <TooltipProvider>
      <ReliefRow def={standardDef} state={undefined} onUpdate={onUpdate} />
    </TooltipProvider>
  );
  return onUpdate;
}

describe('ReliefRow', () => {
  it('renders the relief label', () => {
    renderRow();
    expect(screen.getByText(standardDef.label)).toBeInTheDocument();
  });

  it('calls onUpdate with enabled=true when the checkbox is toggled', async () => {
    const onUpdate = renderRow();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onUpdate).toHaveBeenCalledWith({ enabled: true });
  });
});

it('names a standard relief amount and retains its disabled state and numeric update', () => {
  const update = vi.fn();
  const def = RELIEF_CATALOG.find((entry) => entry.key === 'srs')!;
  const view = render(
    <TooltipProvider>
      <ReliefRow def={def} state={undefined} onUpdate={update} />
    </TooltipProvider>
  );
  expect(
    screen.getByRole('textbox', { name: def.label + ' amount (SGD)' })
  ).toBeDisabled();
  view.rerender(
    <TooltipProvider>
      <ReliefRow
        def={def}
        state={{ enabled: true, amount: 100, count: 1, variant: '' }}
        onUpdate={update}
      />
    </TooltipProvider>
  );
  const input = screen.getByRole('textbox', {
    name: def.label + ' amount (SGD)',
  });
  expect(input).toHaveValue('100');
  fireEvent.change(input, { target: { value: '200' } });
  expect(update).toHaveBeenCalledWith({ amount: 200 });
});

it.each(['child', 'parent'] as const)(
  'names the %s relief selection and preserves its disabled/default value',
  async (key) => {
    const update = vi.fn();
    const def = RELIEF_CATALOG.find((entry) => entry.key === key)!;
    render(
      <TooltipProvider>
        <ReliefRow def={def} state={undefined} onUpdate={update} />
      </TooltipProvider>
    );
    const name = def.label + (key === 'child' ? ' count' : ' option');
    const control = screen.getByRole('combobox', { name });
    expect(control).toBeDisabled();
    expect(control).toHaveTextContent(
      key === 'child' ? '1' : 'Staying with you'
    );
    await userEvent.click(screen.getByRole('checkbox', { name: def.label }));
    expect(update).toHaveBeenCalledWith(
      key === 'child'
        ? { enabled: true, count: 1, amount: 4000 }
        : { enabled: true, variant: 'staying', amount: 9000 }
    );
  }
);

it('gives repeated relief checkboxes distinct native label targets', () => {
  render(
    <TooltipProvider>
      <ReliefRow def={standardDef} state={undefined} onUpdate={vi.fn()} />
      <ReliefRow def={standardDef} state={undefined} onUpdate={vi.fn()} />
    </TooltipProvider>
  );
  const controls = screen.getAllByRole('checkbox', { name: standardDef.label });
  expect(controls[0].id).not.toBe(controls[1].id);
  const labels = screen
    .getAllByText(standardDef.label)
    .map((text) => text.closest('label')!);
  expect(labels[0]).toHaveAttribute('for', controls[0].id);
  expect(labels[1]).toHaveAttribute('for', controls[1].id);
});

it('routes a second relief label click to that mounted row', async () => {
  const first = vi.fn(),
    second = vi.fn();
  render(
    <TooltipProvider>
      <section aria-label="First relief">
        <ReliefRow def={standardDef} state={undefined} onUpdate={first} />
      </section>
      <section aria-label="Second relief">
        <ReliefRow def={standardDef} state={undefined} onUpdate={second} />
      </section>
    </TooltipProvider>
  );
  await userEvent.click(
    within(screen.getByRole('region', { name: 'Second relief' })).getByText(
      standardDef.label
    )
  );
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledWith({ enabled: true });
});

it('keeps a typed "0" so "0.5" can be entered, and an emptied field stores 0', async () => {
  const updates: number[] = [];
  function Harness() {
    const [state, setState] = useState({
      enabled: true,
      amount: 100,
      count: 1,
      variant: '',
    });
    return (
      <TooltipProvider>
        <ReliefRow
          def={standardDef}
          state={state}
          onUpdate={(patch) => {
            if (patch.amount !== undefined) updates.push(patch.amount);
            setState((s) => ({ ...s, ...patch }));
          }}
        />
      </TooltipProvider>
    );
  }
  render(<Harness />);
  const input = screen.getByRole('textbox', {
    name: standardDef.label + ' amount (SGD)',
  });
  await userEvent.clear(input);
  expect(input).toHaveValue('');
  expect(updates.at(-1)).toBe(0);
  await userEvent.type(input, '0.5');
  expect(input).toHaveValue('0.5');
  expect(updates.at(-1)).toBe(0.5);
});

function EditableRow({ onAmount }: { onAmount: (amount: number) => void }) {
  const [state, setState] = useState({
    enabled: true,
    amount: 0,
    count: 1,
    variant: '',
  });
  return (
    <TooltipProvider>
      <ReliefRow
        def={standardDef}
        state={state}
        onUpdate={(update) => {
          if (update.amount !== undefined) onAmount(update.amount);
          setState((current) => ({ ...current, ...update }));
        }}
      />
    </TooltipProvider>
  );
}

it.each([
  ['1,200', '1200', 1200],
  ['$1,200', '1200', 1200],
  ['S$12', '12', 12],
])('reads the typed relief %s', async (text, shown, amount) => {
  const user = userEvent.setup();
  const onAmount = vi.fn();
  render(<EditableRow onAmount={onAmount} />);
  await user.type(screen.getByRole('textbox'), text);
  await user.tab();
  expect(screen.getByRole('textbox')).toHaveValue(shown);
  expect(onAmount).toHaveBeenLastCalledWith(amount);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each(['US$12', '12 dollars', '1,20'])(
  'counts the unreadable relief %s as 0 and says so',
  async (text) => {
    const user = userEvent.setup();
    const onAmount = vi.fn();
    render(<EditableRow onAmount={onAmount} />);
    await user.type(screen.getByRole('textbox'), text);
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveValue(text);
    expect(onAmount).toHaveBeenLastCalledWith(0);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  }
);
