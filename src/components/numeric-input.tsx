'use client';

import { Input } from '@/components/ui/input';
import type { TypedCurrency } from '@/lib/amount-text';
import { parseNumericInput } from '@/lib/utils/numeric-input';
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react';

type NumericInputProps = Omit<
  ComponentProps<typeof Input>,
  'value' | 'onChange' | 'type' | 'ref'
> & {
  value: number | null;
  onValueChange: (value: number | null) => void;
  /** The currency the field holds; text naming any other one is refused. */
  currency?: TypedCurrency;
  /** Told whether the box holds text the caller's value does not reflect. */
  onUnreadableChange?: (unreadable: boolean) => void;
};

const UNREADABLE = 'Enter a number only, such as 1,200.50';

// Exponent notation is not typed text, so a tiny figure is written out in full.
function toRaw(value: number | null): string {
  if (value === null) return '';
  const text = String(value);
  return text.includes('e')
    ? value.toLocaleString('en-US', {
        useGrouping: false,
        maximumFractionDigits: 20,
      })
    : text;
}

// Keeps the raw text while editing so partial input ("1.", ".5"), an empty field
// and unreadable text are never rewritten into a coerced number by the form state.
export function NumericInput({
  value,
  onValueChange,
  currency,
  onUnreadableChange,
  onBlur,
  onInvalid,
  disabled,
  'aria-invalid': ariaInvalid,
  'aria-describedby': describedBy,
  ...props
}: NumericInputProps) {
  const [raw, setRaw] = useState(() => toRaw(value));
  const [prevValue, setPrevValue] = useState(value);
  const [showError, setShowError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  const unreadable =
    raw.trim() !== '' && parseNumericInput(raw, currency) === null;
  const errorShown = showError && unreadable;

  if (value !== prevValue) {
    setPrevValue(value);
    if (parseNumericInput(raw, currency) !== value) setRaw(toRaw(value));
  }

  // Fields are disabled to hide amounts, and an unreadable figure is still one.
  if (disabled && unreadable && raw !== toRaw(value)) {
    setRaw(toRaw(value));
    setShowError(false);
  }

  // Set while typing, not on blur: Enter submits without leaving the field.
  useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(unreadable ? UNREADABLE : '');
  }, [unreadable]);

  // The cleanup covers a field that goes away while still holding such text.
  useLayoutEffect(() => {
    onUnreadableChange?.(unreadable);
    return () => onUnreadableChange?.(false);
  }, [unreadable, onUnreadableChange]);

  return (
    <div>
      <Input
        {...props}
        ref={inputRef}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={raw}
        aria-invalid={errorShown || ariaInvalid}
        aria-describedby={
          [describedBy, errorShown && errorId].filter(Boolean).join(' ') ||
          undefined
        }
        onChange={(event) => {
          const next = event.target.value;
          setRaw(next);
          setShowError(false);
          const parsed = parseNumericInput(next, currency);
          setPrevValue(parsed);
          onValueChange(parsed);
        }}
        onInvalid={(event) => {
          setShowError(true);
          onInvalid?.(event);
        }}
        onBlur={(event) => {
          if (unreadable) {
            // The caller is not told: a blur handler that fills an empty field
            // would replace the text the owner has to correct.
            setShowError(true);
            return;
          }
          setRaw(toRaw(parseNumericInput(raw, currency)));
          onBlur?.(event);
        }}
      />
      {errorShown && (
        // Takes the input's width without widening it, so a narrow field wraps.
        <p
          id={errorId}
          role="alert"
          className="text-destructive mt-1 w-0 min-w-full text-sm"
        >
          {UNREADABLE}
        </p>
      )}
    </div>
  );
}
