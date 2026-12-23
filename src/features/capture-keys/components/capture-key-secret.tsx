'use client';

// Client component: needs navigator.clipboard and local copied state.
import { Button } from '@/components/ui/button';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

export function CaptureKeySecret({
  secret,
  onDone,
}: {
  secret: string;
  onDone: () => void;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="bg-muted space-y-2 rounded-lg p-3">
      <p className="text-sm font-medium">
        Copy this key now. It is shown only once.
      </p>
      <code
        className="bg-background block rounded-md border p-2 text-xs break-all select-all"
        data-testid="capture-key-secret"
      >
        {secret}
      </code>
      <p className="text-muted-foreground text-xs">
        Paste it into the Shortcut&apos;s Authorization header, after{' '}
        <code>Bearer </code>.
      </p>
      {state === 'failed' && (
        <p role="status" className="text-muted-foreground text-xs">
          Could not copy automatically. Select the key and copy it.
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => void copy()}>
          {state === 'copied' ? <Check /> : <Copy />}
          {state === 'copied' ? 'Copied' : 'Copy key'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
