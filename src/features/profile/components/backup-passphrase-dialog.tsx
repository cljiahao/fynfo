'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ProgressBar } from '@/components/widgets/progress-bar';
import { useId, useState } from 'react';
import {
  BACKUP_MIN_PASSPHRASE_LENGTH,
  passphraseStrength,
} from '../lib/backup-envelope';

const STRENGTH_LABELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];

interface BackupPassphraseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (passphrase: string) => void;
  /** `open` asks once for an existing backup's passphrase; `seal` (default)
   *  asks twice with a strength meter for a new one. */
  mode?: 'seal' | 'open';
}

export function BackupPassphraseDialog({
  open,
  onOpenChange,
  onConfirm,
  mode = 'seal',
}: BackupPassphraseDialogProps) {
  const opening = mode === 'open';
  const id = useId();
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');

  const tooShort = passphrase.length < BACKUP_MIN_PASSPHRASE_LENGTH;
  const mismatch = confirm.length > 0 && confirm !== passphrase;
  const canSubmit = opening
    ? passphrase.length > 0
    : !tooShort && confirm === passphrase;
  const strength = passphraseStrength(passphrase);

  function reset() {
    setPassphrase('');
    setConfirm('');
  }

  function handleOpenChange(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    const value = passphrase;
    reset();
    onConfirm(value);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {opening ? 'Open your backup' : 'Protect your backup'}
            </DialogTitle>
            <DialogDescription>
              {opening
                ? 'Enter the passphrase you chose when you exported this backup. It is used only on this device and is never sent to Fynfo.'
                : 'Choose a passphrase to encrypt the backup file. It is used only on this device and is never sent to Fynfo. If you lose it, the backup cannot be read and Fynfo cannot recover it.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`${id}-pass`}>Passphrase</Label>
            <Input
              id={`${id}-pass`}
              type="password"
              autoComplete={opening ? 'off' : 'new-password'}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              aria-describedby={`${id}-strength`}
            />
            {!opening && (
              <div
                id={`${id}-strength`}
                className="text-muted-foreground space-y-1 text-xs"
              >
                <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full">
                  <ProgressBar
                    segments={[
                      { pct: (strength / 4) * 100, className: 'fill-primary' },
                    ]}
                  />
                </div>
                <p>
                  {passphrase.length === 0
                    ? `At least ${BACKUP_MIN_PASSPHRASE_LENGTH} characters.`
                    : STRENGTH_LABELS[tooShort ? 0 : strength]}
                  {tooShort && passphrase.length > 0
                    ? ` (minimum ${BACKUP_MIN_PASSPHRASE_LENGTH} characters)`
                    : ''}
                </p>
              </div>
            )}
          </div>
          {!opening && (
            <div className="space-y-2">
              <Label htmlFor={`${id}-confirm`}>Confirm passphrase</Label>
              <Input
                id={`${id}-confirm`}
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                aria-invalid={mismatch}
              />
              {mismatch && (
                <p role="alert" className="text-destructive text-xs">
                  Passphrases do not match.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {opening ? 'Open backup' : 'Encrypt and export'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
