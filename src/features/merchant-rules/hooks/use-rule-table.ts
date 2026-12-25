import { useState } from 'react';
import {
  DEFAULT_RULE_FILTERS,
  DEFAULT_RULE_SORT,
  filterRules,
  sortRules,
  type RuleFilters,
  type RuleSort,
} from '../lib/rule-table';
import type { MerchantRule } from '../types';

/** Held by the manager so the view survives the editor replacing the list. */
export function useRuleTable(rules: MerchantRule[]) {
  const [filters, setFilters] = useState(DEFAULT_RULE_FILTERS);
  const [sort, setSort] = useState(DEFAULT_RULE_SORT);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const found = sortRules(filterRules(rules, filters), sort);
  const lastPage = Math.max(0, Math.ceil(found.length / pageSize) - 1);
  // An empty result can be a reload in progress, which must not lose the page.
  if (found.length > 0 && page > lastPage) setPage(lastPage);
  const currentPage = Math.min(page, lastPage);
  return {
    filters,
    sort,
    page: currentPage,
    pageSize,
    total: found.length,
    rows: found.slice(currentPage * pageSize, (currentPage + 1) * pageSize),
    setPage,
    setFilters(patch: Partial<RuleFilters>) {
      setFilters((current) => ({ ...current, ...patch }));
      setPage(0);
    },
    setSort(next: RuleSort) {
      setSort(next);
      setPage(0);
    },
    setPageSize(size: number) {
      setPageSize(size);
      setPage(0);
    },
  };
}
