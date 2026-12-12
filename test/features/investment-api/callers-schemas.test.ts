import { presetUpgrade } from '@/features/investment-api/schemas/callers-schemas';
import { describe, expect, it } from 'vitest';

describe('presetUpgrade (spec 215)', () => {
  it('names the one preset a caller has fallen behind', () => {
    expect(
      presetUpgrade(['summary:read', 'journal:meta', 'journal:append:decision'])
    ).toEqual({
      preset: 'atlas',
      missing: ['view:planning:read', 'view:cashflow:read'],
    });
  });

  it('upgrades a 215 atlas caller to the cashflow scope (spec 216)', () => {
    expect(
      presetUpgrade([
        'summary:read',
        'journal:meta',
        'journal:append:decision',
        'view:planning:read',
      ])
    ).toEqual({ preset: 'atlas', missing: ['view:cashflow:read'] });
    expect(
      presetUpgrade([
        'summary:read',
        'journal:meta',
        'journal:append:decision',
        'view:planning:read',
        'view:cashflow:read',
      ])
    ).toBeNull();
  });

  it('is null for a caller that matches a preset or matches none', () => {
    expect(
      presetUpgrade([
        'summary:read',
        'journal:append:plan',
        'journal:append:sell_flag',
      ])
    ).toBeNull();
    expect(presetUpgrade(['journal:append:verdict'])).toBeNull();
    expect(presetUpgrade(['summary:read', 'admin'])).toBeNull();
  });

  it('is null when more than one preset could apply', () => {
    // summary:read alone is a subset of both atlas and ballast.
    expect(presetUpgrade(['summary:read'])).toBeNull();
  });
});
