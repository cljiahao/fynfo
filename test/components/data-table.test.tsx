// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

import { DataTable, type DataTableColumn } from '@/components/widgets';

interface Row {
  id: string;
  name: string;
}

const columns: DataTableColumn<Row>[] = [
  { header: 'Name', cell: (r) => r.name },
  { header: 'Id', cell: (r) => r.id, align: 'right' },
];

describe('DataTable', () => {
  it('renders a row per item', () => {
    render(
      <DataTable
        columns={columns}
        rows={[
          { id: 'a', name: 'Alpha' },
          { id: 'b', name: 'Beta' },
        ]}
        getRowKey={(r) => r.id}
      />
    );
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('renders the empty node when there are no rows', () => {
    render(
      <DataTable
        columns={columns}
        rows={[]}
        getRowKey={(r) => r.id}
        empty={<p>Nothing here</p>}
      />
    );
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('renders a screen-reader-only caption', () => {
    render(
      <DataTable
        columns={columns}
        rows={[{ id: 'a', name: 'Alpha' }]}
        getRowKey={(r) => r.id}
        caption="Items"
      />
    );
    expect(screen.getByText('Items')).toHaveClass('sr-only');
  });

  it('applies alignment classes to header and cells', () => {
    render(
      <DataTable
        columns={columns}
        rows={[{ id: 'a', name: 'Alpha' }]}
        getRowKey={(r) => r.id}
      />
    );
    expect(screen.getByRole('columnheader', { name: 'Id' })).toHaveClass(
      'text-right'
    );
    expect(screen.getByRole('cell', { name: 'a' })).toHaveClass('text-right');
  });
});
