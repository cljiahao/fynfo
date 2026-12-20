'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/widgets';
import { useProfile } from '@/features/profile';
import {
  SalaryChart,
  SalaryFormDialog,
  SalarySummary,
  SalarySummaryCards,
  SalaryTable,
  useSalaryRecords,
} from '@/features/salary';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { IncomeSkeleton } from './income-skeleton';
import { INCOME_ADD_RECORD, incomeHref } from './income-views';

const TAX_SECTION = 'tax-cpf';

export function IncomeView() {
  const router = useRouter();
  const params = useSearchParams();
  const addOpen = params.get('add') === INCOME_ADD_RECORD;
  const taxRequested = params.get('view') === 'tax';

  const { data: records, isLoading, isError, refetch } = useSalaryRecords();
  const profile = useProfile();
  const [editId, setEditId] = useState<string | undefined>();
  const [openSections, setOpenSections] = useState<string[]>(
    taxRequested ? [TAX_SECTION] : []
  );
  // Derived during render: the section opens when ?view=tax appears after mount, not just on first mount.
  const [seenTaxRequested, setSeenTaxRequested] = useState(taxRequested);
  if (seenTaxRequested !== taxRequested) {
    setSeenTaxRequested(taxRequested);
    if (taxRequested && !openSections.includes(TAX_SECTION)) {
      setOpenSections([...openSections, TAX_SECTION]);
    }
  }
  const taxRef = useRef<HTMLDivElement>(null);
  const loaded = !isLoading && !isError;

  // Scrolling waits for the loaded layout; the skeleton has no Tax & CPF section.
  useEffect(() => {
    if (taxRequested && loaded) {
      taxRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [taxRequested, loaded]);

  if (isLoading) return <IncomeSkeleton />;
  if (isError) return <DashboardError reset={() => void refetch()} />;

  const base = incomeHref({ tax: taxRequested });
  const openAdd = () =>
    router.push(incomeHref({ tax: taxRequested, add: true }));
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

      <SalarySummaryCards compact records={records ?? []} profile={profile} />
      <SalaryChart records={records ?? []} />
      <SalaryTable onEdit={setEditId} />

      <div ref={taxRef}>
        <Accordion
          type="multiple"
          value={openSections}
          onValueChange={setOpenSections}
        >
          <AccordionItem value={TAX_SECTION}>
            <AccordionTrigger>Tax &amp; CPF</AccordionTrigger>
            <AccordionContent className="space-y-4">
              <SalarySummary records={records ?? []} profile={profile} />
              <p className="text-muted-foreground text-sm">
                Reliefs are edited in{' '}
                <Link
                  href={`${PAGE_ROUTES.SETTINGS}?section=tax-reliefs`}
                  className="underline"
                >
                  Settings
                </Link>
                .
              </p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>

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
