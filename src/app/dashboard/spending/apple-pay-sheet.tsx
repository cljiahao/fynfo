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
import { SPENDING_SETUP_PARAM } from '@/lib/constants/routes';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  ADD_EXPENSE_BUTTON_ID,
  APPLE_PAY_SETUP_BUTTON_ID,
  parseSpendingAdd,
  parseSpendingSetup,
  parseSpendingView,
  SPENDING_REVIEW_PARAM,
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

  // The sheet opens from the URL, so it has no trigger to return focus to, and
  // a direct link can land on a tab without the setup button.
  const restoreFocus = (event: Event) => {
    const button =
      document.getElementById(APPLE_PAY_SETUP_BUTTON_ID) ??
      document.getElementById(ADD_EXPENSE_BUTTON_ID);
    if (!button) return;
    event.preventDefault();
    button.focus();
  };

  return (
    // Browser Back drops the URL param, so a held secret keeps the sheet open.
    <Sheet open={setup !== null || secretHeld} onOpenChange={changeOpen}>
      <SheetContent
        className="w-full overflow-y-auto p-4 sm:max-w-2xl"
        showCloseButton={!secretHeld}
        onCloseAutoFocus={restoreFocus}
      >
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
