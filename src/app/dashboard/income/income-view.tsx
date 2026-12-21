'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import { Button } from '@/components/ui/button';
import { PageHeader, PageViews } from '@/components/widgets';
import { useProfile } from '@/features/profile';
import {
  SalaryChart,
  SalaryFormDialog,
  SalarySummary,
  SalarySummaryCards,
  SalaryTable,
  TaxReliefsList,
  useSalaryRecords,
} from '@/features/salary';
import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { IncomeSkeleton } from './income-skeleton';
import { INCOME_ADD_RECORD, incomeHref, parseIncomeView } from './income-views';

export function IncomeView() {
  const router = useRouter();
  const params = useSearchParams();
  const addOpen = params.get('add') === INCOME_ADD_RECORD;
  const view = parseIncomeView(params.get('view'));
  const taxView = view === 'tax';

  const { data: records, isLoading, isError, refetch } = useSalaryRecords();
  const profile = useProfile();
  const [editId, setEditId] = useState<string | undefined>();

  if (isLoading) return <IncomeSkeleton />;
  if (isError) return <DashboardError reset={() => void refetch()} />;

  const base = incomeHref({ tax: taxView });
  const openAdd = () => router.push(incomeHref({ tax: taxView, add: true }));
  const closeDialog = () => {
    setEditId(undefined);
    if (addOpen) router.replace(base, { scroll: false });
  };

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Income"
        description="Track your salary growth, tax, and CPF contributions"
        action={
          <Button onClick={openAdd}>
            <Plus className="mr-2 size-4" />
            Add record
          </Button>
        }
      />

      <PageViews
        label="Income views"
        value={view}
        onValueChange={(next) =>
          router.replace(incomeHref({ tax: parseIncomeView(next) === 'tax' }), {
            scroll: false,
          })
        }
        views={[
          {
            id: 'salary',
            label: 'Salary',
            content: (
              <>
                <SalarySummaryCards
                  compact
                  records={records ?? []}
                  profile={profile}
                />
                <SalaryChart records={records ?? []} />
                <SalaryTable onEdit={setEditId} />
              </>
            ),
          },
          {
            id: 'tax',
            label: 'Tax & CPF',
            content: (
              <>
                <TaxReliefsList records={records ?? []} profile={profile} />
                <SalarySummary records={records ?? []} profile={profile} />
              </>
            ),
          },
        ]}
      />

      <SalaryFormDialog
        open={addOpen || editId !== undefined}
        onOpenChange={(next) => {
          if (!next) closeDialog();
        }}
        editId={editId}
      />
    </div>
  );
}
