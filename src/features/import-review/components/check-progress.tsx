'use client';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { IMPORT_REVIEW_COPY } from '../constants';

/** The automatic check reports here and leaves the rest of the dialog usable. */
export function CheckProgress({ onCancel }: { onCancel?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
      <Spinner className="text-brand size-4 motion-reduce:animate-none" />
      <p role="status" className="text-muted-foreground min-w-0 flex-1 text-sm">
        {IMPORT_REVIEW_COPY.checking}
      </p>
      {onCancel && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11"
          onClick={onCancel}
        >
          Cancel check
        </Button>
      )}
    </div>
  );
}
