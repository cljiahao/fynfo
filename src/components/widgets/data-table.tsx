import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils/index';
import type { ReactNode } from 'react';

type ColumnAlign = 'left' | 'right' | 'center';

const ALIGN_CLASS: Record<ColumnAlign, string> = {
  left: 'text-left',
  right: 'text-right tabular-nums',
  center: 'text-center',
};

export interface DataTableColumn<Row> {
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  className?: string;
  align?: ColumnAlign;
  /** Row buttons: the header is read out but not shown. */
  actions?: boolean;
}

function columnClass<Row>({ actions, align, className }: DataTableColumn<Row>) {
  const side = align ?? (actions ? 'right' : undefined);
  return cn(side && ALIGN_CLASS[side], className);
}

interface DataTableProps<Row> {
  columns: DataTableColumn<Row>[];
  rows: Row[];
  getRowKey: (row: Row) => string;
  empty?: ReactNode;
  caption?: string;
  className?: string;
}

export function DataTable<Row>({
  columns,
  rows,
  getRowKey,
  empty,
  caption,
  className,
}: DataTableProps<Row>) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <Table className={className}>
      {caption && <TableCaption className="sr-only">{caption}</TableCaption>}
      <TableHeader>
        <TableRow>
          {columns.map((column, index) => (
            <TableHead key={index} className={columnClass(column)}>
              {column.actions ? (
                <span className="sr-only">{column.header}</span>
              ) : (
                column.header
              )}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={getRowKey(row)}>
            {columns.map((column, index) => (
              <TableCell key={index} className={columnClass(column)}>
                {column.cell(row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
