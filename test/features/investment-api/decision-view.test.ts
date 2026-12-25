import type { TimelineEvent } from '@/features/investment-api/actions/journal-group';
import {
  latestDecision,
  parseDecisions,
} from '@/features/investment-api/lib/decision-view';
import { describe, expect, it } from 'vitest';

const TODAY = new Date('2026-11-27T04:00:00Z');

const decision = { ticker: 'ZZZ', action: 'buy', amount_sgd: 111 };

const event = (
  payload: unknown,
  occurredAt = '2026-11-26T04:00:00+00:00'
): TimelineEvent => ({
  id: occurredAt,
  caller: 'atlas',
  eventType: 'decision',
  occurredAt,
  payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
});

const entry = (...decisions: object[]) => event({ decisions });

describe('parseDecisions', () => {
  it('reads snake case and camel case keys alike', () => {
    const snake = parseDecisions(
      entry({ ...decision, market: 'US', reasons: ['r'], cap_sources: [] })
    );
    const camel = parseDecisions(
      event({
        Decisions: [
          {
            Ticker: 'ZZZ',
            Action: 'buy',
            amountSgd: 111,
            Market: 'US',
            Reasons: ['r'],
          },
        ],
      })
    );
    expect(camel).toEqual(snake);
    expect(snake?.[0]).toMatchObject({ verb: 'Buy', amount: 111 });
  });

  it('accepts a numeric string amount and missing optional fields', () => {
    expect(
      parseDecisions(entry({ ...decision, amount_sgd: '1,234.5' }))?.[0]?.amount
    ).toBe(1234.5);
    expect(
      parseDecisions(entry({ ticker: 'ZZZ', action: 'SELL' }))?.[0]
    ).toMatchObject({
      verb: 'Sell',
      amount: null,
      market: null,
      reasons: [],
      summary: null,
      sources: [],
    });
  });

  it('links only web addresses', () => {
    const [parsed] = parseDecisions(
      entry({
        ...decision,
        sources: [
          'https://example.com/a',
          'javascript:alert(1)',
          'a note',
          { title: 'Report', url: 'http://example.com/b' },
        ],
      })
    )!;
    expect(parsed!.sources.map((s) => s.href)).toEqual([
      'https://example.com/a',
      null,
      null,
      'http://example.com/b',
    ]);
  });

  it.each([
    [
      'spelling the decisions list twice',
      event({ decisions: [decision], Decisions: [] }),
    ],
    ['giving one decision two actions', entry({ ...decision, Action: 'hold' })],
    [
      'giving one decision two amounts',
      entry({ ...decision, amountSgd: null }),
    ],
    ['not JSON', event('buy ZZZ')],
    ['no decisions list', event({ week: 'x' })],
    ['one bad decision among good ones', entry(decision, { action: 'buy' })],
    ['an unreadable amount', entry({ ...decision, amount_sgd: 'lots' })],
    ['unopened', { ...entry(decision), payload: null }],
  ])('rejects an entry that is %s', (_, value) => {
    expect(parseDecisions(value)).toBeNull();
  });
});

describe('latestDecision', () => {
  it('returns only the buys and sells of a recent entry', () => {
    const latest = latestDecision(
      [entry(decision, { ticker: 'YYY', action: 'hold' })],
      TODAY
    );
    expect(latest.kind === 'todo' && latest.decisions).toHaveLength(1);
  });

  it('says nothing to do when nothing is a buy or sell', () => {
    expect(
      latestDecision([entry({ ticker: 'YYY', action: 'hold' })], TODAY).kind
    ).toBe('nothing');
  });

  it('lets the newest entry win, whatever the order given', () => {
    const latest = latestDecision(
      [
        event({ decisions: [decision] }, '2026-11-25T04:00:00+00:00'),
        event({ decisions: [] }, '2026-11-26T04:00:00+00:00'),
      ],
      TODAY
    );
    expect(latest.kind).toBe('nothing');
  });

  it('never falls back past an unreadable newest entry', () => {
    const latest = latestDecision(
      [
        event({ decisions: [decision] }, '2026-11-25T04:00:00+00:00'),
        event('??', '2026-11-26T04:00:00+00:00'),
      ],
      TODAY
    );
    expect(latest.kind).toBe('unreadable');
  });

  it.each([
    // 20 Nov in Singapore, seven days before the 27th, though still the 19th UTC.
    ['2026-11-19T16:00:00+00:00', 'todo'],
    // 19 Nov in Singapore: eight days.
    ['2026-11-19T15:59:59+00:00', 'stale'],
    // Later the same Singapore day.
    ['2026-11-27T15:59:59+00:00', 'todo'],
    // Already 28 Nov in Singapore, though still the 27th UTC.
    ['2026-11-27T16:00:00+00:00', 'unreadable'],
  ])('ages %s by Singapore calendar date', (occurredAt, kind) => {
    expect(
      latestDecision([event({ decisions: [decision] }, occurredAt)], TODAY).kind
    ).toBe(kind);
  });

  it('has nothing to report without a decision entry', () => {
    expect(
      latestDecision([{ ...entry(decision), eventType: 'plan' }], TODAY).kind
    ).toBe('none');
  });
});
