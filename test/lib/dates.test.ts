import {
  ISO_DATE,
  ISO_DAY,
  localMonth,
  localToday,
  singaporeMonth,
  singaporeToday,
} from '@/lib/dates';
import { format } from 'date-fns/format';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The copies this replaces.
function partsOf(
  locale: string,
  month: 'numeric' | '2-digit',
  now: Date
): (key: string) => string {
  const parts = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month,
  }).formatToParts(now);
  return (key) => parts.find((part) => part.type === key)?.value ?? '';
}
const calendarDay = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Singapore',
});

// Either side of Singapore midnight, at a month, a year and a leap day.
const MOMENTS = [
  '2026-03-31T15:59:59.999Z',
  '2026-03-31T16:00:00.000Z',
  '2026-12-31T15:59:59.999Z',
  '2026-12-31T16:00:00.000Z',
  '2028-02-28T16:00:00.000Z',
  '2026-07-15T03:00:00.000Z',
];

describe.each(['America/Los_Angeles', 'Pacific/Kiritimati', 'Asia/Singapore'])(
  'dates on a device in %s',
  (zone) => {
    beforeAll(() => {
      vi.stubEnv('TZ', zone);
      expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    });
    afterAll(() => {
      vi.unstubAllEnvs();
    });

    it.each(MOMENTS)('matches the old expressions at %s', (iso) => {
      const now = new Date(iso);
      expect(localToday(now)).toBe(format(now, 'yyyy-MM-dd'));
      expect(localMonth(now)).toBe(format(now, 'yyyy-MM'));
      expect(singaporeToday(now)).toBe(calendarDay.format(now));

      const padded = partsOf('en', '2-digit', now);
      expect(singaporeMonth(now)).toBe(
        `${padded('year').padStart(4, '0')}-${padded('month')}`
      );
      const unpadded = partsOf('en-SG', '2-digit', now);
      expect(singaporeMonth(now)).toBe(
        `${unpadded('year')}-${unpadded('month')}`
      );
      const numeric = partsOf('en-SG', 'numeric', now);
      expect(singaporeMonth(now).split('-').map(Number)).toEqual([
        Number(numeric('year')),
        Number(numeric('month')),
      ]);
    });
  }
);

describe('dates', () => {
  it('turns over at Singapore midnight', () => {
    expect(singaporeToday(new Date('2026-12-31T15:59:59.999Z'))).toBe(
      '2026-12-31'
    );
    expect(singaporeToday(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
    expect(singaporeMonth(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01');
  });

  it('pads years before 1000', () => {
    expect(singaporeToday(new Date('0999-06-15T04:00:00Z'))).toBe('0999-06-15');
  });

  it('defaults to the current moment', () => {
    vi.useFakeTimers({ now: new Date('2026-05-05T04:00:00Z') });
    try {
      expect(singaporeToday()).toBe('2026-05-05');
      expect(singaporeMonth()).toBe('2026-05');
      expect(localToday()).toBe(format(new Date(), 'yyyy-MM-dd'));
      expect(localMonth()).toBe(format(new Date(), 'yyyy-MM'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('throws on an invalid date', () => {
    const invalid = new Date(NaN);
    for (const read of [localToday, localMonth, singaporeToday, singaporeMonth])
      expect(() => read(invalid)).toThrow(RangeError);
  });

  it.each([
    '',
    'junk',
    'NaN',
    '2026-04-12',
    '2026-04-12T10:00:00+08:00',
    '2026-04-12T',
    '2026-04-12 10:00',
    '2026-4-12',
    ' 2026-04-12',
    '12026-04-12',
  ])('keeps the schema patterns for %j', (text) => {
    expect(ISO_DATE.test(text)).toBe(/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(text));
    expect(ISO_DAY.test(text)).toBe(/^\d{4}-\d{2}-\d{2}$/.test(text));
  });
});
