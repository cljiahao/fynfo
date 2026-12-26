// @vitest-environment jsdom
import { TableFrame } from '@/components/widgets';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

const box = (container: HTMLElement) =>
  container.querySelector('[data-slot="table-frame-box"]');

describe('TableFrame', () => {
  it('draws heading, note and action above the box and footer below it', () => {
    const { container } = render(
      <TableFrame
        title="Trades"
        note="In trade currency"
        action={<button type="button">Add</button>}
        footer={<p>Pages</p>}
      >
        <table />
      </TableFrame>
    );
    const table = screen.getByRole('table');
    const before = [
      screen.getByRole('heading', { level: 3, name: 'Trades' }),
      screen.getByText('In trade currency'),
      screen.getByRole('button', { name: 'Add' }),
    ];
    for (const node of before) {
      expect(
        node.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
    expect(box(container)).toContainElement(table);
    expect(box(container)).not.toContainElement(screen.getByText('Pages'));
    expect(box(container)).toHaveClass('rounded-lg', 'border');
  });

  it('adds no heading when none is given', () => {
    render(
      <TableFrame>
        <table />
      </TableFrame>
    );
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('drops the border when flush', () => {
    const { container } = render(
      <TableFrame flush>
        <table />
      </TableFrame>
    );
    expect(box(container)).not.toHaveClass('border');
  });
});
