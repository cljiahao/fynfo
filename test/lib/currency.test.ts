import {
  formatAmount,
  formatCount,
  formatCurrency,
  formatSGD,
  formatSGDCents,
  formatSGDCode,
  formatSGDWhole,
  formatUSD,
} from '@/lib/utils/currency';
import { describe, expect, it } from 'vitest';

// Currency symbols vary by ICU data / Node version; use the runtime's own output as the reference.
const sgdSymbol = new Intl.NumberFormat('en-SG', {
  style: 'currency',
  currency: 'SGD',
  minimumFractionDigits: 2,
})
  .format(0)
  .replace(/[\d,.\s]/g, '');

describe('formatSGD', () => {
  it('formats positive values with 2 decimal places', () => {
    expect(formatSGD(1234.5)).toBe(`${sgdSymbol}1,234.50`);
  });

  it('formats zero', () => {
    expect(formatSGD(0)).toBe(`${sgdSymbol}0.00`);
  });

  it('formats negative values', () => {
    expect(formatSGD(-500)).toBe(`-${sgdSymbol}500.00`);
  });

  it('formats large values with thousands separator', () => {
    expect(formatSGD(1000000)).toBe(`${sgdSymbol}1,000,000.00`);
  });
});

describe('formatSGDWhole', () => {
  it('formats values with no decimal places', () => {
    expect(formatSGDWhole(1234.56)).toBe(`${sgdSymbol}1,235`);
  });

  it('rounds down correctly', () => {
    expect(formatSGDWhole(1234.4)).toBe(`${sgdSymbol}1,234`);
  });

  it('formats zero', () => {
    expect(formatSGDWhole(0)).toBe(`${sgdSymbol}0`);
  });

  it('formats large values', () => {
    expect(formatSGDWhole(50000)).toBe(`${sgdSymbol}50,000`);
  });
});

describe('formatUSD', () => {
  it('formats positive values with 2 decimal places', () => {
    expect(formatUSD(1234.5)).toBe('$1,234.50');
  });

  it('formats zero', () => {
    expect(formatUSD(0)).toBe('$0.00');
  });

  it('formats negative values', () => {
    expect(formatUSD(-99.99)).toBe('-$99.99');
  });
});

const usdInSgLocaleSymbol = new Intl.NumberFormat('en-SG', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
})
  .format(0)
  .replace(/[\d,.\s]/g, '');

describe('formatCurrency', () => {
  it('defaults to SGD', () => {
    expect(formatCurrency(100)).toBe(`${sgdSymbol}100.00`);
  });

  it('formats SGD explicitly', () => {
    expect(formatCurrency(250.5, 'SGD')).toBe(`${sgdSymbol}250.50`);
  });

  it('formats USD using en-SG locale', () => {
    expect(formatCurrency(99.99, 'USD')).toBe(`${usdInSgLocaleSymbol}99.99`);
  });

  it('formats zero for both currencies', () => {
    expect(formatCurrency(0, 'SGD')).toBe(`${sgdSymbol}0.00`);
    expect(formatCurrency(0, 'USD')).toBe(`${usdInSgLocaleSymbol}0.00`);
  });
});

describe('formatCount', () => {
  it('groups thousands and keeps up to three decimals', () => {
    expect(formatCount(1000)).toBe('1,000');
    expect(formatCount(1234567)).toBe('1,234,567');
    expect(formatCount(1.5)).toBe('1.5');
    expect(formatCount(0.4)).toBe('0.4');
    expect(formatCount(1234.5678)).toBe('1,234.568');
    expect(formatCount(0)).toBe('0');
  });
});

describe('formatAmount and formatSGDCode', () => {
  it.each([0, -0, 12.5, -12.5, 999.99, NaN])(
    'matches toFixed(2) below a thousand for %d',
    (value) => {
      expect(formatAmount(value)).toBe(value.toFixed(2));
      expect(formatSGDCode(value)).toBe(`SGD ${value.toFixed(2)}`);
    }
  );

  it('groups thousands', () => {
    expect(formatAmount(1200)).toBe('1,200.00');
    expect(formatAmount(1200.5)).toBe('1,200.50');
    expect(formatAmount(999999999999.99)).toBe('999,999,999,999.99');
    expect(formatSGDCode(1200)).toBe('SGD 1,200.00');
  });

  // toFixed rounds the binary value instead; the two differ only past cents.
  it('rounds a third decimal half up', () => {
    expect(formatAmount(1.005)).toBe('1.01');
  });
});

describe('formatSGDCents', () => {
  // The copy this replaces.
  const formatCents = (cents: number) => {
    const value = BigInt(cents);
    const whole = formatCount(Number(value / BigInt(100)));
    return `SGD ${whole}.${String(value % BigInt(100)).padStart(2, '0')}`;
  };

  it.each([0, -0, 5, 100, 120050, 99999999999999, Number.MAX_SAFE_INTEGER])(
    'matches the old expression for %d',
    (cents) => {
      expect(formatSGDCents(cents)).toBe(formatCents(cents));
    }
  );

  it('keeps every cent', () => {
    expect(formatSGDCents(120050)).toBe('SGD 1,200.50');
    expect(formatSGDCents(Number.MAX_SAFE_INTEGER)).toBe(
      'SGD 90,071,992,547,409.91'
    );
  });

  it.each([NaN, 1.5])('throws on %d, as the old expression does', (cents) => {
    expect(() => formatSGDCents(cents)).toThrow(RangeError);
    expect(() => formatCents(cents)).toThrow(RangeError);
  });
});
