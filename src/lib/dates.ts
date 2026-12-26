import { format } from 'date-fns/format';

/** A stored date, with or without a time. */
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T.*)?$/;
/** A calendar day only. */
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` on the device's calendar. */
export function localToday(now = new Date()): string {
  return format(now, 'yyyy-MM-dd');
}

/** `YYYY-MM` on the device's calendar. */
export function localMonth(now = new Date()): string {
  return format(now, 'yyyy-MM');
}

const SINGAPORE_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** `YYYY-MM-DD` in Singapore, whatever the device's time zone. */
export function singaporeToday(now = new Date()): string {
  const parts = SINGAPORE_DAY.formatToParts(now);
  const get = (key: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === key)?.value ?? '';
  return `${get('year').padStart(4, '0')}-${get('month')}-${get('day')}`;
}

/** `YYYY-MM` in Singapore. */
export function singaporeMonth(now = new Date()): string {
  return singaporeToday(now).slice(0, 7);
}
