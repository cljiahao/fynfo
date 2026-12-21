import { resolveHomeTarget } from '@/app/dashboard/(overview)/home-views';
import { describe, expect, it } from 'vitest';

describe('home tab URL mapping', () => {
  it('sends the old Investments tab to Wealth', () => {
    expect(resolveHomeTarget({ view: 'investments' })).toEqual({
      kind: 'redirect',
      href: '/dashboard/wealth',
    });
    expect(resolveHomeTarget({ tab: 'investments' })).toEqual({
      kind: 'redirect',
      href: '/dashboard/wealth',
    });
  });

  it('sends the old Review month tab to Spending', () => {
    for (const params of [
      { view: 'review' },
      { view: 'review-month' },
      { tab: ['review'] },
    ])
      expect(resolveHomeTarget(params)).toEqual({
        kind: 'redirect',
        href: '/dashboard/spending?review=1',
      });
  });

  it('keeps Home closed for no or unknown tab values', () => {
    for (const params of [{}, { view: 'overview' }, { tab: 'nope' }])
      expect(resolveHomeTarget(params)).toEqual({ kind: 'home' });
  });
});
