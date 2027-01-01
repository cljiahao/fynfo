// @vitest-environment jsdom
import {
  EXPENSES_OVERRIDE_STORAGE_KEY,
  useExpensesChoice,
  useExpensesChoiceAtMount,
} from '@/features/assets/hooks/use-expenses-override';
import { act, cleanup, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function fromAnotherTab(value: string) {
  window.localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, value);
  window.dispatchEvent(
    new StorageEvent('storage', { key: EXPENSES_OVERRIDE_STORAGE_KEY })
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useExpensesChoice across callers', () => {
  it('shows one caller what another sets', () => {
    const first = renderHook(() => useExpensesChoice());
    const second = renderHook(() => useExpensesChoice());

    act(() => first.result.current.setChoice(1234));
    expect(second.result.current.choice).toBe(1234);
    expect(window.localStorage.getItem(EXPENSES_OVERRIDE_STORAGE_KEY)).toBe(
      '1234'
    );

    act(() => second.result.current.setChoice('avg12'));
    expect(first.result.current.choice).toBe('avg12');
  });

  it('still works, and keeps the figure, when storage refuses the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const first = renderHook(() => useExpensesChoice());
    const second = renderHook(() => useExpensesChoice());

    act(() => first.result.current.setChoice(2345));
    expect(first.result.current.choice).toBe(2345);
    expect(second.result.current.choice).toBe(2345);
    first.unmount();
    second.unmount();
    expect(renderHook(() => useExpensesChoiceAtMount()).result.current).toBe(
      2345
    );

    vi.restoreAllMocks();
    const later = renderHook(() => useExpensesChoice());
    act(() => later.result.current.setChoice('avg12'));
    expect(later.result.current.choice).toBe('avg12');
  });

  it('follows a change made in another tab', () => {
    const { result } = renderHook(() => useExpensesChoice());
    act(() => fromAnotherTab('3456'));
    expect(result.current.choice).toBe(3456);
  });

  it('keeps the figure read at mount unchanged', () => {
    window.localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, '100');
    const atMount = renderHook(() => useExpensesChoiceAtMount());
    act(() => fromAnotherTab('200'));
    atMount.rerender();
    expect(atMount.result.current).toBe(100);
  });

  it('renders no figure on the server', () => {
    window.localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, '100');
    function Probe() {
      return <>{String(useExpensesChoice().choice)}</>;
    }
    expect(renderToString(<Probe />)).toBe('avg12');
  });
});

describe('useExpensesChoice', () => {
  const stored = () =>
    window.localStorage.getItem(EXPENSES_OVERRIDE_STORAGE_KEY);

  it.each([
    [null, 'avg12'],
    ['avg3', 'avg3'],
    ['2500', 2500],
    ['0', 0],
    ['', 'avg12'],
    ['-1', 'avg12'],
    ['avg6', 'avg12'],
    ['Infinity', 'avg12'],
  ] as const)('reads a stored %j as %j', (raw, expected) => {
    if (raw !== null)
      window.localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, raw);
    const { result } = renderHook(() => useExpensesChoice());
    expect(result.current.choice).toBe(expected);
  });

  it('keeps the three choices exclusive under one key', () => {
    const { result } = renderHook(() => useExpensesChoice());

    act(() => result.current.setChoice('avg3'));
    expect(stored()).toBe('avg3');

    act(() => result.current.setChoice(900));
    expect(result.current.choice).toBe(900);

    act(() => result.current.setChoice('avg12'));
    expect(stored()).toBeNull();
    expect(result.current.choice).toBe('avg12');
  });
});
