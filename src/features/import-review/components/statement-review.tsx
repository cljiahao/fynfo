'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  EXPENSE_TYPE_LABELS,
  IMPORT_SAVE_LIMIT,
  useDistinctPeople,
  type ExpenseSplitData,
  type ExpenseType,
} from '@/features/expenses';
import {
  applyMerchantSuggestion,
  MerchantRulesDialog,
  restoreMerchantSource,
  useMerchantRulebook,
  type MerchantRule,
  type MerchantSuggestion,
} from '@/features/merchant-rules';
import { AmountsHiddenNotice, useAmountVisibility } from '@/features/privacy';
import { cn } from '@/lib/utils';
import { BookMarked, Check, FileText, Info, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  IMPORT_ABOUT_TEXT,
  IMPORT_REVIEW_COPY,
  IMPORT_STEPS,
  STATEMENT_BANKS,
  STATEMENT_CLASSIFICATIONS,
  STATEMENT_LIMITS,
  STATEMENT_ROWS_PER_PAGE,
} from '../constants';
import { useHeldCard } from '../hooks/use-held-card';
import { useImportReadiness } from '../hooks/use-import-readiness';
import { transferPairHints } from '../lib/import-selection';
import type { LocalStatementPdf } from '../lib/local-pdf';
import {
  buildNeedsItems,
  groupKeyOf,
  itemRowIds,
  type HeldCard,
  type NeedsItem,
  type ReviewLayout,
} from '../lib/review-items';
import { detectStatementBank } from '../lib/statement-bank-detect';
import {
  getStatementReview,
  parseStatementLines,
  statementTotalBlocks,
  UnsupportedStatementError,
  validStatementPeriod,
} from '../lib/statement-parser';
import {
  detectStatementPeriod,
  type DetectedStatementPeriod,
} from '../lib/statement-period';
import type {
  StatementBank,
  StatementBankChoice,
  StatementCandidate,
  StatementLine,
  StatementTotalBlock,
} from '../types';
import { CapturedMatchSummary } from './captured-match-summary';
import { CheckProgress } from './check-progress';
import { ImportActionBar } from './import-action-bar';
import { ImportComplete } from './import-complete';
import { ImportOutcome } from './import-outcome';
import { ImportProgressOverlay } from './import-progress-overlay';
import { MerchantGroupCard } from './merchant-group-card';
import { ReadySection } from './ready-section';
import { RestoreMerchantDialog } from './restore-merchant-dialog';
import { RowPager } from './row-pager';
import { StatementReconciliationNotice } from './statement-reconciliation-notice';
import { StatementRowCard, type ReviewedRow } from './statement-row-card';
import { StatementSourceForm } from './statement-source-form';
import { StatementViewer } from './statement-viewer';
import { UnmatchedCaptures } from './unmatched-captures';

interface ExtractedStatement {
  lines: StatementLine[];
  /** `source` records whether the user typed the dates, so a bank change knows
   * whether it may re-read them. */
  period: { from: string; to: string; source: 'manual' | 'detected' };
  basis: DetectedStatementPeriod['basis'] | null;
}

const NO_PERIOD_MESSAGE =
  'We could not read a clear statement date or period. Enter the dates, then extract again.';

const NO_BANK_MESSAGE =
  'We could not tell which bank this statement is from. Choose the bank above, then extract again.';

function bankLabel(bank: StatementBank) {
  return STATEMENT_BANKS.find((entry) => entry.value === bank)?.label ?? bank;
}

/** The bank whose header reader applies, or undefined when auto-detect cannot
 * name one and only the generic detector can run. */
function periodBank(
  lines: StatementLine[],
  choice: StatementBankChoice
): StatementBank | undefined {
  if (choice !== 'auto') return choice;
  const detection = detectStatementBank(lines);
  return detection.status === 'match' ? detection.bank : undefined;
}

function ambiguousMessage(banks: StatementBank[]) {
  const labels = banks.map(bankLabel);
  const named =
    labels.length > 1
      ? `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`
      : (labels[0] ?? '');
  return `This statement looks like ${named}. Choose the bank above, then extract again.`;
}

type RowFilter =
  | 'needs-you'
  | 'expenses'
  | 'expenses-refunds'
  | 'refunds'
  | 'transfers'
  | 'all'
  | 'duplicates';

