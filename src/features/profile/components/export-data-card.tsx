'use client';

import { usePendingCaptureCount } from '@/features/capture-keys';
import { useAmountVisibility } from '@/features/privacy';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { useExportData } from '../hooks/use-export-data';
import { BackupPassphraseDialog } from './backup-passphrase-dialog';
import { ExportReview } from './export-review';

export function ExportDataCard() {
  const { hidden } = useAmountVisibility();
  const { exportData, isExporting } = useExportData();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const { data: pendingTaps = 0 } = usePendingCaptureCount();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Export your data</CardTitle>
        <CardDescription>
          Download your personal records as an encrypted backup file. You choose
          the passphrase; if you lose it, the backup cannot be read and Fynfo
          cannot recover it. Household data is not included.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground text-sm">
          Do not edit records while exporting; changes made mid-export may
          appear inconsistently in the file.
        </p>
        {pendingTaps > 0 && (
          <p role="status" className="text-sm font-medium">
            {pendingTaps === 1
              ? '1 unfiled Apple Pay tap is'
              : `${pendingTaps} unfiled Apple Pay taps are`}{' '}
            not included in a backup. Capture keys are not exported either.
          </p>
        )}
        <Button
          onClick={() => setDialogOpen(true)}
          disabled={hidden || isExporting}
          variant="outline"
        >
          {isExporting ? (
            <Spinner size="sm" className="mr-2" />
          ) : (
            <Download className="mr-2 size-4" />
          )}
          {isExporting ? 'Exporting...' : 'Export my data'}
        </Button>
        <BackupPassphraseDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          onConfirm={(passphrase) => {
            setDialogOpen(false);
            void exportData(passphrase);
          }}
        />
        <details className="text-muted-foreground text-sm">
          <summary className="text-foreground focus-visible:outline-ring cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4">
            What’s included
          </summary>
          <p className="mt-2 leading-relaxed">
            Profile, snapshots, expenses, salary, tax reliefs, trades,
            dividends, planner settings, saved planning scenarios, merchant
            rules. Records are decrypted during your unlocked session, then
            encrypted with your passphrase before the file is created.
          </p>
        </details>
        <details className="text-sm">
          <summary className="focus-visible:outline-ring cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4">
            Restore from a backup
          </summary>
          <div className="mt-4">
            <ExportReview
              restore
              onRestored={() => void queryClient.invalidateQueries()}
            />
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
