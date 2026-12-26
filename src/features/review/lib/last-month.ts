import { singaporeMonth } from '@/lib/dates';

/** Month before `now` as YYYY-MM in Singapore time, so the default does not depend on the browser's zone. */
export function lastSingaporeMonth(now = new Date()): string {
  const [year, month] = singaporeMonth(now).split('-').map(Number);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`;
}
