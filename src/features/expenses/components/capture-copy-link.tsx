'use client';

// Client component: the link embeds this browser's own origin and uses the
// clipboard, neither of which exists on the server.
import { Button } from '@/components/ui/button';
import { useState, useSyncExternalStore } from 'react';
import { buildCaptureLinkTemplate } from '../lib/capture';

const noopSubscribe = () => () => undefined;
const readOrigin = () => window.location.origin;
const serverOrigin = () => '';

export function CaptureCopyLink() {
  const origin = useSyncExternalStore(noopSubscribe, readOrigin, serverOrigin);
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const link = origin ? buildCaptureLinkTemplate(origin) : '';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="mt-2 space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!link}
        onClick={() => void copy()}
      >
        {state === 'copied' ? 'Copied' : 'Copy my link'}
      </Button>
      {state === 'failed' && (
        <p role="status" className="text-muted-foreground text-xs">
          Could not copy automatically. Select the link below and copy it.
        </p>
      )}
      <pre
        className="bg-muted overflow-x-auto rounded-md p-3 text-xs break-all whitespace-pre-wrap select-all"
        data-testid="capture-link"
      >
        {link}
      </pre>
    </div>
  );
}
