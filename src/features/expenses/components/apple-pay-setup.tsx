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
        description="A Shortcut sends each Apple Pay tap here so you confirm it before it is saved."
        action={
          <Button asChild variant="outline" size="sm">
            <Link href={PAGE_ROUTES.EXPENSE_CAPTURE}>Open capture page</Link>
          </Button>
        }
      />
      <CaptureShortcutHelp />
    </section>
  );
}
