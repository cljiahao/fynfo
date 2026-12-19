import { SectionHeader } from '@/components/widgets';
import { CallersManager } from '@/features/investment-api';
import { JournalTimeline } from './journal-timeline';

export function AdvancedSection() {
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <SectionHeader
          title="API callers"
          level="subsection"
          description="Register the services allowed to use your investment API and rotate or revoke their keys."
        />
        <CallersManager />
      </section>
      <section className="space-y-3">
        <SectionHeader title="Journal timeline" level="subsection" />
        <JournalTimeline />
      </section>
    </div>
  );
}
