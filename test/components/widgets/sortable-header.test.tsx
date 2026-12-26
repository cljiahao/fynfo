// @vitest-environment jsdom
import { Table, TableHeader, TableRow } from '@/components/ui/table';
import { SortableHeader, type SortDirection } from '@/components/widgets';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';

type Key = 'name' | 'count';

function Harness({ rightKey }: { rightKey?: Key }) {
  const [sort, setSort] = useState<{ key: Key; direction: SortDirection }>({
    key: 'name',
    direction: 'asc',
  });
  const onSort = (key: Key) =>
    setSort({
      key,
      direction: sort.key === key && sort.direction === 'asc' ? 'desc' : 'asc',
    });
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {(['name', 'count'] as const).map((key) => (
            <SortableHeader
              key={key}
              label={key}
              sortKey={key}
              align={key === rightKey ? 'right' : 'left'}
              activeKey={sort.key}
              direction={sort.direction}
              onSort={onSort}
            />
          ))}
        </TableRow>
      </TableHeader>
    </Table>
  );
}

afterEach(cleanup);

it('sorts from the keyboard and reports the direction on the column', async () => {
  render(<Harness />);
  const name = screen.getByRole('columnheader', { name: 'name' });
  const count = screen.getByRole('columnheader', { name: 'count' });
  expect(name).toHaveAttribute('aria-sort', 'ascending');
  expect(count).toHaveAttribute('aria-sort', 'none');
  await userEvent.tab();
  await userEvent.tab();
  expect(screen.getByRole('button', { name: 'count' })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(count).toHaveAttribute('aria-sort', 'ascending');
  expect(name).toHaveAttribute('aria-sort', 'none');
  await userEvent.keyboard(' ');
  expect(count).toHaveAttribute('aria-sort', 'descending');
});

it('follows the column alignment', () => {
  render(<Harness rightKey="count" />);
  const name = screen.getByRole('columnheader', { name: 'name' });
  const count = screen.getByRole('columnheader', { name: 'count' });
  expect(name).toHaveClass('text-left');
  expect(name).not.toHaveClass('text-right');
  expect(count).toHaveClass('text-right');
  expect(screen.getByRole('button', { name: 'count' })).toHaveClass(
    'flex-row-reverse',
    'pointer-coarse:min-h-11'
  );
});
