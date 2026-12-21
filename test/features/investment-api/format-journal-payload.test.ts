import {
  formatJournalPayload,
  humanizeKey,
} from '@/features/investment-api/lib/format-journal-payload';
import { describe, expect, it } from 'vitest';

describe('humanizeKey', () => {
  it('handles snake and camel case', () => {
    expect(humanizeKey('sell_price')).toBe('Sell price');
    expect(humanizeKey('sellPrice')).toBe('Sell price');
  });
});

describe('formatJournalPayload', () => {
  it('labels flat fields and formats numbers, booleans and null', () => {
    expect(
      formatJournalPayload(
        '{"ticker":"D05","target_price":1234.5678,"ok":true,"note":null}'
      )
    ).toEqual({
      kind: 'group',
      fields: [
        { label: 'Ticker', value: { kind: 'text', text: 'D05' } },
        {
          label: 'Target price',
          value: { kind: 'number', text: '1,234.5678' },
        },
        { label: 'Ok', value: { kind: 'text', text: 'Yes' } },
        { label: 'Note', value: { kind: 'text', text: '-' } },
      ],
    });
  });

  it('formats ISO dates', () => {
    const node = formatJournalPayload('{"due":"2026-12-22"}');
    expect(node).toMatchObject({
      fields: [{ value: { text: '22 Dec 2026' } }],
    });
  });

  it('flattens nested objects and arrays', () => {
    const node = formatJournalPayload(
      '{"legs":[{"qty":2},"x"],"meta":{"a":1}}'
    );
    expect(node).toEqual({
      kind: 'group',
      fields: [
        {
          label: 'Legs',
          value: {
            kind: 'list',
            items: [
              {
                kind: 'group',
                fields: [
                  { label: 'Qty', value: { kind: 'number', text: '2' } },
                ],
              },
              { kind: 'text', text: 'x' },
            ],
          },
        },
        {
          label: 'Meta',
          value: {
            kind: 'group',
            fields: [{ label: 'A', value: { kind: 'number', text: '1' } }],
          },
        },
      ],
    });
  });

  it('handles empty objects and arrays', () => {
    expect(formatJournalPayload('{}')).toEqual({ kind: 'group', fields: [] });
    expect(formatJournalPayload('[]')).toEqual({ kind: 'list', items: [] });
  });

  it('keeps non-JSON text as-is', () => {
    expect(formatJournalPayload('buy the dip')).toEqual({
      kind: 'text',
      text: 'buy the dip',
    });
  });

  it('caps depth', () => {
    const node = formatJournalPayload('{"a":{"b":{"c":{"d":{"e":1}}}}}');
    expect(JSON.stringify(node)).toContain('"..."');
  });
});
