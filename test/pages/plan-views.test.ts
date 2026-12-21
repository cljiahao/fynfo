import { parsePlanView, planHref } from '@/app/dashboard/plan/plan-views';
import { describe, expect, it } from 'vitest';

describe('plan views', () => {
  it('parses known views and falls back to the monthly plan', () => {
    expect(parsePlanView('freedom')).toBe('freedom');
    expect(parsePlanView('assumptions')).toBe('assumptions');
    expect(parsePlanView('nope')).toBe('monthly');
    expect(parsePlanView(null)).toBe('monthly');
  });

  it('builds hrefs', () => {
    expect(planHref('monthly')).toBe('/dashboard/plan');
    expect(planHref('assumptions')).toBe('/dashboard/plan?view=assumptions');
  });
});
