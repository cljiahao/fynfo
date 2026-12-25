'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EXPENSE_TYPE_LABELS } from '@/features/expenses';
import { Plus, Search, X } from 'lucide-react';
import { useRef } from 'react';
import { MERCHANT_BANKS } from '../constants';
import type { RuleFilters } from '../lib/rule-table';
import { RuleLimitsInfo } from './rule-limits-info';

type Props = {
  filters: RuleFilters;
  /** Search and filters have nothing to act on until a rule exists. */
  filterable: boolean;
  canAdd: boolean;
  onFilters: (patch: Partial<RuleFilters>) => void;
  onNew: () => void;
};

export function RuleToolbar({
  filters,
  filterable,
  canAdd,
  onFilters,
  onNew,
}: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
      {filterable && (
        <>
          <div className="relative lg:min-w-0 lg:flex-1">
            <div className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center">
              <Search className="text-muted-foreground size-4" />
            </div>
            <Input
              ref={searchRef}
              value={filters.query}
              onChange={(e) => onFilters({ query: e.target.value })}
              aria-label="Search rules"
              placeholder="Search rule, words, item or category"
              className="h-9 px-8 text-sm"
            />
            {filters.query && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Clear search"
                className="absolute inset-y-0 right-0 size-9"
                onClick={() => {
                  onFilters({ query: '' });
                  searchRef.current?.focus();
                }}
              >
                <X className="size-4" />
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2 lg:flex-nowrap">
            <Select
              value={filters.bank}
              onValueChange={(bank) =>
                onFilters({ bank: bank as RuleFilters['bank'] })
              }
            >
              <SelectTrigger
                aria-label="Bank"
                className="h-9 w-auto flex-auto text-xs lg:w-[130px] lg:flex-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any bank</SelectItem>
                <SelectItem value="every">All-bank rules</SelectItem>
                {MERCHANT_BANKS.map((bank) => (
                  <SelectItem key={bank} value={bank}>
                    {bank.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filters.category}
              onValueChange={(category) =>
                onFilters({ category: category as RuleFilters['category'] })
              }
            >
              <SelectTrigger
                aria-label="Category"
                className="h-9 w-auto flex-auto text-xs lg:w-[150px] lg:flex-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                <SelectItem value="none">Keep current category</SelectItem>
                {Object.entries(EXPENSE_TYPE_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filters.status}
              onValueChange={(status) =>
                onFilters({ status: status as RuleFilters['status'] })
              }
            >
              <SelectTrigger
                aria-label="Status"
                className="h-9 w-auto flex-auto text-xs lg:w-[120px] lg:flex-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any status</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="paused">Paused</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </>
      )}
      <div className="flex gap-2 lg:ml-auto">
        <RuleLimitsInfo />
        <Button
          type="button"
          size="sm"
          className="h-9 flex-1 lg:flex-none"
          disabled={!canAdd}
          onClick={onNew}
        >
          <Plus className="mr-1 size-4" />
          New rule
        </Button>
      </div>
    </div>
  );
}
