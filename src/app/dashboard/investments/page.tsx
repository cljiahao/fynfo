import { PageHeader, SectionHeader } from '@/components/widgets';
import { getJournalTimeline, TimelineList } from '@/features/investment-api';

export const dynamic = 'force-dynamic';

async function Timeline() {
  let events;
  try {
    events = await getJournalTimeline();
  } catch {
    // The same opaque message covers a locked vault and a failed read.
    return (
      <p className="text-muted-foreground text-sm">
        The timeline is unavailable. Unlock your vault and reload.
      </p>
    );
  }
  return <TimelineList events={events} />;
}

export default function InvestmentsPage() {
  return (
    <div className="max-w-site mx-auto w-full space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader title="Investments" />
      <section className="space-y-3">
        <SectionHeader title="Journal timeline" />
        <Timeline />
      </section>
    </div>
  );
}
