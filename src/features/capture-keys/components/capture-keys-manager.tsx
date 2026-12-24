'use client';

// Client component: owns the TanStack Query read, the mutations and the one-time secret.
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ConfirmDeleteDialog } from '@/components/widgets/confirm-delete-dialog';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  useCaptureKeys,
  useCreateCaptureKey,
  useRevokeCaptureKey,
} from '../hooks/use-capture-keys';
import {
  MAX_ACTIVE_CAPTURE_KEYS,
  type CaptureKeySummary,
} from '../schemas/capture-keys-schemas';
import { CaptureKeySecret } from './capture-key-secret';

const GENERIC_ERROR = 'Something went wrong. Please try again.';
const RESET_WARNING =
  'Your capture encryption key failed its check and was reset. Earlier capture keys were revoked and unfiled taps were removed.';

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-SG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function CaptureKeysManager({
  onSecretHeldChange,
}: {
  /** True from the moment a key is requested until its secret is dismissed. */
  onSecretHeldChange?: (held: boolean) => void;
}) {
  const { data: keys = [], isPending, isError } = useCaptureKeys();
  const create = useCreateCaptureKey();
  const revoke = useRevokeCaptureKey();
  const [issued, setIssued] = useState<{ id: string; secret: string } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [resetWarning, setResetWarning] = useState(false);
  const [target, setTarget] = useState<CaptureKeySummary | null>(null);
  const [discard, setDiscard] = useState(false);

  // Includes the request: closing while it runs would also lose the secret.
  const secretHeld = create.isPending || issued !== null;
  useEffect(() => {
    if (!secretHeld) return;
    onSecretHeldChange?.(true);
    return () => onSecretHeldChange?.(false);
  }, [secretHeld, onSecretHeldChange]);

  async function createKey() {
    setError(null);
    try {
      const result = await create.mutateAsync();
      if (result.reset) setResetWarning(true);
      if (result.ok) {
        setIssued({ id: result.keyId, secret: result.secret });
      } else {
        setError(result.message);
      }
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      create.reset();
    }
  }

  async function confirmRevoke() {
    if (!target) return;
    try {
      const result = await revoke.mutateAsync({
        keyId: target.id,
        discardPending: discard,
      });
      if (result.ok) {
        toast.success(
          result.discarded > 0
            ? `Key revoked and ${result.discarded} unfiled removed`
            : 'Key revoked'
        );
        if (issued?.id === target.id) setIssued(null);
      } else {
        toast.error(result.message);
      }
    } catch {
      toast.error(GENERIC_ERROR);
    }
    setTarget(null);
  }

  if (isPending) return <Skeleton className="h-16 w-full" />;
  // A failed refetch must not replace a secret that cannot be shown again.
  if (isError && !issued) {
    return (
      <p role="alert" className="text-destructive text-sm">
        Could not load capture keys. Unlock your vault and try again.
      </p>
    );
  }

  const full = keys.length >= MAX_ACTIVE_CAPTURE_KEYS;

  return (
    <div className="bg-card space-y-3 rounded-xl border p-4">
      {keys.length > 0 && (
        <ul className="divide-y">
          {keys.map((key) => (
            <li
              key={key.id}
              className="flex items-center justify-between gap-3 py-2 first:pt-0"
            >
              <p className="text-sm">
                Created {formatDay(key.createdAt)}
                <span className="text-muted-foreground block text-xs">
                  {key.lastUsedAt
                    ? `Last used ${formatDay(key.lastUsedAt)}`
                    : 'Not used yet'}
                </span>
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDiscard(false);
                  setTarget(key);
                }}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      {resetWarning && (
        <p role="alert" className="text-destructive text-sm">
          {RESET_WARNING}
        </p>
      )}
      {issued && (
        <CaptureKeySecret
          key={issued.id}
          secret={issued.secret}
          onDone={() => setIssued(null)}
        />
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs">
          {full
            ? 'Revoke one key to create another.'
            : keys.length > 0
              ? 'To rotate, create a new key, paste it into the Shortcut, then revoke the old one.'
              : 'No capture key yet.'}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={full || create.isPending || issued !== null}
          onClick={() => void createKey()}
        >
          {create.isPending && <Spinner size="sm" />}
          {keys.length > 0 ? 'Create new key' : 'Create key'}
        </Button>
      </div>
      <ConfirmDeleteDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        title="Revoke capture key?"
        description="A Shortcut using this key stops saving taps. This cannot be undone."
        confirmLabel="Revoke"
        isPending={revoke.isPending}
        onConfirm={confirmRevoke}
        notice={
          <Label className="flex items-start gap-2 text-sm font-normal">
            <Checkbox
              checked={discard}
              onCheckedChange={(value) => setDiscard(value === true)}
            />
            Also discard taps from this key that are not filed yet
          </Label>
        }
      />
    </div>
  );
}
