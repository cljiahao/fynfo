import {
  HOME_VIEWS,
  homeHref,
  parseHomeView,
  resolveHomeTarget,
} from '@/app/dashboard/(overview)/home-views';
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

  it('renders Home for its own tabs and for no or unknown values', () => {
    for (const params of [
      {},
      { view: 'overview' },
      { view: 'plan' },
      { view: 'investing' },
      { view: 'freedom' },
      { tab: 'nope' },
    ])
      expect(resolveHomeTarget(params)).toEqual({ kind: 'home' });
  });

  it('round-trips each tab through its link and opens Overview otherwise', () => {
    expect(HOME_VIEWS.map(homeHref)).toEqual([
      '/dashboard',
      '/dashboard?view=plan',
      '/dashboard?view=investing',
      '/dashboard?view=freedom',
    ]);
    for (const view of HOME_VIEWS) expect(parseHomeView(view)).toBe(view);
    for (const value of [null, undefined, 'nope', 'monthly'])
      expect(parseHomeView(value)).toBe('overview');
  });
});
