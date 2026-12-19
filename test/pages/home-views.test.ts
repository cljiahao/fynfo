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

  it('opens the review sheet for the old Review month tab', () => {
    expect(resolveHomeTarget({ view: 'review' })).toEqual({
      kind: 'home',
      reviewOpen: true,
    });
    expect(resolveHomeTarget({ tab: ['review'] })).toEqual({
      kind: 'home',
      reviewOpen: true,
    });
  });

  it('keeps Home closed for no or unknown tab values', () => {
    for (const params of [{}, { view: 'overview' }, { tab: 'nope' }])
      expect(resolveHomeTarget(params)).toEqual({
        kind: 'home',
        reviewOpen: false,
      });
  });
});
