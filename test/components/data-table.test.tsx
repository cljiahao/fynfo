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

  it('lines figures up under a right-aligned column', () => {
    render(
      <DataTable
        columns={columns}
        rows={[{ id: 'a', name: 'Alpha' }]}
        getRowKey={(r) => r.id}
      />
    );
    expect(screen.getByRole('cell', { name: 'a' })).toHaveClass('tabular-nums');
    expect(screen.getByRole('cell', { name: 'Alpha' })).not.toHaveClass(
      'tabular-nums'
    );
  });

  it('keeps the actions header for screen readers only', () => {
    render(
      <DataTable
        columns={[{ header: 'Actions', cell: () => 'x', actions: true }]}
        rows={[{ id: 'a', name: 'Alpha' }]}
        getRowKey={(r) => r.id}
      />
    );
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toHaveClass(
      'text-right'
    );
    expect(screen.getByText('Actions')).toHaveClass('sr-only');
  });

  it('highlights body rows only', () => {
    render(
      <DataTable
        columns={columns}
        rows={[{ id: 'a', name: 'Alpha' }]}
        getRowKey={(r) => r.id}
      />
    );
    const [head, body] = screen.getAllByRole('rowgroup');
    expect(head).toHaveClass('bg-muted/50');
    expect(body).toHaveClass('[&_tr:hover]:bg-muted/50');
    for (const row of screen.getAllByRole('row')) {
      expect(row).not.toHaveClass('hover:bg-muted/50');
    }
  });
});
