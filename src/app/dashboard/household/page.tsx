import { HydrationReady } from '@/lib/page-hydration';
import { HouseholdWithSavings } from './household-with-savings';

export default function HouseholdPage() {
  return (
    <div className="max-w-site mx-auto w-full px-4 py-6 sm:px-6 sm:py-8">
      <HouseholdWithSavings />
      <HydrationReady />
    </div>
  );
}
