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
  useSalaryRecords,
} from '@/features/salary';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { SalarySkeleton } from './salary-skeleton';

export default function SalaryPage() {
  const { data: records, isLoading, isError, refetch } = useSalaryRecords();
  const profile = useProfile();
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | undefined>();

  if (isLoading) return <SalarySkeleton />;
  if (isError) return <DashboardError reset={() => void refetch()} />;

  function handleAdd() {
    setEditId(undefined);
    setFormOpen(true);
  }

  function handleEdit(id: string) {
    setEditId(id);
    setFormOpen(true);
  }

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Salary"
        description="Track your salary growth, tax, and CPF contributions"
        action={
          <Button onClick={handleAdd}>
            <Plus className="mr-2 size-4" />
            Add Record
          </Button>
        }
      />

      <PageViews
        label="Salary views"
        views={[
          {
            id: 'history',
            label: 'Records',
            content: <SalaryTable onEdit={handleEdit} />,
          },
          {
            id: 'trends',
            label: 'Trends',
            content: (
              <>
                <SalarySummaryCards
                  compact
                  records={records ?? []}
                  profile={profile}
                />
                <SalaryChart records={records ?? []} />
              </>
            ),
          },
          {
            id: 'tax',
            label: 'Tax & CPF',
            content: (
              <SalarySummary records={records ?? []} profile={profile} />
            ),
          },
        ]}
      />

      <SalaryFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editId={editId}
      />
    </div>
  );
}
