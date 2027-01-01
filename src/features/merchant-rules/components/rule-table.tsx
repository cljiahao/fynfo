'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  PaginationControls,
  RowActions,
  SortableHeader,
  TableFrame,
} from '@/components/widgets';
import type { ReactNode } from 'react';
import { MERCHANT_MATCH_MODE_SHORT_LABELS } from '../constants';
import type { useRuleTable } from '../hooks/use-rule-table';
import {
  RULE_SORT_KEYS,
  ruleBankLabel,
  ruleCategoryLabel,
  ruleStatusLabel,
  type RuleSortKey,
} from '../lib/rule-table';
import type { MerchantRule } from '../types';

type Props = {
  view: ReturnType<typeof useRuleTable>;
  canEdit: boolean;
  onEdit: (rule: MerchantRule) => void;
  onDelete: (rule: MerchantRule) => void;
};

const COLUMN_LABELS: Record<RuleSortKey, string> = {
  rule: 'Rule',
  matches: 'Matches',
  bank: 'Bank',
  category: 'Category',
  status: 'Status',
};

const PAGE_SIZES = [10, 25, 50];

// Phones show each row as a card, so a cell carries the column name itself.
function Cell({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <TableCell className="wrap-anywhere whitespace-normal max-md:block max-md:px-0 max-md:py-1">
      {label && (
        <span className="text-muted-foreground mr-1 md:hidden">{label}:</span>
      )}
      {children}
    </TableCell>
  );
}

export function RuleTable({ view, canEdit, onEdit, onDelete }: Props) {
  const { sort, setSort } = view;

  function sortBy(key: RuleSortKey) {
    setSort({
      key,
      direction: sort.key === key && sort.direction === 'asc' ? 'desc' : 'asc',
    });
  }

  function header(key: RuleSortKey, label = COLUMN_LABELS[key]) {
    return (
      <SortableHeader
        label={label}
        sortKey={key}
        activeKey={sort.key}
        direction={sort.direction}
        onSort={sortBy}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="md:hidden">
        <Select
          value={`${sort.key}:${sort.direction}`}
          onValueChange={(value) => {
            const [key, direction] = value.split(':');
            setSort({
              key: key as RuleSortKey,
              direction: direction === 'desc' ? 'desc' : 'asc',
            });
          }}
        >
          <SelectTrigger aria-label="Sort" className="h-9 w-full text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RULE_SORT_KEYS.flatMap((key) =>
              (['asc', 'desc'] as const).map((direction) => (
                <SelectItem
                  key={`${key}:${direction}`}
                  value={`${key}:${direction}`}
                >
                  {COLUMN_LABELS[key]}, {direction === 'asc' ? 'A–Z' : 'Z–A'}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </div>
      <TableFrame
        // Phone cards carry their own borders.
        className="max-md:[&>[data-slot=table-frame-box]]:border-0"
        footer={
          <PaginationControls
            page={view.page}
            pageSize={view.pageSize}
            pageSizes={PAGE_SIZES}
            total={view.total}
            itemLabel="rule"
            onPageChange={view.setPage}
            onPageSizeChange={view.setPageSize}
          />
        }
      >
        <Table className="max-md:block">
          <TableHeader className="max-md:hidden">
            <TableRow>
              {header('rule')}
              {header('matches')}
              {header('category', 'Fills in')}
              {header('bank')}
              {header('status')}
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block max-md:space-y-3 max-md:[&_tr:last-child]:border">
            {view.rows.map((rule) => (
              <TableRow
                key={rule.id}
                className="max-md:block max-md:rounded-lg max-md:border max-md:p-3"
              >
                <Cell>
                  <span className="font-medium">{rule.label}</span>
                </Cell>
                <Cell label="Matches">
                  {MERCHANT_MATCH_MODE_SHORT_LABELS[rule.matchMode]}:{' '}
                  {rule.matchTexts.join(', ')}
                </Cell>
                <Cell label="Fills in">
                  {rule.displayName ?? 'Keeps extracted name'}
                  <span className="text-muted-foreground block text-xs">
                    {ruleCategoryLabel(rule)}
                  </span>
                </Cell>
                <Cell label="Bank">{ruleBankLabel(rule)}</Cell>
                <Cell label="Status">{ruleStatusLabel(rule)}</Cell>
                <Cell>
                  <RowActions
                    edit={{
                      label: `Edit rule ${rule.label}`,
                      onClick: () => onEdit(rule),
                      disabled: !canEdit,
                    }}
                    remove={{
                      label: `Delete rule ${rule.label}`,
                      onClick: () => onDelete(rule),
                      disabled: !canEdit,
                    }}
                  />
                </Cell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableFrame>
    </div>
  );
}
