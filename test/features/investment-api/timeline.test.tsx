// @vitest-environment jsdom
import { TimelineList } from '@/features/investment-api/components/timeline-list';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({ hidden: false, mask: (v: string) => v }),
}));

afterEach(cleanup);

const base = {
  id: 'a',
  caller: 'ballast',
  eventType: 'plan' as const,
  occurredAt: '2026-11-27T10:00:00+00:00',
  payload: '{"note":"hold the line"}',
};

const rows = () => screen.getAllByRole('button', { name: /Details/ });

describe('TimelineList', () => {
  it('shows an empty state without events', () => {
    render(<TimelineList events={[]} />);
    expect(screen.getByText(/No decisions yet/)).toBeInTheDocument();
  });

  it('lists every type newest first, titled with type and ticker', () => {
    render(
      <TimelineList
        events={[
          { ...base, id: 'a', occurredAt: '2026-11-25T09:00:00+00:00' },
          {
            ...base,
            id: 'b',
            eventType: 'verdict',
            payload: '{"ticker":"ZZZ"}',
          },
          {
            ...base,
            id: 'c',
            eventType: 'sell_flag',
            occurredAt: '2026-11-26T09:00:00+00:00',
          },
        ]}
      />
    );
    expect(rows().map((r) => r.textContent)).toEqual([
      '27 Nov 2026Verdict ZZZDetails',
      '26 Nov 2026Sell flagDetails',
      '25 Nov 2026PlanDetails',
    ]);
  });

  it('opens a row to every field and closes it again', () => {
    render(<TimelineList events={[base]} />);
    expect(screen.queryByText('hold the line')).toBeNull();
    fireEvent.click(rows()[0]!);
    expect(rows()[0]).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('From ballast')).toBeInTheDocument();
    expect(screen.getByText('Note')).toBeInTheDocument();
    expect(screen.getByText('hold the line')).toBeInTheDocument();
    fireEvent.click(rows()[0]!);
    expect(screen.queryByText('hold the line')).toBeNull();
  });

  it('says when an entry could not be opened', () => {
    render(<TimelineList events={[{ ...base, payload: null }]} />);
    fireEvent.click(rows()[0]!);
    expect(screen.getByText(/Could not open this entry/)).toBeInTheDocument();
  });

  it('shows ten rows at a time', () => {
    render(
      <TimelineList
        events={Array.from({ length: 12 }, (_, i) => ({
          ...base,
          id: String(i),
        }))}
      />
    );
    expect(rows()).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(rows()).toHaveLength(2);
  });
});