function StatementReviewBody({
  onGuardChange,
}: {
  onGuardChange: (guard: (() => boolean) | null) => void;
}) {
  const { hidden, mask, canReveal, getHideEpoch } = useAmountVisibility();
  const id = useId();
  const session = useRef<LocalStatementPdf | null>(null);
  const extracted = useRef<ExtractedStatement | null>(null);
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const list = useRef<HTMLElement>(null);
  const focusTarget = useRef<
    { rowId: string; decision: boolean } | { ids: string[] } | null
  >(null);
  const [pdf, setPdf] = useState<LocalStatementPdf | null>(null);
  const [bankChoice, setBankChoice] = useState<StatementBankChoice>('auto');
  const [resolvedBank, setResolvedBank] = useState<StatementBank | null>(null);
  const [bankDetected, setBankDetected] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [manualPeriod, setManualPeriod] = useState(false);
  const [detectedBasis, setDetectedBasis] = useState<
    DetectedStatementPeriod['basis'] | null
  >(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<{
    page: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<StatementCandidate[]>([]);
  const [totalBlocks, setTotalBlocks] = useState<StatementTotalBlock[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [view, setView] = useState<'statement' | 'extracted'>('extracted');
  const [selected, setSelected] = useState('');
  const [rowPage, setRowPage] = useState(0);
  const [filter, setFilter] = useState<RowFilter>('needs-you');
  const [readyOpen, setReadyOpen] = useState(false);
  const [readyPage, setReadyPage] = useState(0);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const [removedReady, setRemovedReady] = useState<ReadonlySet<string>>(
    new Set()
  );
  /** A group choice to announce, with the counts it was announced beside. */
  const [decision, setDecision] = useState<{
    text: string;
    counts: string | null;
  } | null>(null);
  const [blockedFocus, setBlockedFocus] = useState<{ rowId: string } | null>(
    null
  );
  const card = useHeldCard();
  const [rulesOpen, setRulesOpen] = useState(false);
  const [restoreId, setRestoreId] = useState<string | null>(null);
  const restoreOrigin = useRef<HTMLElement | null>(null);
  const ruleOrigin = useRef<HTMLElement | null>(null);
  const ruleButton = useRef<HTMLButtonElement | null>(null);
  const merchant = useMerchantRulebook();
  const { data: people } = useDistinctPeople();
  const [ruleDraft, setRuleDraft] = useState<MerchantRule | null>(null);
  // Rows stay empty until a bank resolves, so the fallback is never saved.
  const bank = resolvedBank ?? 'uob';
  const save = useImportReadiness({
    rows,
    setRows,
    bank,
    period: { from, to },
    totalBlocks,
    rulebook: merchant,
  });

  const [jumpedFor, setJumpedFor] = useState(save.blockedRowIds);

  function resetList() {
    setFilter('needs-you');
    setRowPage(0);
    setReadyPage(0);
    setReadyOpen(false);
    setOpenGroups(new Set());
    setRemovedReady(new Set());
    setDecision(null);
    setBlockedFocus(null);
    card.release();
  }

  function allowDiscard() {
    if (!save.allowDiscard()) return false;
    return (
      !['saving', 'unconfirmed'].includes(merchant.stage) ||
      window.confirm(
        'Close the import? A merchant rule save is still unconfirmed and may still complete.'
      )
    );
  }
  useEffect(() => {
    onGuardChange(allowDiscard);
    return () => onGuardChange(null);
  });

  useEffect(
    () => () => {
      generation.current++;
      controller.current?.abort();
      session.current?.destroy();
      extracted.current = null;
    },
    []
  );

  useEffect(
    function cancelHiddenExtraction() {
      if (!hidden) return;
      generation.current++;
      if (busy) {
        controller.current?.abort();
        session.current?.destroy();
        session.current = null;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- audit 152 §Phase 3 lint suppressions: intentional sync with the privacy or rulebook signal
        setBusy(false);
      }
    },
    [hidden, busy]
  );

  useEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    if ('ids' in target) {
      // First id that is actually rendered wins; later ids are fallbacks.
      for (const targetId of target.ids) {
        const element = document.getElementById(targetId);
        if (element) {
          element.focus();
          return;
        }
      }
      return;
    }
    const card = document.getElementById(`${id}-${target.rowId}-card`);
    const decision = target.decision
      ? document
          .getElementById(`${id}-${target.rowId}-resolution`)
          ?.querySelector('button')
      : null;
    card?.scrollIntoView?.({ block: 'center' });
    (decision ?? card)?.focus();
  });

  useEffect(() => {
    if (!blockedFocus) return;
    const target = document.getElementById(`${id}-${blockedFocus.rowId}-card`);
    target?.scrollIntoView?.({ block: 'center' });
    target?.focus();
  }, [blockedFocus, id]);

  function reset() {
    if (!allowDiscard()) return false;
    setRuleDraft(null);
    setRulesOpen(false);
    setRestoreId(null);
    resetList();
    save.reset();
    generation.current++;
    controller.current?.abort();
    session.current?.destroy();
    session.current = null;
    extracted.current = null;
    setPdf(null);
    setBusy(false);
    setOcrProgress(null);
    setResolvedBank(null);
    setBankDetected(false);
    setRows([]);
    setTotalBlocks([]);
    setError('');
    setDetectedBasis(null);
    setPageCount(0);
    setSelected('');
    setRowPage(0);
    return true;
  }

  function presentStatement(
    stored: ExtractedStatement,
    choice: StatementBankChoice
  ) {
    let bank: StatementBank;
    let detectedBank = false;
    if (choice === 'auto') {
      const detection = detectStatementBank(stored.lines);
      if (detection.status !== 'match') {
        setResolvedBank(null);
        setBankDetected(false);
        setRows([]);
        setTotalBlocks([]);
        setSelected('');
        setError(
          detection.status === 'none'
            ? NO_BANK_MESSAGE
            : ambiguousMessage(detection.banks)
        );
        return;
      }
      bank = detection.bank;
      detectedBank = true;
    } else {
      bank = choice;
    }
    let candidates: StatementCandidate[];
    let blocks: StatementTotalBlock[];
    try {
      candidates = parseStatementLines(stored.lines, bank, {
        from: stored.period.from,
        to: stored.period.to,
      });
      blocks = statementTotalBlocks(stored.lines, bank);
    } catch (parseError) {
      // Lines and PDF are kept so another bank can be tried without re-reading.
      setResolvedBank(null);
      setBankDetected(false);
      setRows([]);
      setTotalBlocks([]);
      setSelected('');
      setError(
        parseError instanceof UnsupportedStatementError
          ? parseError.message
          : 'The selected bank could not be identified in this PDF. Choose a different bank or use Auto-detect.'
      );
      return;
    }
    setError('');
    setResolvedBank(bank);
    setBankDetected(detectedBank);
    setRows(candidates);
    setTotalBlocks(blocks);
    setSelected(candidates[0]?.id ?? '');
    setPage(candidates[0]?.source[0].page ?? 1);
    setView('extracted');
  }

  function reparse(choice: StatementBankChoice) {
    const stored = extracted.current;
    if (!stored || !allowDiscard()) return;
    setRuleDraft(null);
    setRulesOpen(false);
    setRestoreId(null);
    resetList();
    save.reset();
    setRowPage(0);
    setBankChoice(choice);
    if (stored.period.source === 'detected') {
      const detected = detectStatementPeriod(
        stored.lines,
        periodBank(stored.lines, choice)
      );
      if (!detected) {
        // The old period was read for another bank's header, so rows are
        // cleared; lines and PDF stay so the user can retry or type dates.
        setResolvedBank(null);
        setBankDetected(false);
        setRows([]);
        setTotalBlocks([]);
        setSelected('');
        setDetectedBasis(null);
        setManualPeriod(true);
        setFrom('');
        setTo('');
        // stored.period stays 'detected' on purpose: the next bank choice
        // re-detects and overwrites it, and typing dates goes through reset(),
        // which discards the stored statement, so the stale dates are never shown.
        setError(NO_PERIOD_MESSAGE);
        return;
      }
      stored.period = { ...detected.period, source: 'detected' };
      stored.basis = detected.basis;
      setManualPeriod(false);
      setFrom(detected.period.from);
      setTo(detected.period.to);
      setDetectedBasis(detected.basis);
    }
    presentStatement(stored, choice);
  }

  async function extract() {
    if (!canReveal()) return;
    const hideEpoch = getHideEpoch();
    if (!reset()) return;
    if (
      !file ||
      file.size > STATEMENT_LIMITS.bytes ||
      (manualPeriod && !validStatementPeriod({ from, to }))
    ) {
      setError(
        'Choose a PDF up to 10 MiB. If entering dates manually, use a valid range of at most 400 days.'
      );
      return;
    }
    const current = generation.current;
    const cancellation = new AbortController();
    controller.current = cancellation;
    setBusy(true);
    let opened: LocalStatementPdf | undefined;
    function isCurrentExtraction() {
      return (
        current === generation.current &&
        canReveal() &&
        getHideEpoch() === hideEpoch
      );
    }
    function discardOpenedPdf() {
      opened?.destroy();
      if (session.current === opened) session.current = null;
    }
    try {
      const bytes = await file.arrayBuffer();
      if (!isCurrentExtraction()) {
        discardOpenedPdf();
        return;
      }
      const { openLocalStatementPdf } = await import('../lib/local-pdf');
      if (!isCurrentExtraction()) return;
      opened = await openLocalStatementPdf(bytes, cancellation.signal);
      if (!isCurrentExtraction()) {
        discardOpenedPdf();
        return;
      }
      session.current = opened;
      const lines = await opened.extract({
        onProgress(page, total) {
          if (isCurrentExtraction()) setOcrProgress({ page, total });
        },
      });
      if (!isCurrentExtraction()) {
        discardOpenedPdf();
        return;
      }
      const detected = manualPeriod
        ? null
        : detectStatementPeriod(lines, periodBank(lines, bankChoice));
      const period = manualPeriod ? { from, to } : detected?.period;
      if (!period) {
        discardOpenedPdf();
        setManualPeriod(true);
        setFrom('');
        setTo('');
        setError(NO_PERIOD_MESSAGE);
        return;
      }
      const stored: ExtractedStatement = {
        lines,
        period: { ...period, source: manualPeriod ? 'manual' : 'detected' },
        basis: detected?.basis ?? null,
      };
      extracted.current = stored;
      setFrom(period.from);
      setTo(period.to);
      setDetectedBasis(stored.basis);
      setPageCount(opened.pageCount);
      setPdf(opened);
      presentStatement(stored, bankChoice);
    } catch {
      discardOpenedPdf();
      if (isCurrentExtraction()) {
        session.current = null;
        extracted.current = null;
        setPdf(null);
        setError(
          'This PDF or layout could not be extracted. Check the bank and period. Use an unprotected PDF; unsupported layouts need manual entry.'
        );
      }
    } finally {
      if (current === generation.current) {
        setBusy(false);
        setOcrProgress(null);
      }
    }
  }

  function edit(
    rowId: string,
    field: 'date' | 'description' | 'note' | 'amount' | 'category',
    value: string
  ) {
    if (!canReveal() || save.locked(rowId) || save.busy) return;
    setRows((current) =>
      current.map((row) =>
        row.id === rowId
          ? {
              ...row,
              [field]: value,
              manualMerchant: {
                description:
                  row.manualMerchant.description || field === 'description',
                category: row.manualMerchant.category || field === 'category',
              },
            }
          : row
      )
    );
  }
  function split(rowId: string, splits: ExpenseSplitData[]) {
    if (!canReveal() || save.locked(rowId) || save.busy) return;
    setRows((current) =>
      current.map((row) => (row.id === rowId ? { ...row, splits } : row))
    );
  }
  function applySuggestion(
    rowId: string,
    suggestion: MerchantSuggestion,
    replace: { description: boolean; category: boolean }
  ) {
    if (!canReveal() || save.locked(rowId) || save.busy) return;
    setRows((current) =>
      current.map((row) => {
        if (row.id !== rowId) return row;
        const next = applyMerchantSuggestion(
          {
            description: row.description,
            category: row.category as ExpenseType,
            manual: row.manualMerchant,
          },
          suggestion,
          replace
        );
        return {
          ...row,
          description: next.description,
          category: next.category,
          manualMerchant: {
            description:
              next.manual.description || suggestion.displayName !== null,
            category: next.manual.category || suggestion.category !== null,
          },
        };
      })
    );
  }
  function restoreMerchant(rowId: string) {
    if (!canReveal() || save.locked(rowId) || save.busy) return;
    setRows((current) =>
      current.map((row) => {
        if (row.id !== rowId) return row;
        const next = restoreMerchantSource(
          {
            description: row.description,
            category: row.category as ExpenseType,
            manual: row.manualMerchant,
          },
          { description: row.originalDescription, category: 'other' },
          { description: true, category: true }
        );
        return {
          ...row,
          description: next.description,
          category: next.category,
          manualMerchant: next.manual,
        };
      })
    );
  }
  function classify(rowId: string, value: string) {
    if (!canReveal() || save.locked(rowId) || save.busy) return;
    const classification = STATEMENT_CLASSIFICATIONS.find(
      (entry) => entry.value === value
    )?.value;
    if (!classification) return;
    setRows((current) =>
      current.map((row) =>
        row.id === rowId && !row.isSummary ? { ...row, classification } : row
      )
    );
  }
  function changeBank(next: StatementBankChoice) {
    if (!canReveal()) return;
    if (extracted.current) {
      reparse(next);
      return;
    }
    if (!reset()) return;
    setBankChoice(next);
  }
  function changeFile(next: File | null) {
    if (!reset()) return;
    if (!manualPeriod) {
      setFrom('');
      setTo('');
    }
    setFile(next);
  }
  function changePeriod(edge: 'from' | 'to', value: string) {
    if (!reset()) return;
    setManualPeriod(true);
    if (edge === 'from') setFrom(value);
    else setTo(value);
  }
  function usePdfDates() {
    if (!reset()) return;
    setManualPeriod(false);
    setFrom('');
    setTo('');
  }
  function clearReview() {
    if (!reset()) return;
    setFile(null);
  }
  function focusRow(row: StatementCandidate) {
    setSelected(row.id);
    setPage(row.source[0].page);
  }
  function compareSource(row: StatementCandidate) {
    focusRow(row);
    setView('statement');
  }
  function requestRestore(rowId: string) {
    restoreOrigin.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setRestoreId(rowId);
  }
  function createRule(row: StatementCandidate, origin: HTMLElement) {
    ruleOrigin.current = origin;
    setRulesOpen(true);
    setRuleDraft({
      id: crypto.randomUUID(),
      label: row.description,
      enabled: true,
      matchMode: 'name_start',
      matchTexts: [row.originalDescription],
      bank,
      displayName: row.description || null,
      category: row.category as ExpenseType,
    });
  }
  const reviewedRows = rows.map((row) => ({
    ...row,
    review: getStatementReview(row, { from, to }),
  }));
  const rowNumbers = new Map(rows.map((row, index) => [row.id, index + 1]));
  const pairHints = transferPairHints(rows);
  function describeRow(rowId: string) {
    const row = rows.find((entry) => entry.id === rowId);
    return {
      number: rowNumbers.get(rowId) ?? 0,
      page: row?.source[0].page ?? 0,
      line: row?.source[0].line ?? 0,
      date: row?.date ?? '',
      description: row?.description ?? '',
      amount: row?.amount ?? '',
    };
  }
  function rowsFor(view: RowFilter) {
    const visible = reviewedRows.filter((row) => {
      if (view === 'all') return true;
      if (save.isRemoved(row.id)) return false;
      if (view === 'duplicates') return save.matchFor(row.id) !== null;
      // Auto-skipped rows live in the collapsed summary above the list.
      if (save.isAutoMatched(row.id)) return false;
      if (row.isSummary) return false;
      if (view === 'refunds') return row.classification === 'refund';
      if (view === 'transfers')
        return (
          row.classification === 'transfer' ||
          row.classification === 'card_repayment'
        );
      if (view === 'expenses-refunds' && row.classification === 'refund')
        return true;
      return (
        row.classification === 'expense' || row.classification === 'unknown'
      );
    });
    // Rows that need a look come first; the sort is stable so statement order
    // holds within each group.
    if (view === 'all') return visible;
    const first = visible.filter(
      (row) => save.matchFor(row.id)?.kind === 'saved'
    );
    return [...first, ...visible.filter((row) => !first.includes(row))];
  }
  const mismatch = save.totalCheck.status === 'mismatch';
  const checkRunning = save.checkState === 'running';
  // Without a row that can be checked, no check ever starts.
  const awaitsCheck =
    save.checkState === 'idle' &&
    rows.some(
      (row) =>
        !save.isRemoved(row.id) && !save.locked(row.id) && save.inputFor(row)
    );
  const computedLayout: ReviewLayout =
    hidden || mismatch || save.checkState === 'failed'
      ? 'flat'
      : save.checkState === 'done'
        ? 'grouped'
        : checkRunning || awaitsCheck
          ? 'pending'
          : 'flat';
  const checking = checkRunning || computedLayout === 'pending';
  const held = hidden ? [] : card.held;
  const layout = held[0]?.layout ?? computedLayout;
  // Once every duplicate is skipped the duplicates view is empty; fall back.
  const chosenFilter: RowFilter =
    filter === 'duplicates' && save.duplicateCount === 0 ? 'needs-you' : filter;
  const activeFilter: RowFilter =
    chosenFilter === 'needs-you' && layout === 'flat'
      ? 'expenses'
      : chosenFilter;
  const byException = activeFilter === 'needs-you';
  const grouped = byException && layout === 'grouped';

  const removedStubs = new Set(
    rows
      .filter((row) => save.isRemoved(row.id) && !removedReady.has(row.id))
      .map((row) => row.id)
  );
  const needsItems = buildNeedsItems(rows, save.needsYou, held, removedStubs);
  const needsCount = needsItems.reduce(
    (sum, item) =>
      item.kind === 'row' && !item.readiness
        ? sum
        : sum + itemRowIds(item).length,
    0
  );
  const readyIds = new Set(save.readyRows.map((row) => row.id));
  const readyList = reviewedRows.filter((row) => {
    if (save.isRemoved(row.id)) return removedReady.has(row.id);
    const kept = held.find((entry) => entry.rowId === row.id);
    if (kept && kept.section !== 'flat') return kept.section === 'ready';
    return readyIds.has(row.id);
  });
  const readyLive = readyList.filter((row) => !save.isRemoved(row.id));
  const readyTicked = readyLive.filter((row) =>
    save.selection.includes(row.id)
  );
  const readyCents = readyTicked.reduce(
    (sum, row) => sum + (save.inputFor(row)?.cents ?? 0),
    0
  );
  const countSummary = IMPORT_REVIEW_COPY.counts(
    needsCount,
    readyTicked.length
  );
  // Said with the first counts it produced, and dropped when they change.
  if (byException && layout === 'grouped' && decision) {
    if (decision.counts === null)
      setDecision({ ...decision, counts: countSummary });
    else if (decision.counts !== countSummary) setDecision(null);
  }
  const notImported =
    save.checkState === 'done' && !mismatch
      ? save.needsYou.filter(({ row }) => !save.selection.includes(row.id))
          .length
      : 0;

  const filteredRows = byException ? [] : rowsFor(activeFilter);
  const listLength = byException ? needsItems.length : filteredRows.length;
  const lastRowPage = Math.max(
    0,
    Math.ceil(listLength / STATEMENT_ROWS_PER_PAGE) - 1
  );
  const currentRowPage = Math.min(rowPage, lastRowPage);
  const pageStart = currentRowPage * STATEMENT_ROWS_PER_PAGE;
  const pageEnd = pageStart + STATEMENT_ROWS_PER_PAGE;
  const visibleRows = filteredRows.slice(pageStart, pageEnd);
  const visibleItems = needsItems.slice(pageStart, pageEnd);
  const lastReadyPage = Math.max(
    0,
    Math.ceil(readyList.length / STATEMENT_ROWS_PER_PAGE) - 1
  );
  const currentReadyPage = Math.min(readyPage, lastReadyPage);
  const readyStart = currentReadyPage * STATEMENT_ROWS_PER_PAGE;
  const visibleReady = readyList.slice(
    readyStart,
    readyStart + STATEMENT_ROWS_PER_PAGE
  );
  const rowById = new Map(reviewedRows.map((row) => [row.id, row]));
  const groupKey = (item: NeedsItem) =>
    item.kind === 'group' ? item.group.key : '';
  /** Line cards on screen, in order, for moving focus off a removed one. */
  const renderedRows = (
    grouped
      ? [
          ...visibleItems.flatMap((item) =>
            item.kind === 'row' || openGroups.has(item.group.key)
              ? itemRowIds(item)
              : []
          ),
          ...(readyOpen ? visibleReady.map((row) => row.id) : []),
        ]
      : visibleRows.map((row) => row.id)
  ).flatMap((rowId) => rowById.get(rowId) ?? []);

  const reconciliation = save.totalCheck;
  const selectAllBlocked =
    reconciliation.scanned && reconciliation.status === 'mismatch';
  const eligibleRows = (byException ? readyLive : filteredRows).filter(
    (row) =>
      !save.needsConfirmation(row) &&
      !save.isRemoved(row.id) &&
      !save.locked(row.id) &&
      save.resolutionFor(row.id) !== 'skip' &&
      save.inputFor(row)
  );
  const remaining = rows.filter(
    (row) =>
      !save.isRemoved(row.id) &&
      !save.locked(row.id) &&
      save.resolutionFor(row.id) !== 'skip' &&
      save.inputFor(row)
  ).length;
  const restoreRow = rows.find((row) => row.id === restoreId);
  const chosen = rows.find((row) => row.id === selected);

  /** Brings a line on screen, wherever the current layout keeps it. */
  function reveal(rowId: string, preferred: RowFilter) {
    const row = rows.find((entry) => entry.id === rowId);
    if (!row) return false;
    setView('extracted');
    focusRow(row);
    if (preferred === 'needs-you' && layout === 'grouped') {
      const index = needsItems.findIndex((item) =>
        itemRowIds(item).includes(rowId)
      );
      if (index >= 0) {
        const key = groupKey(needsItems[index]);
        if (key) setOpenGroups((current) => new Set(current).add(key));
        setFilter('needs-you');
        setRowPage(Math.floor(index / STATEMENT_ROWS_PER_PAGE));
        return true;
      }
      const readyIndex = readyList.findIndex((entry) => entry.id === rowId);
      if (readyIndex >= 0) {
        setFilter('needs-you');
        setReadyOpen(true);
        setReadyPage(Math.floor(readyIndex / STATEMENT_ROWS_PER_PAGE));
        return true;
      }
    }
    const nextFilter =
      preferred !== 'needs-you' &&
      rowsFor(preferred).some((entry) => entry.id === rowId)
        ? preferred
        : rowsFor('expenses').some((entry) => entry.id === rowId) &&
            layout === 'flat'
          ? 'expenses'
          : 'all';
    const index = rowsFor(nextFilter).findIndex((entry) => entry.id === rowId);
    setFilter(nextFilter);
    setRowPage(Math.floor(index / STATEMENT_ROWS_PER_PAGE));
    return true;
  }
  function goToRow(rowId: string, decision: boolean, preferred: RowFilter) {
    if (reveal(rowId, preferred)) focusTarget.current = { rowId, decision };
  }
  // Save stopped on a line, so it is shown before he presses Save again.
  if (jumpedFor !== save.blockedRowIds) {
    setJumpedFor(save.blockedRowIds);
    const [first] = save.blockedRowIds;
    if (first && reveal(first, activeFilter)) setBlockedFocus({ rowId: first });
  }

  function removeRow(row: ReviewedRow, hadFocus: boolean) {
    const index = renderedRows.findIndex((entry) => entry.id === row.id);
    const canRemove = (entry: ReviewedRow) =>
      entry.id !== row.id &&
      !save.isRemoved(entry.id) &&
      !save.locked(entry.id);
    const neighbour =
      renderedRows.slice(index + 1).find(canRemove) ??
      renderedRows.slice(0, Math.max(index, 0)).reverse().find(canRemove);
    const fromReady = grouped && readyList.some((entry) => entry.id === row.id);
    if (!save.remove(row)) return;
    card.release();
    setRemovedReady((current) => {
      const next = new Set(current);
      if (fromReady) next.add(row.id);
      else next.delete(row.id);
      return next;
    });
    if (!hadFocus) return;
    // Fallbacks cover state that changes between the click and the render.
    focusTarget.current = {
      ids: [
        ...(neighbour ? [`${id}-${neighbour.id}-remove`] : []),
        `${id}-${row.id}-restore`,
        `${id}-${row.id}-card`,
        `${id}-list`,
      ],
    };
  }
  const groupControl = (item: NeedsItem) =>
    item.kind === 'group'
      ? `${id}-group-${item.group.rowIds[0]}-category`
      : `${id}-${item.rowId}-card`;
  function decide(item: NeedsItem, category: ExpenseType) {
    if (item.kind !== 'group' || !canReveal() || save.busy) return;
    const index = needsItems.indexOf(item);
    const neighbours = [needsItems[index + 1], needsItems[index - 1]].filter(
      (entry): entry is NeedsItem => !!entry
    );
    card.release();
    save.decideGroup(item.group.rowIds, category);
    setDecision({
      text: IMPORT_REVIEW_COPY.groupDecided(
        EXPENSE_TYPE_LABELS[category],
        item.group.count
      ),
      counts: null,
    });
    focusTarget.current = {
      ids: [...neighbours.map(groupControl), `${id}-ready`, `${id}-list`],
    };
  }
  function toggleGroup(key: string) {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  function changeRowPage(next: number) {
    if (!canReveal()) return;
    setRowPage(next);
    if (list.current) list.current.scrollTop = 0;
    const start = next * STATEMENT_ROWS_PER_PAGE;
    if (byException) {
      const first = needsItems[start];
      if (first) focusTarget.current = { ids: [groupControl(first)] };
      return;
    }
    const first = filteredRows[start];
    if (first) focusTarget.current = { rowId: first.id, decision: false };
  }
  function changeReadyPage(next: number) {
    if (!canReveal()) return;
    setReadyPage(next);
    const first = readyList[next * STATEMENT_ROWS_PER_PAGE];
    if (first) focusTarget.current = { rowId: first.id, decision: false };
  }
  function backToOpenLines() {
    save.dismissComplete();
    setFilter('needs-you');
    setRowPage(0);
  }
  function importAnother() {
    if (!reset()) return;
    setFile(null);
  }

  function renderCard(
    row: ReviewedRow,
    section: HeldCard['section'],
    readiness: HeldCard['readiness'] = null
  ) {
    return (
      <div
        key={row.id}
        onFocus={() =>
          card.hold({
            rowId: row.id,
            layout,
            section,
            readiness,
            groupKey: groupKeyOf(row, readiness),
          })
        }
        onBlur={card.releaseSoon}
      >
        <StatementRowCard
          row={row}
          number={rowNumbers.get(row.id) ?? 0}
          pairNumber={rowNumbers.get(pairHints.get(row.id) ?? '')}
          isSelected={selected === row.id}
          controlId={id}
          bank={bank}
          hasRuleDraft={!!ruleDraft}
          // A parser issue is already written on the card.
          reason={
            readiness && readiness.reason !== 'invalid'
              ? readiness.message
              : undefined
          }
          save={save}
          merchant={merchant}
          onFocus={focusRow}
          onCompare={compareSource}
          onRestore={requestRestore}
          onRemove={removeRow}
          onCreateRule={createRule}
          onEdit={edit}
          onClassify={classify}
          onSplit={split}
          peopleSuggestions={people ?? []}
          onApplySuggestion={applySuggestion}
          describeRow={describeRow}
          onJumpToRow={(rowId) => goToRow(rowId, false, activeFilter)}
        />
      </div>
    );
  }

  const step = save.complete
    ? 'done'
    : rows.length === 0
      ? 'choose'
      : save.activity === 'save' || Object.keys(save.attempts).length
        ? 'save'
        : 'review';
  const stepIndex = IMPORT_STEPS.findIndex((entry) => entry.value === step);
  const liveReviewedRows = reviewedRows.filter(
    (row) => !save.isRemoved(row.id)
  );
  const counts = (status: string) =>
    mask(liveReviewedRows.filter((row) => row.review.status === status).length);
  // Removed stubs stay visible in the "all" view but are not rows to review.
  const liveFilteredCount = filteredRows.filter(
    (row) => !save.isRemoved(row.id)
  ).length;
  const liveBeforePage = filteredRows
    .slice(0, pageStart)
    .filter((row) => !save.isRemoved(row.id)).length;
  const livePageCount = visibleRows.filter(
    (row) => !save.isRemoved(row.id)
  ).length;
  // The automatic check reports inside the list; saving, and the recheck it
  // starts, cover the dialog.
  const covered = save.busy && !checkRunning;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div inert={covered} className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex shrink-0 items-start justify-between gap-3">
          <DialogHeader className="min-w-0 gap-1">
            <DialogTitle>Review a bank statement</DialogTitle>
            <DialogDescription className="sr-only sm:not-sr-only">
              Your PDF stays on this device.
            </DialogDescription>
            <ol
              aria-label="Import steps"
              className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs"
            >
              {IMPORT_STEPS.map((entry, index) => (
                <li
                  key={entry.value}
                  aria-current={index === stepIndex ? 'step' : undefined}
                  className={cn(
                    'flex items-center gap-1.5',
                    index === stepIndex
                      ? 'text-foreground font-semibold'
                      : 'text-muted-foreground'
                  )}
                >
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full border tabular-nums',
                      index < stepIndex &&
                        'border-brand bg-brand text-brand-foreground',
                      index === stepIndex && 'border-brand text-brand'
                    )}
                  >
                    {index < stepIndex ? (
                      <Check className="size-3" aria-hidden="true" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span
                    className={
                      index === stepIndex ? undefined : 'sr-only sm:not-sr-only'
                    }
                  >
                    {entry.label}
                  </span>
                  {index < IMPORT_STEPS.length - 1 && (
                    <span aria-hidden="true" className="text-muted-foreground">
                      ›
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </DialogHeader>
          <div className="flex shrink-0 items-center gap-1">
            {rows.length > 0 && !save.complete && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Change statement"
                  disabled={hidden || save.busy}
                  onClick={() => canReveal() && reset()}
                >
                  <FileText />
                  <span className="hidden sm:inline">Change statement</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Merchant rules"
                  disabled={hidden || save.busy}
                  ref={ruleButton}
                  onClick={(event) => {
                    if (!canReveal()) return;
                    ruleOrigin.current = event.currentTarget;
                    setRulesOpen(true);
                  }}
                >
                  <BookMarked />
                  <span className="hidden sm:inline">Merchant rules</span>
                </Button>
              </>
            )}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="About statement import"
                >
                  <Info />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="text-sm">
                {IMPORT_ABOUT_TEXT}
              </PopoverContent>
            </Popover>
            <DialogClose asChild>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Close"
                disabled={save.busy}
              >
                <X />
              </Button>
            </DialogClose>
          </div>
        </div>
        <AmountsHiddenNotice />
        {(error || busy) && (
          <div role="status" aria-live="polite" className="shrink-0">
            {error && <p className="text-destructive text-sm">{error}</p>}
            {busy && (
              <p className="text-muted-foreground text-sm">
                {ocrProgress
                  ? `Reading page ${ocrProgress.page} of ${ocrProgress.total} locally. `
                  : 'Reading locally. '}
                You can clear this review to cancel.
              </p>
            )}
          </div>
        )}
        {rows.length === 0 ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <StatementSourceForm
              controlId={id}
              bank={bankChoice}
              from={from}
              to={to}
              manualPeriod={manualPeriod}
              detectedBasis={detectedBasis}
              busy={busy}
              fileName={file?.name ?? null}
              onBankChange={changeBank}
              onFileChange={changeFile}
              onPeriodChange={changePeriod}
              onUsePdfDates={usePdfDates}
              onClear={clearReview}
              onExtract={() => void extract()}
            />
          </div>
        ) : save.complete ? (
          <ImportComplete
            save={save}
            bank={bank}
            period={{ from, to }}
            remaining={remaining}
            notImported={notImported}
            onBack={backToOpenLines}
            onAnother={importAnother}
          />
        ) : (
          <>
            <p className="sr-only" role="status" aria-live="polite">
              {mask(liveReviewedRows.length)} source rows: {counts('candidate')}{' '}
              expense suggestions, {counts('unresolved')} unresolved,{' '}
              {counts('excluded')} excluded
              {save.removedCount > 0 && `, ${mask(save.removedCount)} removed`}.
            </p>
            <div className="flex shrink-0 gap-2 lg:hidden">
              <Button
                type="button"
                size="sm"
                variant={view === 'statement' ? 'default' : 'outline'}
                aria-pressed={view === 'statement'}
                disabled={hidden}
                onClick={() => canReveal() && setView('statement')}
              >
                Statement
              </Button>
              <Button
                type="button"
                size="sm"
                variant={view === 'extracted' ? 'default' : 'outline'}
                aria-pressed={view === 'extracted'}
                disabled={hidden}
                onClick={() => canReveal() && setView('extracted')}
              >
                Extracted
              </Button>
            </div>
            {resolvedBank && (
              <div className="flex shrink-0 items-center gap-2 text-sm">
                <p className="text-muted-foreground">
                  {bankDetected ? 'Detected' : 'Chosen'}:{' '}
                  {bankLabel(resolvedBank)}
                </p>
                <label className="sr-only" htmlFor={`${id}-review-bank`}>
                  Change statement bank
                </label>
                <Select
                  disabled={hidden || save.busy}
                  value={bankChoice}
                  onValueChange={(value) => {
                    if (!canReveal()) return;
                    changeBank(
                      STATEMENT_BANKS.find((entry) => entry.value === value)
                        ?.value ?? 'auto'
                    );
                  }}
                >
                  <SelectTrigger id={`${id}-review-bank`} size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto-detect</SelectItem>
                    {STATEMENT_BANKS.map((entry) => (
                      <SelectItem key={entry.value} value={entry.value}>
                        {entry.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid min-h-0 flex-1 gap-4 overflow-hidden lg:grid-cols-2">
              <section
                aria-label="Original statement"
                className={`${view === 'statement' ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-col gap-2 lg:flex`}
              >
                <StatementViewer
                  pdf={pdf}
                  page={page}
                  pageCount={pageCount}
                  visible={view === 'statement'}
                  chosen={chosen}
                  onPageChange={setPage}
                  onError={setError}
                />
              </section>
              <section
                ref={list}
                id={`${id}-list`}
                tabIndex={-1}
                aria-label="Extracted transaction drafts"
                className={`${view === 'extracted' ? 'flex' : 'hidden'} relative min-h-0 min-w-0 flex-col overflow-y-auto overscroll-contain outline-none lg:flex`}
              >
                <div className="bg-background sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b pb-2">
                  <label className="sr-only" htmlFor={`${id}-filter`}>
                    Show transactions
                  </label>
                  <Select
                    value={activeFilter}
                    disabled={hidden || save.busy}
                    onValueChange={(value) => {
                      if (!canReveal()) return;
                      setFilter(value as RowFilter);
                      setRowPage(0);
                    }}
                  >
                    <SelectTrigger id={`${id}-filter`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {layout !== 'flat' && (
                        <SelectItem value="needs-you">
                          {IMPORT_REVIEW_COPY.needsYou}
                          {layout === 'grouped' && ` (${needsCount})`}
                        </SelectItem>
                      )}
                      <SelectItem value="expenses">
                        Expenses to review
                      </SelectItem>
                      <SelectItem value="expenses-refunds">
                        Expenses and refunds
                      </SelectItem>
                      <SelectItem value="refunds">Refunds</SelectItem>
                      <SelectItem value="transfers">
                        Transfers and repayments
                      </SelectItem>
                      <SelectItem value="all">All statement rows</SelectItem>
                      {save.duplicateCount > 0 && (
                        <SelectItem value="duplicates">
                          Possible duplicates ({save.duplicateCount})
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  {!byException && (
                    <span className="text-muted-foreground text-sm tabular-nums">
                      {liveFilteredCount} row
                      {liveFilteredCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                {checking && (
                  <CheckProgress
                    onCancel={
                      save.activity === 'check' ? save.cancelCheck : undefined
                    }
                  />
                )}
                {!hidden && save.checkState === 'failed' && (
                  <p className="text-warning-strong px-3 py-2 text-sm">
                    {IMPORT_REVIEW_COPY.checkFailed}
                  </p>
                )}
                <p className="sr-only" role="status" aria-live="polite">
                  {grouped && `${decision?.text ?? ''} ${countSummary}`}
                </p>
                <CapturedMatchSummary save={save} />
                {save.selection.length === 0 && save.autoMatched.length > 0 && (
                  <UnmatchedCaptures groups={save.unmatchedCaptures} />
                )}
                <div className="flex-1">
                  {grouped && (
                    <>
                      {needsCount === 0 && (
                        <p className="p-3 text-sm font-medium">
                          {IMPORT_REVIEW_COPY.nothingNeedsALook}
                        </p>
                      )}
                      {visibleItems.map((item) => {
                        if (item.kind === 'row') {
                          const row = rowById.get(item.rowId);
                          return row
                            ? renderCard(row, 'needs', item.readiness)
                            : null;
                        }
                        const { group } = item;
                        return (
                          <MerchantGroupCard
                            key={group.rowIds[0]}
                            group={group}
                            controlId={`${id}-group-${group.rowIds[0]}`}
                            open={openGroups.has(group.key)}
                            disabled={hidden || save.busy}
                            onToggle={() => toggleGroup(group.key)}
                            onDecide={(category) => decide(item, category)}
                          >
                            {group.rowIds.map((rowId) => {
                              const row = rowById.get(rowId);
                              if (!row) return null;
                              const entry =
                                held.find((kept) => kept.rowId === rowId) ??
                                save.needsYou.find(
                                  (open) => open.row.id === rowId
                                );
                              return renderCard(
                                row,
                                'needs',
                                entry?.readiness ?? null
                              );
                            })}
                          </MerchantGroupCard>
                        );
                      })}
                    </>
                  )}
                  {!byException && !hidden && filteredRows.length === 0 && (
                    <p className="text-muted-foreground p-3 text-sm">
                      No transactions in this view. Choose All statement rows to
                      inspect excluded items.
                    </p>
                  )}
                  {visibleRows.map((row) => renderCard(row, 'flat'))}
                  {grouped && needsItems.length > STATEMENT_ROWS_PER_PAGE && (
                    <RowPager
                      noun="Cards"
                      from={pageStart + 1}
                      to={pageStart + visibleItems.length}
                      total={needsItems.length}
                      previousLabel="Previous rows"
                      nextLabel="Next rows"
                      disabled={hidden}
                      atStart={currentRowPage === 0}
                      atEnd={currentRowPage >= lastRowPage}
                      onPrevious={() => changeRowPage(currentRowPage - 1)}
                      onNext={() => changeRowPage(currentRowPage + 1)}
                    />
                  )}
                  {grouped && readyList.length > 0 && (
                    <ReadySection
                      controlId={id}
                      count={readyTicked.length}
                      unticked={readyLive.length - readyTicked.length}
                      totalCents={readyCents}
                      open={readyOpen}
                      onToggle={() => setReadyOpen((current) => !current)}
                    >
                      {visibleReady.map((row) => renderCard(row, 'ready'))}
                      {readyList.length > STATEMENT_ROWS_PER_PAGE && (
                        <RowPager
                          noun="Ready rows"
                          from={readyStart + 1}
                          to={readyStart + visibleReady.length}
                          total={readyList.length}
                          previousLabel="Previous ready rows"
                          nextLabel="Next ready rows"
                          disabled={hidden}
                          atStart={currentReadyPage === 0}
                          atEnd={currentReadyPage >= lastReadyPage}
                          onPrevious={() =>
                            changeReadyPage(currentReadyPage - 1)
                          }
                          onNext={() => changeReadyPage(currentReadyPage + 1)}
                        />
                      )}
                    </ReadySection>
                  )}
                </div>
                {!byException &&
                  filteredRows.length > STATEMENT_ROWS_PER_PAGE && (
                    <RowPager
                      noun="Rows"
                      className="bg-background sticky bottom-0 z-10 border-t"
                      from={liveBeforePage + (livePageCount > 0 ? 1 : 0)}
                      to={liveBeforePage + livePageCount}
                      total={liveFilteredCount}
                      previousLabel="Previous rows"
                      nextLabel="Next rows"
                      disabled={hidden}
                      atStart={currentRowPage === 0}
                      atEnd={currentRowPage >= lastRowPage}
                      onPrevious={() => changeRowPage(currentRowPage - 1)}
                      onNext={() => changeRowPage(currentRowPage + 1)}
                    />
                  )}
              </section>
            </div>
            <StatementReconciliationNotice
              reconciliation={reconciliation}
              rowNumber={(key) => rowNumbers.get(key) ?? 0}
              onGoToRow={(rowId) => goToRow(rowId, false, activeFilter)}
            />
            <ImportOutcome
              save={save}
              rowNumber={(key) => rowNumbers.get(key) ?? 0}
            />
            <ImportActionBar
              save={save}
              eligibleCount={Math.min(eligibleRows.length, IMPORT_SAVE_LIMIT)}
              selectAllBlocked={selectAllBlocked}
              byException={grouped}
              checking={checking}
              notImported={notImported}
              leftOut={grouped ? save.leftOut : 0}
              onSelectAll={() =>
                selectAllBlocked ? undefined : save.selectExpenses(eligibleRows)
              }
            />
          </>
        )}
      </div>
      {covered && <ImportProgressOverlay save={save} />}
      <MerchantRulesDialog
        open={rulesOpen}
        onOpenChange={setRulesOpen}
        rulebook={merchant}
        draft={ruleDraft}
        onDraft={setRuleDraft}
        examples={rows
          .filter((row) => !row.isSummary)
          .map((row) => ({ description: row.originalDescription, bank }))}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (ruleOrigin.current?.isConnected
            ? ruleOrigin.current
            : ruleButton.current
          )?.focus();
        }}
      />
      <RestoreMerchantDialog
        restoreRow={restoreRow}
        origin={restoreOrigin}
        save={save}
        onClose={() => setRestoreId(null)}
        onRestore={restoreMerchant}
      />
    </div>
  );
}

export function StatementReview({
  triggerLabel = 'Review bank PDF',
}: {
  triggerLabel?: string;
}) {
  const { hidden, canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const discardGuard = useRef<(() => boolean) | null>(null);
  function changeOpen(next: boolean) {
    if (!next && discardGuard.current && !discardGuard.current()) return;
    if (!next || canReveal()) setOpen(next);
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={hidden}>
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="flex h-[92dvh] max-h-[92dvh] flex-col overflow-hidden p-4 sm:max-w-7xl sm:p-6"
      >
        <StatementReviewBody
          onGuardChange={(guard) => {
            discardGuard.current = guard;
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
