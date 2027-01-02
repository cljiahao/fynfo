'use client';

import { useAmountVisibility } from '@/features/privacy';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatRecordedMonth } from '@/lib/utils/month';
import { ListFilter, Plus, Search, X } from 'lucide-react';
import { useId, useRef } from 'react';
import { EXPENSE_TYPE_LABELS, EXPENSE_TYPES } from '../constants';
import type { ShowFilter, SourceFilter } from '../lib/expense-table';

export interface ToolbarFilters {
  searchQuery: string;
  typeFilter: string;
  monthFilter: string;
  splitFilter: string;
  showFilter: ShowFilter;
  sourceFilter: SourceFilter;
}

export const DEFAULT_FILTERS: ToolbarFilters = {
  searchQuery: '',
  typeFilter: 'all',
  monthFilter: 'all',
  splitFilter: 'all',
  showFilter: 'spending',
  sourceFilter: 'all',
};

interface ExpenseTableToolbarProps {
  filters: ToolbarFilters;
  months: string[];
  onFiltersChange: (patch: Partial<ToolbarFilters>) => void;
  onAddRow: () => void;
}

// Presentational; the table owns the filter state and resets pagination.
export function ExpenseTableToolbar({
  filters,
  months,
  onFiltersChange,
  onAddRow,
}: ExpenseTableToolbarProps) {
  const { hidden, canReveal } = useAmountVisibility();
  const searchRef = useRef<HTMLInputElement>(null);
  const splitId = useId();
  const showId = useId();
  const sourceId = useId();
  const {
    searchQuery,
    typeFilter,
    monthFilter,
    splitFilter,
    showFilter,
    sourceFilter,
  } = filters;
  const popoverCount = [
    splitFilter !== DEFAULT_FILTERS.splitFilter,
    showFilter !== DEFAULT_FILTERS.showFilter,
    sourceFilter !== DEFAULT_FILTERS.sourceFilter,
  ].filter(Boolean).length;
  const isDefault = Object.entries(DEFAULT_FILTERS).every(
    ([key, value]) => filters[key as keyof ToolbarFilters] === value
  );

  return (
    <div className="flex flex-col gap-2 md:flex-row md:items-center">
      <div className="relative md:min-w-0 md:flex-1">
        <div className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center">
          <Search className="text-muted-foreground size-4" />
        </div>
        <Input
          ref={searchRef}
          value={hidden ? '' : searchQuery}
          disabled={hidden}
          onChange={(e) => {
            if (canReveal()) onFiltersChange({ searchQuery: e.target.value });
          }}
          aria-label="Search expenses"
          placeholder="Search item, person, amount..."
          className="h-9 px-8 text-sm"
        />
        {!hidden && searchQuery && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Clear search"
            className="absolute inset-y-0 right-0 size-9"
            onClick={() => {
              onFiltersChange({ searchQuery: '' });
              searchRef.current?.focus();
            }}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2 md:flex-nowrap">
        <Select
          value={typeFilter}
          onValueChange={(v) => onFiltersChange({ typeFilter: v })}
        >
          <SelectTrigger
            aria-label="Category"
            className="h-9 w-auto flex-auto text-xs md:w-[150px] md:flex-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {EXPENSE_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {EXPENSE_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={monthFilter}
          onValueChange={(v) => onFiltersChange({ monthFilter: v })}
        >
          <SelectTrigger
            aria-label="Month"
            className="h-9 w-auto flex-auto text-xs md:w-[130px] md:flex-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All time</SelectItem>
            {months.map((month) => (
              <SelectItem key={month} value={month}>
                {formatRecordedMonth(month)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className="h-9 flex-auto gap-1 text-xs has-[>svg]:px-2 md:flex-none md:gap-2 md:has-[>svg]:px-3"
            >
              <ListFilter className="size-4" />
              Filters
              {popoverCount > 0 && (
                <Badge variant="secondary">{popoverCount}</Badge>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor={splitId}>Split</Label>
              <Select
                value={splitFilter}
                onValueChange={(v) => onFiltersChange({ splitFilter: v })}
              >
                <SelectTrigger id={splitId} className="h-9 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="self">Self</SelectItem>
                  <SelectItem value="shared">Shared</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={showId}>Show</Label>
              <Select
                value={showFilter}
                onValueChange={(v) =>
                  onFiltersChange({ showFilter: v as ShowFilter })
                }
              >
                <SelectTrigger id={showId} className="h-9 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="spending">Spending</SelectItem>
                  <SelectItem value="hidden">
                    Transfers and repayments
                  </SelectItem>
                  <SelectItem value="all">Everything</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={sourceId}>Source</Label>
              <Select
                value={sourceFilter}
                onValueChange={(v) =>
                  onFiltersChange({ sourceFilter: v as SourceFilter })
                }
              >
                <SelectTrigger id={sourceId} className="h-9 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="captured">
                    {/* Matches the row line, so the colour explains itself. */}
                    <span
                      aria-hidden
                      className="bg-brand h-3.5 w-[3px] shrink-0"
                    />
                    Captured
                  </SelectItem>
                  <SelectItem value="other">Not captured</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              disabled={isDefault}
              onClick={() => onFiltersChange(DEFAULT_FILTERS)}
            >
              Clear filters
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      <Button
        size="sm"
        className="h-9 w-full md:w-auto"
        disabled={hidden}
        onClick={() => {
          if (canReveal()) onAddRow();
        }}
      >
        <Plus className="mr-1 size-4" />
        Add row
      </Button>
    </div>
  );
}
