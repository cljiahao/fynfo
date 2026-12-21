import { deltaArrow, deltaTone } from '@/features/overview/lib/delta-tone';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { describe, expect, it } from 'vitest';

describe('deltaTone', () => {
  it('reads income and assets going up as gain and down as loss', () => {
    for (const kind of ['income', 'assets'] as const) {
      expect(deltaTone(kind, 100, false)).toBe('gain');
      expect(deltaTone(kind, -100, false)).toBe('loss');
    }
  });

  it('reads spending going up as loss and down as gain', () => {
    expect(deltaTone('spending', 100, false)).toBe('loss');
    expect(deltaTone('spending', -100, false)).toBe('gain');
  });

  it('is neutral for zero and NaN', () => {
    expect(deltaTone('assets', 0, false)).toBe('neutral');
    expect(deltaTone('spending', Number.NaN, false)).toBe('neutral');
  });

  it('is neutral with no arrow while amounts are masked', () => {
    expect(deltaTone('assets', 100, true)).toBe('neutral');
    expect(deltaTone('spending', -100, true)).toBe('neutral');
    expect(deltaArrow(100, true)).toBe('');
  });

  it('shows an arrow matching the sign when visible', () => {
    expect(deltaArrow(5, false)).toBe('▲');
    expect(deltaArrow(-5, false)).toBe('▼');
    expect(deltaArrow(0, false)).toBe('');
  });
});

describe('PAGE_ROUTES.PLAN', () => {
  it('points at the plan page', () => {
    expect(PAGE_ROUTES.PLAN).toBe('/dashboard/plan');
  });
});
