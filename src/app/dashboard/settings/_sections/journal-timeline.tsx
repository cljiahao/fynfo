import { getJournalTimeline, TimelineList } from '@/features/investment-api';

export async function JournalTimeline() {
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
