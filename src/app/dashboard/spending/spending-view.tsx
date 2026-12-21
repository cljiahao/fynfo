'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageHeader, PageViews } from '@/components/widgets';
import {
  ApplePaySetup,
  buildPersonGroups,
  CaptureQueueBanner,
  ExpenseChart,
  ExpenseEntry,
  OwedSummary,
  useExpenses,
  type ExpenseAddMode,
} from '@/features/expenses';
import { MerchantRulesPanel } from '@/features/merchant-rules';
import { ReviewMonthSheet } from '@/features/review';
import { cn } from '@/lib/utils';
import { ChevronDown, ClipboardCheck, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ExpensesSkeleton } from '../expenses/expenses-skeleton';
import {
  parseSpendingAdd,
  parseSpendingView,
  SPENDING_REVIEW_PARAM,
  spendingHref,
  type SpendingView as SpendingViewId,
} from './spending-views';

export function SpendingView() {
  const router = useRouter();
  const params = useSearchParams();
  const add = parseSpendingAdd(params.get('add'));
  const view = parseSpendingView(params.get('view'));
  const [reviewOpen, setReviewOpen] = useState(
    params.get(SPENDING_REVIEW_PARAM) === '1'
  );
  const { data: expenses, isLoading, isError, refetch } = useExpenses();

  if (isLoading) return <ExpensesSkeleton />;
  if (isError) return <DashboardError reset={() => void refetch()} />;

  const changeAdd = (next: ExpenseAddMode | null) => {
    if (next === add) return;
    if (next) router.push(spendingHref({ add: next, view }));
    else router.replace(spendingHref({ view }), { scroll: false });
  };
  const changeView = (next: SpendingViewId) =>
    router.replace(spendingHref({ add, view: next }), { scroll: false });
  const changeReview = (next: boolean) => {
    setReviewOpen(next);
    if (!next && params.get(SPENDING_REVIEW_PARAM))
      router.replace(spendingHref({ add, view }), { scroll: false });
  };
  const hasOwed = buildPersonGroups(expenses ?? []).length > 0;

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
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <ExpenseEntry
        add={add}
        onAddChange={changeAdd}
        renderViews={(transactions) => (
          <PageViews
            label="Spending views"
            value={view}
            onValueChange={(next) => changeView(parseSpendingView(next))}
            views={[
              {
                id: 'overview',
                label: 'Overview',
                content: (
                  <>
                    <CaptureQueueBanner />
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        onClick={() => changeReview(true)}
                      >
                        <ClipboardCheck className="mr-2 size-4" />
                        Review month
                      </Button>
                    </div>
                    <div
                      className={cn(
                        'grid items-start gap-6',
                        hasOwed && 'lg:grid-cols-2'
                      )}
                    >
                      <ExpenseChart expenses={expenses ?? []} />
                      <OwedSummary expenses={expenses ?? []} />
                    </div>
                  </>
                ),
              },
              {
                id: 'transactions',
                label: 'Transactions',
                content: transactions,
              },
              {
                id: 'rules',
                label: 'Rules',
                content: (
                  <>
                    <MerchantRulesPanel />
                    <ApplePaySetup />
                  </>
                ),
              },
            ]}
          />
        )}
      />
      <ReviewMonthSheet open={reviewOpen} onOpenChange={changeReview} />
    </div>
  );
}
