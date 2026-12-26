import { HouseholdSpendingView } from '@/features/household';
import { HydrationReady } from '@/lib/page-hydration';

export default function HouseholdSpendingPage() {
  return (
    <div className="max-w-site mx-auto w-full px-4 py-6 sm:px-6 sm:py-8">
      <HouseholdSpendingView />
      <HydrationReady />
    </div>
  );
}
