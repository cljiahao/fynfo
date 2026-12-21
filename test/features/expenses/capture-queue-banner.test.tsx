// @vitest-environment jsdom
import { CaptureQueueBanner } from '@/features/expenses/components/capture-queue-banner';
import { enqueueCapture } from '@/features/expenses/lib/capture-queue';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const entry = {
  amountCents: 450,
  merchant: 'Cafe',
  card: 'Visa',
  type: 'food_drink' as const,
  sgd: true,
  at: new Date().toISOString(),
};

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('CaptureQueueBanner', () => {
  it('renders nothing when the queue is empty', () => {
    const { container } = render(<CaptureQueueBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it('links to the capture page with the queue size when items wait', () => {
    enqueueCapture(entry);
    enqueueCapture(entry);
    render(<CaptureQueueBanner />);
    const link = screen.getByRole('link', { name: 'Review captured (2)' });
    expect(link).toHaveAttribute('href', '/dashboard/expenses/capture');
  });
});
