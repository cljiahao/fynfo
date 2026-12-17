// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

import { SectionHeader } from '@/components/widgets';

describe('SectionHeader', () => {
  it('renders an h2 by default with id and description', () => {
    render(<SectionHeader title="Goals" id="goals" description="Your goals" />);
    const heading = screen.getByRole('heading', { level: 2, name: 'Goals' });
    expect(heading).toHaveAttribute('id', 'goals');
    expect(heading).toHaveClass('text-base', 'font-semibold');
    expect(screen.getByText('Your goals')).toBeInTheDocument();
  });

  it('renders an h3 for the subsection level', () => {
    render(<SectionHeader title="Detail" level="subsection" />);
    const heading = screen.getByRole('heading', { level: 3, name: 'Detail' });
    expect(heading).toHaveClass('text-sm', 'font-semibold');
  });

  it('renders the action slot', () => {
    render(<SectionHeader title="Goals" action={<button>Add</button>} />);
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });
});
