'use client';

import { useAmountVisibility } from '@/features/privacy';

import {
  getPlannerSettings,
  getScenarios,
  getSnapshots,
} from '@/features/assets';
import { getDividends, getTrades } from '@/features/equity';
import { getCardMap, getExpenses } from '@/features/expenses';
import { getMerchantRulebook } from '@/features/merchant-rules';
import { getRecurringRulebook } from '@/features/recurring-expenses';
import { getAllTaxReliefs, getSalaryRecords } from '@/features/salary';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getProfile } from '../actions/profile-actions';
import { backupFileName, sealBackup } from '../lib/backup-envelope';
import { buildExportEnvelope } from '../lib/export-data';

function downloadFile(content: string, filename: string): void {
  const a = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([content], { type: 'application/octet-stream' })
  );
  try {
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
  } finally {
    a.remove();
    URL.revokeObjectURL(url);
  }
}

/**
 * Downloads the personal vault as a backup sealed under a user passphrase.
 * The passphrase stays on this device. A failed domain read prevents download;
 * cross-domain reads are not atomic.
 */
export function useExportData() {
  const { canReveal, getHideEpoch } = useAmountVisibility();
  const [isExporting, setIsExporting] = useState(false);
  const mounted = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const exportData = async (passphrase: string) => {
    if (!canReveal()) return;
    if (pending.current) return;
    const exportEpoch = getHideEpoch();
    pending.current = true;
    setIsExporting(true);
    try {
      const [
        profile,
        snapshots,
        expenses,
        salary,
        taxReliefs,
        trades,
        dividends,
        plannerSettings,
        scenarios,
        merchantRulebook,
        recurringRulebook,
        cardMap,
      ] = await Promise.all([
        getProfile(),
        getSnapshots(),
        getExpenses(),
        getSalaryRecords(),
        getAllTaxReliefs(),
        getTrades(),
        getDividends(),
        getPlannerSettings(),
        getScenarios(),
        getMerchantRulebook(),
        getRecurringRulebook(),
        getCardMap(),
      ]);

      if (!mounted.current || !canReveal() || getHideEpoch() !== exportEpoch)
        return;
      const envelope = buildExportEnvelope(
        {
          profile,
          snapshots: snapshots.map(({ id, entries }) => ({ id, entries })),
          expenses,
          salary,
          taxReliefs,
          trades,
          dividends,
          plannerSettings,
          scenarios,
          merchantRules: merchantRulebook?.payload.rules ?? [],
          recurringTemplates: recurringRulebook?.payload.templates ?? [],
          cardMap,
        },
        new Date().toISOString()
      );

      const sealed = await sealBackup(envelope, passphrase);
      if (!mounted.current) return;
      downloadFile(sealed, backupFileName(new Date()));
      toast.success('Data exported');
    } catch {
      if (mounted.current)
        toast.error('Export failed. Make sure your vault is unlocked.');
    } finally {
      pending.current = false;
      if (mounted.current) setIsExporting(false);
    }
  };

  return { exportData, isExporting };
}
