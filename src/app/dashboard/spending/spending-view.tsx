'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageHeader } from '@/components/widgets';
import {
  ExpenseChart,
  ExpenseEntry,
  OwedSummary,
  useExpenses,
  type ExpenseAddMode,
} from '@/features/expenses';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { ChevronDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ExpensesSkeleton } from '../expenses/expenses-skeleton';
import { parseSpendingAdd, spendingHref } from './spending-views';

export function SpendingView() {
  const router = useRouter();
  const params = useSearchParams();
  const add = parseSpendingAdd(params.get('add'));
  const { data: expenses, isLoading, isError, refetch } = useExpenses();

  if (isLoading) return <ExpensesSkeleton />;
  if (isError) return <DashboardError reset={() => void refetch()} />;

  const changeAdd = (next: ExpenseAddMode | null) => {
    if (next === add) return;
    if (next) router.push(spendingHref({ add: next }));
    else router.replace(spendingHref(), { scroll: false });
  };

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Spending"
        description="Track your expenses and split shared costs"
        action={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus className="mr-2 size-4" />
                Add expense
                <ChevronDown className="ml-2 size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => changeAdd('manual')}>
                Manual
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => changeAdd('import')}>
                Import statement
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={PAGE_ROUTES.EXPENSE_CAPTURE}>Apple Pay</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <ExpenseEntry
        add={add}
        onAddChange={changeAdd}
        overview={
          <div className="space-y-6">
            <ExpenseChart expenses={expenses ?? []} />
            <OwedSummary expenses={expenses ?? []} />
          </div>
        }
      />
    </div>
  );
}
