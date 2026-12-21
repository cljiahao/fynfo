export type JournalNode =
  | { kind: 'text'; text: string }
  | { kind: 'number'; text: string }
  | { kind: 'list'; items: JournalNode[] }
  | { kind: 'group'; fields: JournalField[] };

export type JournalField = { label: string; value: JournalNode };

// Deeply nested payloads stay readable as sentences rather than unbounded indentation.
const MAX_DEPTH = 4;
const ISO_DATE =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

const NUMBER_FORMAT = new Intl.NumberFormat('en-SG', {
  maximumFractionDigits: 4,
});
const DATE_FORMAT = new Intl.DateTimeFormat('en-SG', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const DATE_TIME_FORMAT = new Intl.DateTimeFormat('en-SG', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
  timeZoneName: 'short',
});

/** "sell_price" and "sellPrice" both become "Sell price". */
export function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase();
  return spaced.length === 0
    ? key
    : spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function formatString(value: string): string {
  if (!ISO_DATE.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return value.includes('T')
    ? DATE_TIME_FORMAT.format(date)
    : DATE_FORMAT.format(date);
}

function toNode(value: unknown, depth: number): JournalNode {
  if (value === null || value === undefined) return { kind: 'text', text: '-' };
  if (typeof value === 'number') {
    return {
      kind: 'number',
      text: Number.isFinite(value)
        ? NUMBER_FORMAT.format(value)
        : String(value),
    };
  }
  if (typeof value === 'boolean') {
    return { kind: 'text', text: value ? 'Yes' : 'No' };
  }
  if (typeof value === 'string') {
    return { kind: 'text', text: formatString(value) };
  }
  if (depth >= MAX_DEPTH) return { kind: 'text', text: '...' };
  if (Array.isArray(value)) {
    return { kind: 'list', items: value.map((v) => toNode(v, depth + 1)) };
  }
  if (typeof value === 'object') {
    return {
      kind: 'group',
      fields: Object.entries(value).map(([key, v]) => ({
        label: humanizeKey(key),
        value: toNode(v, depth + 1),
      })),
    };
  }
  return { kind: 'text', text: String(value) };
}

/** Parses an opened journal payload into labeled nodes; non-JSON text is kept as-is. */
export function formatJournalPayload(payload: string): JournalNode {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return { kind: 'text', text: payload };
  }
  // A bare JSON string/number/etc. is shown by the same rules as nested values.
  return toNode(parsed, 0);
}
