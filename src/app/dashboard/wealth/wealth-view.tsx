'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageHeader, PageViews } from '@/components/widgets';
import {
  AssetLineChart,
  calculateTotal,
  CategoryBreakdown,
  SnapshotForm,
  SnapshotTable,
  SummaryCards,
  useChartData,
  useSnapshots,
} from '@/features/assets';
import {
  DistributionsSection,
  EquityTradeData,
  HoldingsTable,
  PortfolioSummary,
  TradeFormDialog,
  TradeTable,
  useTrades,
} from '@/features/equity';
import { JournalTab } from '@/features/investment-api';
import { ChevronDown, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { MonthlyPlan } from './monthly-plan';
import { WealthSkeleton } from './wealth-skeleton';
import { parseWealthView, WEALTH_VIEWS, wealthHref } from './wealth-views';

const VIEW_LABELS: Record<(typeof WEALTH_VIEWS)[number], string> = {
  overview: 'Overview',
  holdings: 'Holdings & trades',
  dividends: 'Dividends',
  history: 'History',
  journal: 'Journal',
};

export function WealthView() {
  const router = useRouter();
  const params = useSearchParams();
  const view = parseWealthView(params.get('view'));
  const add = params.get('add');
  const editId = params.get('edit') ?? undefined;

  const {
    data: snapshots,
    isLoading: snapshotsLoading,
    isError: snapshotsError,
    refetch: refetchSnapshots,
  } = useSnapshots();
  const {
    data: trades,
    isLoading: tradesLoading,
    isError: tradesError,
    refetch: refetchTrades,
  } = useTrades();
  const [editTrade, setEditTrade] = useState<EquityTradeData | undefined>();

  const snapshotsWithTotals = (snapshots ?? []).map((s) => ({
    ...s,
    total: calculateTotal(s.entries),
  }));
  // useChartData is a hook — must run before any conditional return.
  const chartData = useChartData(snapshots);
  const latest = snapshots?.[snapshots.length - 1];

  if (snapshotsLoading || tradesLoading) return <WealthSkeleton />;
  if (snapshotsError || tradesError) {
    return (
      <DashboardError
        reset={() => {
          void refetchSnapshots();
          void refetchTrades();
        }}
      />
    );
  }

  const base = wealthHref(view);
  const open = (query: string) =>
    router.push(`${base}${base.includes('?') ? '&' : '?'}${query}`);
  const closeDialogs = () => router.replace(base, { scroll: false });
  const tradeOpen = add === 'trade' || editTrade !== undefined;

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Wealth"
        description="Your net worth, holdings and dividends in one place"
        action={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus className="mr-2 size-4" />
                Add
                <ChevronDown className="ml-2 size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => open('add=snapshot')}>
                Snapshot
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => open('add=trade')}>
                Trade
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <PageViews
        label="Wealth views"
        value={view}
        onValueChange={(next) =>
          router.replace(wealthHref(parseWealthView(next)), { scroll: false })
        }
        views={[
          {
            id: 'overview',
            label: VIEW_LABELS.overview,
            content: (
              <>
                <SummaryCards
                  compact
                  snapshots={snapshotsWithTotals.slice(-2)}
                />
                <div className="grid gap-6 lg:grid-cols-3">
                  <div className="lg:col-span-2">
                    <AssetLineChart data={chartData} />
                  </div>
                  <CategoryBreakdown snapshot={latest} />
                </div>
                <Accordion type="single" collapsible>
                  <AccordionItem value="monthly-plan">
                    <AccordionTrigger>Monthly plan</AccordionTrigger>
                    <AccordionContent>
                      <MonthlyPlan snapshot={latest} assetsReady />
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              </>
            ),
          },
          {
            id: 'holdings',
            label: VIEW_LABELS.holdings,
            content: (
              <>
                <PortfolioSummary trades={trades ?? []} />
                <HoldingsTable trades={trades ?? []} />
                <TradeTable
                  trades={trades ?? []}
                  onEdit={(trade) => setEditTrade(trade)}
                />
              </>
            ),
          },
          {
            id: 'dividends',
            label: VIEW_LABELS.dividends,
            content: <DistributionsSection trades={trades ?? []} />,
          },
          {
            id: 'history',
            label: VIEW_LABELS.history,
            content: <SnapshotTable snapshots={snapshots ?? []} />,
          },
          {
            id: 'journal',
            label: VIEW_LABELS.journal,
            content: <JournalTab />,
          },
        ]}
      />

      <TradeFormDialog
        open={tradeOpen}
        onOpenChange={(next) => {
          if (next) return;
          setEditTrade(undefined);
          if (add === 'trade') closeDialogs();
        }}
        editTrade={editTrade}
      />

      <Dialog
        open={add === 'snapshot'}
        onOpenChange={(next) => {
          if (!next) closeDialogs();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogTitle className="sr-only">Snapshot entry</DialogTitle>
          <DialogDescription className="sr-only">
            Record your account balances for a month
          </DialogDescription>
          <SnapshotForm editId={editId} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
