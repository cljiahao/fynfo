'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { useRef, useState, type ReactNode } from 'react';
import { useReturnFocus } from './use-return-focus';

interface ConfirmDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  isPending: boolean;
  onConfirm: () => void | Promise<void>;
  confirmLabel?: string;
  disabled?: boolean;
  notice?: ReactNode;
  /** Runs first on close. Calling preventDefault keeps focus where it was put. */
  onCloseAutoFocus?: (event: Event) => void;
}

/** Cancel precedes the confirm button, so it takes initial focus and Enter never confirms by accident. */
export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  description,
  isPending,
  onConfirm,
  confirmLabel = 'Delete',
  disabled = false,
  notice,
  onCloseAutoFocus,
}: ConfirmDeleteDialogProps) {
  const [inFlight, setInFlight] = useState(false);
  // State alone lags a synchronous second click; the ref closes that window.
  const inFlightRef = useRef(false);
  const busy = isPending || inFlight;
  const returnFocus = useReturnFocus();

  async function handleConfirm() {
    if (busy || inFlightRef.current) return;
    inFlightRef.current = true;
    setInFlight(true);
    try {
      await onConfirm();
    } catch {
      // The caller owns error UI (mutation state, toast or inline message); a rejection here must not become unhandled.
    } finally {
      inFlightRef.current = false;
      setInFlight(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        {...returnFocus}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (!event.defaultPrevented) returnFocus.onCloseAutoFocus(event);
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <span>{description}</span>
          </DialogDescription>
        </DialogHeader>
        {notice}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            disabled={busy || disabled}
          >
            {busy && <Spinner size="sm" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
