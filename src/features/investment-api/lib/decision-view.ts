import { z } from 'zod';
import type { TimelineEvent } from '../actions/journal-group';
import { humanizeKey } from './format-journal-payload';

const RECENT_DAYS = 7;
const DAY_MS = 86_400_000;
const TIME_ZONE = 'Asia/Singapore';

export type SourceView = { label: string; href: string | null };

export type DecisionView = {
  ticker: string;
  /** The tool's own word, shown when it is not a buy or a sell. */
  action: string;
  verb: 'Buy' | 'Sell' | null;
  market: string | null;
  amount: number | null;
  reasons: string[];
  summary: string | null;
  sources: SourceView[];
};

export type LatestDecision =
  | { kind: 'none' }
  | { kind: 'unreadable'; event: TimelineEvent }
  | { kind: 'stale'; event: TimelineEvent }
  | { kind: 'nothing'; event: TimelineEvent }
  | { kind: 'todo'; event: TimelineEvent; decisions: DecisionView[] };

/** Tools spell keys differently, so fields are matched by the label a reader would see. */
function relabel(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  const entries = Object.entries(value).map(
    ([key, v]) => [humanizeKey(key), v] as const
  );
  // Two spellings of one field could contradict each other, so neither is picked.
  if (new Set(entries.map(([label]) => label)).size < entries.length) {
    return null;
  }
  return Object.fromEntries(entries);
}

function labelled<T extends z.ZodRawShape>(shape: T) {
  return z.preprocess(relabel, z.object(shape));
}

const requiredText = z.string().trim().min(1);

const amount = z.union([
  z.number(),
  z
    .string()
    .trim()
    .regex(/^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/)
    .transform((v) => Number(v.replaceAll(',', ''))),
]);

const reasons = z.union([
  z.array(z.string()),
  z.string().transform((v) => [v]),
]);

const ENTRY = labelled({
  Decisions: z.array(
    labelled({
      Ticker: requiredText,
      Action: requiredText,
      Market: z.string().nullish(),
      'Amount sgd': amount.nullish(),
      Reasons: reasons.nullish(),
      Summary: z.string().nullish(),
      Sources: z.unknown().optional(),
    })
  ),
});

/** An address is only followed when it is plainly a web page. */
function webAddress(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function toSource(item: unknown): SourceView | null {
  if (item === null || item === undefined || item === '') return null;
  if (typeof item === 'string') return { label: item, href: webAddress(item) };
  const fields = (relabel(item) ?? {}) as Record<string, unknown>;
  const address = [fields.Url, fields.Link, fields.Href].find(
    (v) => typeof v === 'string'
  );
  const title = [fields.Title, fields.Name].find((v) => typeof v === 'string');
  const label = title || address;
  // An unknown shape is still shown, as plain text.
  if (!label) return { label: JSON.stringify(item), href: null };
  return { label, href: address ? webAddress(address) : null };
}

function toSources(value: unknown): SourceView[] {
  const items = Array.isArray(value) ? value : [value];
  return items.map(toSource).filter((s) => s !== null);
}

const VERBS: Record<string, 'Buy' | 'Sell'> = { buy: 'Buy', sell: 'Sell' };

function parseJson(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return undefined;
  }
}

/** Null unless every decision in the entry is readable, so none is silently left out. */
export function parseDecisions(event: TimelineEvent): DecisionView[] | null {
  if (event.eventType !== 'decision' || event.payload === null) return null;
  const parsed = ENTRY.safeParse(parseJson(event.payload));
  if (!parsed.success) return null;
  return parsed.data.Decisions.map((d) => ({
    ticker: d.Ticker,
    action: d.Action,
    verb: VERBS[d.Action.toLowerCase()] ?? null,
    market: d.Market?.trim() || null,
    amount: d['Amount sgd'] ?? null,
    reasons: (d.Reasons ?? []).filter((r) => r.trim() !== ''),
    summary: d.Summary?.trim() || null,
    sources: toSources(d.Sources),
  }));
}

export function payloadTicker(event: TimelineEvent): string | null {
  if (event.payload === null) return null;
  const parsed = labelled({ Ticker: requiredText }).safeParse(
    parseJson(event.payload)
  );
  return parsed.success ? parsed.data.Ticker : null;
}

export function sortNewestFirst(
  events: readonly TimelineEvent[]
): TimelineEvent[] {
  return [...events].sort(
    (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)
  );
}

const CALENDAR_DAY = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: TIME_ZONE,
});

const SHOWN_DATE = new Intl.DateTimeFormat('en-SG', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: TIME_ZONE,
});

export function formatEventDate(occurredAt: string): string {
  return SHOWN_DATE.format(new Date(occurredAt));
}

/** Whole calendar days between two moments as dated in Singapore. */
function daysOld(occurredAt: string, today: Date): number {
  const day = (date: Date) => Date.parse(CALENDAR_DAY.format(date));
  return (day(today) - day(new Date(occurredAt))) / DAY_MS;
}

/** Only the newest decision entry counts: an older one could contradict it. */
export function latestDecision(
  events: readonly TimelineEvent[],
  today: Date
): LatestDecision {
  const event = sortNewestFirst(events).find((e) => e.eventType === 'decision');
  if (!event) return { kind: 'none' };
  const decisions = parseDecisions(event);
  const age = daysOld(event.occurredAt, today);
  // A date that has not arrived cannot be trusted to describe this week.
  if (!decisions || age < 0) return { kind: 'unreadable', event };
  if (age > RECENT_DAYS) return { kind: 'stale', event };
  const actionable = decisions.filter((d) => d.verb !== null);
  return actionable.length === 0
    ? { kind: 'nothing', event }
    : { kind: 'todo', event, decisions: actionable };
}
