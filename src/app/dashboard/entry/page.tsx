'use client';

import { PageHeader } from '@/components/widgets';
import { SnapshotForm } from '@/features/assets';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function EntryContent() {
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit') ?? undefined;

  return (
    <div className="max-w-content mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Snapshot entry"
        description="Record your account balances for a month"
      />
      <SnapshotForm editId={editId} />
    </div>
  );
}

export default function EntryPage() {
  return (
    <Suspense>
      <EntryContent />
    </Suspense>
  );
}
