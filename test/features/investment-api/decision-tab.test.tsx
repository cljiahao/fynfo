// @vitest-environment jsdom
import { JournalTab } from '@/features/investment-api/components/journal-tab';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const privacy = vi.hoisted(() => ({ hidden: false }));
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    hidden: privacy.hidden,
    mask: (v: string) => (privacy.hidden ? '****' : v),
  }),
}));

const query = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock('@/features/investment-api/hooks/use-journal-timeline', () => ({
  useJournalTimeline: () => ({
    data: query.data,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

beforeEach(() => {
  privacy.hidden = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-27T04:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const event = (decisions: object[] | string, day = '26') => ({
  id: day,
  caller: 'atlas',
  eventType: 'decision' as const,
  occurredAt: `2026-11-${day}T04:00:00+00:00`,
  payload:
    typeof decisions === 'string'
      ? decisions
      : JSON.stringify({ schema: 'v9', caps: { x: 1 }, decisions }),
});

const BUY = {
  ticker: 'ZZZ',
  market: 'US',
  kind: 'stock',
  action: 'buy',
  amount_sgd: 1234,
  reasons: ['First reason', 'Second reason'],
  sources: ['https://example.com/zzz', 'ftp://example.com/plain'],
};
const SELL = { ticker: 'YYY', action: 'Sell', summary: 'Trim it.' };
const HOLD = { ticker: 'XXX', action: 'hold' };

const todo = () => within(screen.getByRole('region', { name: 'To do' }));
const past = () =>
  within(screen.getByRole('region', { name: 'Past decisions' }));

describe('Decisions tab', () => {
  it('shows a card for each buy and sell, with the rest behind Why', () => {
    query.data = [event([BUY, SELL, HOLD])];
    render(<JournalTab />);
    expect(todo().getByText('Buy ZZZ')).toBeVisible();
    expect(todo().getByText('Sell YYY')).toBeVisible();
    expect(todo().getByText('Trim it.')).toBeVisible();
    expect(todo().getByText('US · $1,234.00')).toBeVisible();
    expect(todo().getByText('First reason')).toHaveClass('line-clamp-2');
    expect(todo().queryByText(/XXX|Second reason|v9|stock/)).toBeNull();

    fireEvent.click(todo().getByRole('button', { name: 'Why Buy ZZZ' }));
    expect(todo().getByText('Second reason')).toBeVisible();
    expect(todo().getByText('First reason')).not.toHaveClass('line-clamp-2');
    const link = todo().getByRole('link');
    expect(link).toHaveAttribute('href', 'https://example.com/zzz');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(todo().getByText('ftp://example.com/plain')).toBeVisible();
  });

  it('lists past entries newest first and opens them to the same detail', () => {
    query.data = [event([HOLD], '10'), event([BUY, SELL], '26')];
    render(<JournalTab />);
    const rows = past().getAllByRole('button', { name: /Details/ });
    expect(rows.map((r) => r.textContent)).toEqual([
      '26 Nov 2026Buy ZZZ, Sell YYYDetails',
      '10 Nov 2026No action (hold)Details',
    ]);
    fireEvent.click(rows[0]!);
    expect(past().getByText('Second reason')).toBeVisible();
    expect(past().getByRole('link')).toBeVisible();
    expect(past().queryByText(/v9|Caps/)).toBeNull();
  });

  it('says there is nothing to do when the newest entry has no action', () => {
    query.data = [event([BUY], '25'), event([HOLD])];
    render(<JournalTab />);
    expect(todo().getByText('Nothing to do this week.')).toBeVisible();
    expect(todo().queryByText('Buy ZZZ')).toBeNull();
  });

  it('shows no cards for an entry older than seven days', () => {
    query.data = [event([BUY], '10')];
    render(<JournalTab />);
    expect(
      todo().getByText(/No decision in the last 7 days/)
    ).toHaveTextContent('10 Nov 2026');
    expect(todo().queryByText('Buy ZZZ')).toBeNull();
  });

  it.each([
    ['unreadable', { ...event([]), payload: null }, /Could not open/],
    ['of another shape', event('{"note":"new shape"}'), /new shape/],
  ])('flags a newest entry that is %s', (_, newest, detail) => {
    query.data = [event([BUY], '25'), newest];
    render(<JournalTab />);
    expect(
      todo().getByText('The latest decision could not be summarised')
    ).toBeVisible();
    expect(todo().queryByText(/Buy ZZZ|Nothing to do/)).toBeNull();
    fireEvent.click(todo().getByRole('button', { name: 'Details' }));
    expect(todo().getByText(detail)).toBeVisible();
  });

  it('masks everything and links nothing while amounts are hidden', () => {
    privacy.hidden = true;
    query.data = [event([BUY, SELL, HOLD])];
    const { container } = render(<JournalTab />);
    fireEvent.click(todo().getByRole('button', { name: 'Why Buy ****' }));
    fireEvent.click(past().getByRole('button', { name: /Details/ }));
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.innerHTML).not.toMatch(
      /ZZZ|YYY|XXX|1,234|reason|Trim|example\.com|hold/
    );
  });
});
