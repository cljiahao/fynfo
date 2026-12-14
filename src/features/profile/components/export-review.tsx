'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useEffect, useId, useRef, useState } from 'react';
import { restorePersonalData } from '../actions/restore-actions';
import { BackupError, openBackup } from '../lib/backup-envelope';
import {
  EXPORT_REVIEW_DOMAINS,
  EXPORT_REVIEW_FILE_MAX_BYTES,
} from '../lib/export-review-constants';
import {
  parseExportJson,
  type ExportParseResult,
} from '../lib/export-validation';
import { BackupPassphraseDialog } from './backup-passphrase-dialog';

const RESTORE_MESSAGES = {
  not_empty:
    'Restore only works into an empty vault. Your existing records were not changed.',
  locked: 'Unlock your vault, then try again. Nothing was restored.',
  invalid: 'This backup could not be validated. Nothing was restored.',
  failed: 'Restore failed and nothing was changed. Try again later.',
} as const;

interface ExportReviewProps {
  /** Offer to write the reviewed backup into an empty vault. */
  restore?: boolean;
  onRestored?: () => void;
}

export function ExportReview({
  restore = false,
  onRestored,
}: ExportReviewProps) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [reading, setReading] = useState(false);
  const [fileText, setFileText] = useState<string | null>(null);
  const [result, setResult] = useState<ExportParseResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(
    () => () => {
      generation.current++;
    },
    []
  );

  function clearReview() {
    generation.current++;
    setReading(false);
    setFileText(null);
    setResult(null);
    setConfirming(false);
    setRestoring(false);
    setNotice(null);
    if (input.current) {
      input.current.value = '';
      input.current.focus();
    }
  }

  async function readFile(file: File) {
    const current = ++generation.current;
    setResult(null);
    setNotice(null);
    setConfirming(false);
    setFileText(null);
    if (file.size > EXPORT_REVIEW_FILE_MAX_BYTES) {
      setResult({
        ok: false,
        error:
          'This file is larger than the 2 MiB backup limit. Choose a Fynfo backup file.',
      });
      return;
    }
    setReading(true);
    try {
      const bytes = await file.arrayBuffer();
      if (current !== generation.current) return;
      setFileText(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      if (current === generation.current)
        setResult({
          ok: false,
          error: 'The file could not be read. Choose the backup file again.',
        });
    } finally {
      if (current === generation.current) setReading(false);
    }
  }

  async function openFile(passphrase: string) {
    const text = fileText;
    setFileText(null);
    if (text === null) return;
    const current = ++generation.current;
    setReading(true);
    try {
      const opened = await openBackup(text, passphrase);
      if (current !== generation.current) return;
      setResult(parseExportJson(JSON.stringify(opened)));
    } catch (error) {
      if (current === generation.current)
        setResult({
          ok: false,
          error:
            error instanceof BackupError
              ? error.message
              : 'The backup could not be opened. Nothing was changed.',
        });
    } finally {
      if (current === generation.current) setReading(false);
    }
  }

  async function runRestore() {
    if (!result?.ok) return;
    const current = generation.current;
    setRestoring(true);
    setNotice(null);
    try {
      const outcome = await restorePersonalData(result.envelope);
      if (current !== generation.current) return;
      if (outcome.status === 'restored') {
        setResult(null);
        setConfirming(false);
        setNotice(
          outcome.cardMapFailed
            ? 'Backup restored, but the Apple Pay card map could not be restored. Set it up again in expense settings.'
            : 'Backup restored. Your records are back in your vault.'
        );
        onRestored?.();
      } else {
        setConfirming(false);
        setNotice(RESTORE_MESSAGES[outcome.status]);
      }
    } catch {
      if (current === generation.current) {
        setConfirming(false);
        setNotice(RESTORE_MESSAGES.failed);
      }
    } finally {
      if (current === generation.current) setRestoring(false);
    }
  }

  return (
    <section
      aria-labelledby={`${inputId}-heading`}
      className="space-y-3 border-t pt-4"
    >
      <h3 id={`${inputId}-heading`} className="font-medium">
        {restore ? 'Restore from a backup' : 'Review a backup file'}
      </h3>
      <p id={`${inputId}-help`} className="text-muted-foreground text-sm">
        Choose a Fynfo backup file (.fynfo) and enter its passphrase. It is
        opened on this device and summarized first; nothing is uploaded or saved
        until you confirm. Versions 1–7, up to 10,000 rows including nested
        entries, splits and occurrence history.{' '}
        {restore ? 'Restore only works into an empty vault. ' : ''}Household
        data is excluded.
      </p>
      <div className="space-y-2">
        <Label htmlFor={inputId}>Fynfo backup file</Label>
        <Input
          ref={input}
          id={inputId}
          type="file"
          accept=".fynfo,application/octet-stream"
          aria-describedby={`${inputId}-help`}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void readFile(file);
          }}
        />
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="space-y-3"
      >
        {reading && (
          <p className="text-muted-foreground text-sm">
            Reading on this device…
          </p>
        )}
        {result && !result.ok && (
          <p className="text-destructive text-sm">{result.error}</p>
        )}
        {notice && <p className="text-sm">{notice}</p>}
        {result?.ok && (
          <>
            <p className="text-sm">
              Supported format, version {result.summary.version}. No records
              were changed.
            </p>
            <p className="text-muted-foreground text-sm break-words">
              Export timestamp: {result.summary.exportedAt}
            </p>
            {result.summary.warnings.map((warning) => (
              <p key={warning} className="text-sm">
                {warning}
              </p>
            ))}
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
              {EXPORT_REVIEW_DOMAINS.map((domain) => (
                <div key={domain.key} className="contents">
                  <dt>{domain.label}</dt>
                  <dd className="text-right tabular-nums">
                    {result.summary.counts[domain.key] ?? 'Not included'}
                  </dd>
                </div>
              ))}
            </dl>
            {restore && !confirming && (
              <Button type="button" onClick={() => setConfirming(true)}>
                Restore this backup
              </Button>
            )}
            {restore && confirming && (
              <div className="space-y-2">
                <p className="text-sm">
                  This writes every record above into your vault in one step. It
                  is refused if your vault already has records.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    onClick={() => void runRestore()}
                    disabled={restoring}
                  >
                    {restoring ? 'Restoring…' : 'Confirm restore'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirming(false)}
                    disabled={restoring}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      <BackupPassphraseDialog
        mode="open"
        open={fileText !== null}
        onOpenChange={(open) => {
          if (!open) setFileText(null);
        }}
        onConfirm={(passphrase) => void openFile(passphrase)}
      />
      {(reading || result || notice) && (
        <Button type="button" variant="outline" onClick={clearReview}>
          Clear review
        </Button>
      )}
    </section>
  );
}
