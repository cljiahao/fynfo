import { HydrationReady } from '@/lib/page-hydration';
import { Suspense } from 'react';
import { ExpensesSkeleton } from '../expenses/expenses-skeleton';
import { ApplePaySheet } from './apple-pay-sheet';
import { SpendingView } from './spending-view';

export default function SpendingPage() {
  return (
    <Suspense fallback={<ExpensesSkeleton />}>
      <SpendingView />
      {/* A sibling so that a failed expenses refetch cannot unmount a new key. */}
      <ApplePaySheet />
      <HydrationReady />
    </Suspense>
  );
}
