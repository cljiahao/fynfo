// @vitest-environment jsdom
import { NumericInput } from '@/components/numeric-input';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

function Harness({ onValue }: { onValue?: (v: number | null) => void }) {
  const [value, setValue] = useState<number | null>(null);
  return (
    <>
      <NumericInput
        aria-label="Shares"
        value={value}
        onValueChange={(next) => {
          setValue(next);
          onValue?.(next);
        }}
      />
      <output data-testid="state">{value === null ? 'null' : value}</output>
    </>
  );
}

afterEach(cleanup);

describe('NumericInput', () => {
  it('shows exactly what is typed without a leading zero', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText('Shares');
    await user.type(input, '3500');
    expect(input).toHaveValue('3500');
    expect(screen.getByTestId('state')).toHaveTextContent('3500');
  });

  it('can be cleared and emits null', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText('Shares');
    await user.type(input, '12');
    await user.clear(input);
    expect(input).toHaveValue('');
    expect(onValue).toHaveBeenLastCalledWith(null);
  });

  it('keeps partial decimals while editing and normalizes on blur', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText('Shares');
    await user.type(input, '1.');
    expect(input).toHaveValue('1.');
    await user.tab();
    expect(input).toHaveValue('1');
  });
});

function Form({
  initial = null,
  currency,
  disabled,
  onSubmit,
  onBlur,
  outside,
}: {
  initial?: number | null;
  currency?: 'SGD' | 'USD';
  disabled?: boolean;
  onSubmit?: () => void;
  onBlur?: () => void;
  outside?: number | null;
}) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
    >
      <NumericInput
        aria-label="Amount"
        currency={currency}
        disabled={disabled}
        value={disabled ? null : value}
        onValueChange={setValue}
        onBlur={onBlur}
      />
      <button type="button" onClick={() => setValue(outside ?? null)}>
        Set from outside
      </button>
      <button type="submit">Save</button>
      <output data-testid="state">{value === null ? 'null' : value}</output>
    </form>
  );
}

const amount = () => screen.getByLabelText('Amount');
const state = () => screen.getByTestId('state');

describe('NumericInput typed amounts', () => {
  it.each([
    ['1,200', undefined, '1200'],
    ['$1,200', undefined, '1200'],
    ['$1,200', 'USD', '1200'],
    ['S$12', 'SGD', '12'],
    ['SGD 12', 'SGD', '12'],
    ['US$12', 'USD', '12'],
    ['1.23456', undefined, '1.23456'],
    ['0', undefined, '0'],
  ] as const)('reads %s in a %s field', async (text, currency, expected) => {
    const user = userEvent.setup();
    render(<Form currency={currency} />);
    await user.type(amount(), text);
    await user.tab();
    expect(amount()).toHaveValue(expected);
    expect(state()).toHaveTextContent(expected);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(amount()).toBeValid();
  });

  it.each([
    ['S$12', undefined],
    ['US$12', undefined],
    ['US$12', 'SGD'],
    ['S$12', 'USD'],
    ['12 dollars', undefined],
    ['1,20', undefined],
  ] as const)('keeps %s in a %s field as an error', async (text, currency) => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onBlur = vi.fn();
    render(<Form currency={currency} onSubmit={onSubmit} onBlur={onBlur} />);
    await user.type(amount(), text);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.tab();
    expect(amount()).toHaveValue(text);
    expect(state()).toHaveTextContent('null');
    expect(amount()).toHaveAttribute('aria-invalid', 'true');
    expect(amount()).toHaveAccessibleDescription(
      screen.getByRole('alert').textContent ?? ''
    );
    expect(onBlur).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('refuses a submit with Enter and shows why', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    await user.type(amount(), '12 dollars{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('accepts the form again once the text is corrected', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    await user.type(amount(), '1,20');
    await user.tab();
    await user.type(amount(), '0');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(state()).toHaveTextContent('1200');
  });

  it('drops unreadable text when the field is disabled to hide it', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Form />);
    await user.type(amount(), '12 dollars');
    await user.tab();

    rerender(<Form disabled />);
    expect(amount()).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    rerender(<Form />);
    expect(amount()).toHaveValue('');
    expect(amount()).toBeValid();
  });

  it('replaces unreadable text with a value set from outside', async () => {
    const user = userEvent.setup();
    render(<Form outside={8} />);
    await user.type(amount(), '12 dollars');
    await user.click(screen.getByRole('button', { name: 'Set from outside' }));
    expect(amount()).toHaveValue('8');
    expect(amount()).toBeValid();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('writes a tiny figure out in full rather than as an exponent', async () => {
    const user = userEvent.setup();
    render(<Form />);
    await user.type(amount(), '0.0000001');
    await user.tab();
    expect(amount()).toHaveValue('0.0000001');
    expect(amount()).toBeValid();
  });
});
