import { PageHeader } from '@/components/widgets';
import { CaptureConfirm } from '@/features/expenses';
import { HydrationReady } from '@/lib/page-hydration';

export default function ExpenseCapturePage() {
  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Capture expense"
        description="Confirm an Apple Pay tap before it is saved"
      />
      <CaptureConfirm />
      <HydrationReady />
    </div>
  );
}
