// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';

describe('Badge', () => {
  it.each([
    ['default', 'bg-primary'],
    ['secondary', 'bg-muted'],
    ['outline', 'border'],
    ['gain', 'bg-gain-subtle'],
    ['loss', 'bg-loss-subtle'],
    ['brand', 'bg-brand-subtle'],
  ] as const)('applies the %s variant', (variant, cls) => {
    render(<Badge variant={variant}>Tag</Badge>);
    expect(screen.getByText('Tag')).toHaveClass(cls);
  });
});

describe('Spinner', () => {
  it('is decorative without a label', () => {
    const { container } = render(<Spinner />);
    expect(container.querySelector('svg')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
  });

  it('exposes a label as a status and applies the size', () => {
    render(<Spinner label="Loading" size="lg" />);
    const el = screen.getByRole('status', { name: 'Loading' });
    expect(el).toHaveClass('animate-spin', 'size-8');
  });
});
