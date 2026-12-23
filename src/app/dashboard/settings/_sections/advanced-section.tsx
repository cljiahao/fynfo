import { SectionHeader } from '@/components/widgets';
import { CaptureKeysManager } from '@/features/capture-keys';
import { CallersManager } from '@/features/investment-api';

export function AdvancedSection() {
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <SectionHeader
          title="Apple Pay capture key"
          level="subsection"
          description="Lets your Shortcut save taps in the background. It can only add taps, never read your data."
        />
        <CaptureKeysManager />
      </section>
      <section className="space-y-3">
        <SectionHeader
          title="API callers"
          level="subsection"
          description="Register the services allowed to use your investment API and rotate or revoke their keys."
        />
        <CallersManager />
      </section>
    </div>
  );
}
