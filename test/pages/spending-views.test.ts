import {
  parseSpendingExpense,
  parseSpendingSetup,
  parseSpendingView,
  spendingHref,
} from '@/app/dashboard/spending/spending-views';
import { describe, expect, it } from 'vitest';

describe('parseSpendingView', () => {
  it.each(['overview', 'transactions', 'rules'])('accepts %s', (view) => {
    expect(parseSpendingView(view)).toBe(view);
  });

  it.each([null, undefined, '', 'nope', 'Rules'])(
    'falls back to overview for %j',
    (value) => {
      expect(parseSpendingView(value)).toBe('overview');
    }
  );
});

describe('spendingHref views', () => {
  it('omits the default view and keeps add alongside another view', () => {
    expect(spendingHref({ view: 'overview' })).toBe('/dashboard/spending');
    expect(spendingHref({ view: 'rules' })).toBe(
      '/dashboard/spending?view=rules'
    );
    expect(spendingHref({ view: 'transactions', add: 'manual' })).toBe(
      '/dashboard/spending?view=transactions&add=manual'
    );
  });

  it('adds the Apple Pay setup flag and ignores unknown values', () => {
    expect(spendingHref({ setup: 'apple-pay', view: 'rules' })).toBe(
      '/dashboard/spending?view=rules&setup=apple-pay'
    );
    expect(parseSpendingSetup('apple-pay')).toBe('apple-pay');
    expect(parseSpendingSetup('other')).toBeNull();
  });

  it('opens Transactions at one expense whatever view was asked for', () => {
    expect(spendingHref({ expense: 'cap_Ab-9', view: 'rules' })).toBe(
      '/dashboard/spending?view=transactions&expense=cap_Ab-9'
    );
    expect(spendingHref({ expense: 'exp_1_a', add: 'manual' })).toBe(
      '/dashboard/spending?view=transactions&expense=exp_1_a&add=manual'
    );
  });

  it.each(['exp_1_abc', 'cap_Ab-9', '2f1c7d0e-1b2a-4c3d-9e8f-0a1b2c3d4e5f'])(
    'accepts the expense id %s',
    (id) => expect(parseSpendingExpense(id)).toBe(id)
  );

  it.each([null, undefined, '', 'a b', '<x>', 'a&view=rules', 'a'.repeat(65)])(
    'rejects the expense id %j',
    (value) => expect(parseSpendingExpense(value)).toBeNull()
  );

  it('adds the review flag for the Home redirect', () => {
    expect(spendingHref({ review: true })).toBe('/dashboard/spending?review=1');
  });
});
