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
import {
  SPENDING_EXPENSE_PARAM,
  SPENDING_SETUP_APPLE_PAY,
  SPENDING_SETUP_PARAM,
} from '@/lib/constants/routes';
import { cn } from '@/lib/utils';
import { ChevronDown, ClipboardCheck, Plus, Smartphone } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ExpensesSkeleton } from '../expenses/expenses-skeleton';
import {
  ADD_EXPENSE_BUTTON_ID,
  APPLE_PAY_SETUP_BUTTON_ID,
  parseSpendingAdd,
  parseSpendingExpense,
  parseSpendingSetup,
  parseSpendingView,
  SPENDING_REVIEW_PARAM,
  spendingHref,
  type SpendingView as SpendingViewId,
} from './spending-views';

// Icon only on a phone to fit beside the tabs; the overlay widens its touch
// area to 44px.
const TAB_ACTION_CLASS =
  "relative after:absolute after:-inset-[5px] after:content-[''] max-sm:w-9 max-sm:has-[>svg]:px-0 sm:after:hidden";

export function SpendingView() {
  const router = useRouter();
  const params = useSearchParams();
  const add = parseSpendingAdd(params.get('add'));
  const reviewOpen = params.get(SPENDING_REVIEW_PARAM) === '1';
  const setup = parseSpendingSetup(params.get(SPENDING_SETUP_PARAM));
  const target = parseSpendingExpense(params.get(SPENDING_EXPENSE_PARAM));
  // Only the table can act on an expense link, whatever view it names.
  const view = target ? 'transactions' : parseSpendingView(params.get('view'));
  const { data: expenses, isLoading, isError, refetch } = useExpenses();

  if (isLoading) return <ExpensesSkeleton />;
  if (isError) return <DashboardError reset={() => void refetch()} />;

  const changeAdd = (next: ExpenseAddMode | null) => {
    if (next === add) return;
    if (next) router.push(spendingHref({ add: next, view, setup }));
    else router.replace(spendingHref({ view, setup }), { scroll: false });
  };
  const changeView = (next: SpendingViewId) =>
    router.replace(spendingHref({ add, view: next, setup }), {
      scroll: false,
    });
  const changeReview = (next: boolean) =>
    router.replace(spendingHref({ add, view, review: next, setup }), {
      scroll: false,
    });
  const showExpense = (expense: string) =>
    router.replace(spendingHref({ add, expense, setup }), { scroll: false });
  const finishTarget = () =>
    router.replace(spendingHref({ add, view, review: reviewOpen, setup }), {
      scroll: false,
    });
  const openApplePaySetup = () =>
    router.push(spendingHref({ add, view, setup: SPENDING_SETUP_APPLE_PAY }));
  const hasOwed = buildPersonGroups(expenses ?? []).length > 0;

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Spending"
        description="Track your expenses and split shared costs"
        action={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button id={ADD_EXPENSE_BUTTON_ID}>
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
        target={target}
        onTargetDone={finishTarget}
        onShowExpense={showExpense}
        renderViews={(transactions) => (
          <PageViews
            label="Spending views"
            value={view}
            onValueChange={(next) => changeView(parseSpendingView(next))}
            action={
              view === 'overview' ? (
                <Button
                  variant="outline"
                  className={TAB_ACTION_CLASS}
                  onClick={() => changeReview(true)}
                >
                  <ClipboardCheck className="size-4 sm:mr-2" />
                  <span className="max-sm:sr-only">Review month</span>
                </Button>
              ) : view === 'transactions' ? (
                <Button
                  id={APPLE_PAY_SETUP_BUTTON_ID}
                  variant="outline"
                  className={TAB_ACTION_CLASS}
                  onClick={openApplePaySetup}
                >
                  <Smartphone className="size-4 sm:mr-2" />
                  <span className="max-sm:sr-only">Apple Pay setup</span>
                </Button>
              ) : null
            }
            views={[
              {
                id: 'overview',
                label: 'Overview',
                content: (
                  <>
                    <CaptureQueueBanner />
                    <div
                      className={cn(
                        'grid items-start gap-6',
                        hasOwed && 'lg:grid-cols-3 lg:items-stretch'
                      )}
                    >
                      <div
                        className={cn(
                          'min-w-0',
                          hasOwed &&
                            'lg:col-span-2 lg:flex lg:min-h-80 lg:flex-col lg:*:flex-1'
                        )}
                      >
                        <ExpenseChart expenses={expenses ?? []} />
                      </div>
                      {hasOwed && (
                        // Taking the list out of flow lets the chart alone set
                        // the row height, so a long list scrolls instead.
                        <div className="relative min-w-0">
                          <div className="lg:absolute lg:inset-0">
                            <OwedSummary expenses={expenses ?? []} />
                          </div>
                        </div>
                      )}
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
                content: <MerchantRulesPanel expenses={expenses ?? []} />,
              },
            ]}
          />
        )}
      />
      <ReviewMonthSheet open={reviewOpen} onOpenChange={changeReview} />
    </div>
  );
}
