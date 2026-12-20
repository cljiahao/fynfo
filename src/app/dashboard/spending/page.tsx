import { Suspense } from 'react';
import { ExpensesSkeleton } from '../expenses/expenses-skeleton';
import { SpendingView } from './spending-view';

export default function SpendingPage() {
  return (
    <Suspense fallback={<ExpensesSkeleton />}>
      <SpendingView />
    </Suspense>
  );
}
