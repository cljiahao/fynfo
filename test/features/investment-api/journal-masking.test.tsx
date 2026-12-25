// @vitest-environment jsdom
import { JournalTab } from '@/features/investment-api/components/journal-tab';
import { TimelineList } from '@/features/investment-api/components/timeline-list';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const privacy = vi.hoisted(() => ({ hidden: false }));
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    hidden: privacy.hidden,
    mask: (v: string) => (privacy.hidden ? '****' : v),
  }),
}));

const query = vi.hoisted(() => ({
  state: { data: undefined, isLoading: false, isError: false } as {
    data?: unknown;
    isLoading: boolean;
    isError: boolean;
  },
  refetch: vi.fn(),
}));
vi.mock('@/features/investment-api/hooks/use-journal-timeline', () => ({
  useJournalTimeline: () => ({ ...query.state, refetch: query.refetch }),
}));

beforeEach(() => {
  privacy.hidden = false;
  query.state = { data: undefined, isLoading: false, isError: false };
});
afterEach(cleanup);

const event = (payload: string | null) => ({
  id: 'a',
  caller: 'ballast',
  eventType: 'plan' as const,
  occurredAt: '2026-11-27T10:00:00+00:00',
  payload,
});

const JSON_PAYLOAD =
  '{"target":"S$5,000","qty":12,"due":"2026-12-22","ok":true,"legs":["12% of $3k"]}';

const openRow = () =>
  fireEvent.click(screen.getByRole('button', { name: /Details/ }));

describe('journal value masking', () => {
  it('shows labels and values when amounts are visible', () => {
    render(<TimelineList events={[event(JSON_PAYLOAD)]} />);
    openRow();
    expect(screen.getByText('Target')).toBeInTheDocument();
    expect(screen.getByText('S$5,000')).toBeInTheDocument();
    expect(screen.getByText('12% of $3k')).toBeInTheDocument();
    expect(screen.getByText('22 Dec 2026')).toBeInTheDocument();
  });

  it('masks every leaf value but keeps labels, type and date', () => {
    privacy.hidden = true;
    render(<TimelineList events={[event(JSON_PAYLOAD)]} />);
    openRow();
    expect(screen.getByText('Target')).toBeInTheDocument();
    expect(screen.getByText('Plan')).toBeInTheDocument();
    expect(screen.getByText('27 Nov 2026')).toBeVisible();
    for (const text of ['S$5,000', '12% of $3k', '12', '22 Dec 2026', 'Yes']) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it('masks the non-JSON text fallback', () => {
    privacy.hidden = true;
    render(<TimelineList events={[event('sell at $9,000')]} />);
    openRow();
    expect(screen.queryByText(/9,000/)).toBeNull();
  });
});

describe('JournalTab states', () => {
  it('shows a loading state', () => {
    query.state = { data: undefined, isLoading: true, isError: false };
    const { container } = render(<JournalTab />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('shows an error with retry', () => {
    query.state = { data: undefined, isLoading: false, isError: true };
    render(<JournalTab />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('renders events when loaded', () => {
    query.state = {
      data: [event('{"note":"buy"}')],
      isLoading: false,
      isError: false,
    };
    render(<JournalTab />);
    openRow();
    expect(screen.getByText('buy')).toBeInTheDocument();
  });
});
