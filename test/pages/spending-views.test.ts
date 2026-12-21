import {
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

  it('adds the review flag for the Home redirect', () => {
    expect(spendingHref({ review: true })).toBe('/dashboard/spending?review=1');
  });
});
