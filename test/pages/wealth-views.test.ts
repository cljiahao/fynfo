import {
  parseWealthView,
  wealthHref,
} from '@/app/dashboard/wealth/wealth-views';
import { describe, expect, it } from 'vitest';

describe('wealth views', () => {
  it('parses journal and legacy names', () => {
    expect(parseWealthView('journal')).toBe('journal');
    expect(parseWealthView('trades')).toBe('holdings');
    expect(parseWealthView('nope')).toBe('overview');
    expect(parseWealthView(null)).toBe('overview');
  });

  it('builds hrefs', () => {
    expect(wealthHref('journal')).toBe('/dashboard/wealth?view=journal');
    expect(wealthHref('overview')).toBe('/dashboard/wealth');
  });
});
