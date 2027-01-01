import {
  safetyFullBy,
  safetyFundsPosition,
} from '@/features/assets/lib/safety-funds';
import { describe, expect, it } from 'vitest';

const targets = { emergencyTarget: 6000, warChestTarget: 18000 };
const now = new Date(2027, 0, 15);

describe('safetyFundsPosition', () => {
  it('moves the gap to bonds when the combined total covers both', () => {
    expect(
      safetyFundsPosition({ ...targets, savings: 30000, bonds: 10000 })
    ).toEqual({
      remaining: 0,
      move: { amount: 8000, from: 'savings', to: 'bonds' },
    });
  });

  it('moves only the excess when the combined total is short', () => {
    expect(
      safetyFundsPosition({ ...targets, savings: 10000, bonds: 8000 })
    ).toEqual({
      remaining: 6000,
      move: { amount: 4000, from: 'savings', to: 'bonds' },
    });
  });

  it('mirrors the move when bonds are over', () => {
    expect(
      safetyFundsPosition({ ...targets, savings: 1000, bonds: 30000 }).move
    ).toEqual({ amount: 5000, from: 'bonds', to: 'savings' });
  });

  it('has no move when both funds are short or both full', () => {
    expect(safetyFundsPosition({ ...targets, savings: 0, bonds: 0 })).toEqual({
      remaining: 24000,
      move: null,
    });
    expect(
      safetyFundsPosition({ ...targets, savings: 7000, bonds: 19000 }).move
    ).toBeNull();
  });

  it('treats less than half a cent as nothing', () => {
    expect(
      safetyFundsPosition({ ...targets, savings: 6000.004, bonds: 17999.998 })
    ).toEqual({ remaining: 0, move: null });
  });
});

describe('safetyFullBy', () => {
  it('counts whole months from the current one', () => {
    expect(safetyFullBy(6000, 1000, now)).toEqual({
      months: 6,
      month: new Date(2027, 6, 1),
    });
  });

  it('does not add a month for float noise', () => {
    const savingsAmt = 4800 * (3000 / 9 / 4800);
    expect(safetyFullBy(3000, savingsAmt, now)?.months).toBe(9);
  });

  it('is null when nothing is missing or nothing is set aside', () => {
    expect(safetyFullBy(0, 100, now)).toBeNull();
    expect(safetyFullBy(100, 0, now)).toBeNull();
  });
});
