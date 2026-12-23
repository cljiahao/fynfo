import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/widgets';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';
import { CaptureShortcutHelp } from './capture-shortcut-help';

export function ApplePaySetup() {
  return (
    <section aria-labelledby="apple-pay-setup" className="space-y-4">
      <SectionHeader
        id="apple-pay-setup"
        title="Apple Pay capture"
        description="A Shortcut saves each Apple Pay tap in the background, and Fynfo files it when you next unlock."
        action={
          <Button asChild variant="outline" size="sm">
            <Link href={`${PAGE_ROUTES.SETTINGS}?section=advanced`}>
              Capture key
            </Link>
          </Button>
        }
      />
      <CaptureShortcutHelp />
    </section>
  );
}
