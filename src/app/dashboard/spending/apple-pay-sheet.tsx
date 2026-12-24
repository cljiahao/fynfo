'use client';

// Client component: the sheet follows the URL and holds itself open while a
// one-time capture key is on screen.
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { CaptureKeysManager } from '@/features/capture-keys';
import { ApplePaySetup } from '@/features/expenses';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  parseSpendingAdd,
  parseSpendingSetup,
  parseSpendingView,
  SPENDING_REVIEW_PARAM,
  SPENDING_SETUP_PARAM,
  spendingHref,
} from './spending-views';

export function ApplePaySheet() {
  const router = useRouter();
  const params = useSearchParams();
  const setup = parseSpendingSetup(params.get(SPENDING_SETUP_PARAM));
  const [secretHeld, setSecretHeld] = useState(false);

  const changeOpen = (open: boolean) => {
    if (open || secretHeld) return;
    router.replace(
      spendingHref({
        add: parseSpendingAdd(params.get('add')),
        view: parseSpendingView(params.get('view')),
        review: params.get(SPENDING_REVIEW_PARAM) === '1',
      }),
      { scroll: false }
    );
  };

  return (
    // Browser Back drops the URL param, so a held secret keeps the sheet open.
    <Sheet open={setup !== null || secretHeld} onOpenChange={changeOpen}>
      <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Apple Pay setup</SheetTitle>
          <SheetDescription>
            A Shortcut saves each Apple Pay tap in the background, and Fynfo
            files it when you next unlock.
          </SheetDescription>
        </SheetHeader>
        <CaptureKeysManager onSecretHeldChange={setSecretHeld} />
        <ApplePaySetup />
      </SheetContent>
    </Sheet>
  );
}
