'use client';

// Client component: the capture arrives in the URL fragment, which the server
// never sees, so only the browser can read and then clear it.
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useVaultLock } from '@/features/auth';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { captureExpense } from '../actions/capture-actions';
import { deleteExpense } from '../actions/expense-actions';
import {
  CAPTURE_HISTORY_TIMEOUT_MS,
  CAPTURE_UNDO_WINDOW_MS,
  EXPENSE_KEY,
  EXPENSE_TYPES,
  EXPENSE_TYPE_LABELS,
} from '../constants';
import { useCaptureQueue } from '../hooks/use-capture-queue';
import { useExpenses } from '../hooks/use-expenses';
import {
  CAPTURE_SHORTCUT_PROMPT,
  CAPTURE_SHORTCUT_URL_TEMPLATE,
  parseCaptureFragment,
  type CaptureDraft,
} from '../lib/capture';
import { readCaptureQueue } from '../lib/capture-queue';
import { suggestCategoryForMerchant } from '../lib/merchant-category';
import type { ExpenseType } from '../types';
import { CaptureQueuePanel } from './capture-queue-panel';

type Phase =
  | 'empty'
  | 'confirm'
  | 'autosaving'
  | 'saved'
  | 'undone'
  | 'duplicate';

const AMOUNT_INPUT = /^\d{1,12}(\.\d{1,2})?$/;

function toCents(value: string): number | null {
  const trimmed = value.trim();
  if (!AMOUNT_INPUT.test(trimmed)) return null;
  const cents = Math.round(Number(trimmed) * 100);
  return cents > 0 ? cents : null;
}

function withDate(at: string, date: string): string {
  return `${date}${at.slice(10)}`;
}

const noopSubscribe = () => () => undefined;

export function CaptureConfirm() {
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  return (
    <div className="space-y-6">
      {hydrated ? (
        <CaptureBody />
      ) : (
        <p role="status" className="text-muted-foreground text-sm">
          Reading capture...
        </p>
      )}
      <CaptureShortcutHelp />
    </div>
  );
}

function CaptureBody() {
  const queryClient = useQueryClient();
  const ids = useId();
  const saving = useRef(false);
  const autoStarted = useRef(false);
  const queuedKey = useRef<string | null>(null);
  const { locked } = useVaultLock();
  const [draft] = useState<CaptureDraft | null>(() =>
    parseCaptureFragment(window.location.hash)
  );
  // Read once: a vault unlocked by typing the PIN on this page keeps the
  // confirm card, so only a vault already unlocked at load auto-saves.
  const [autoSave] = useState(() => draft !== null && draft.sgd && !locked);
  const [phase, setPhase] = useState<Phase>(
    draft ? (autoSave ? 'autosaving' : 'confirm') : 'empty'
  );
  const [savedId, setSavedId] = useState<string | null>(null);
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoFailed, setUndoFailed] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [amount, setAmount] = useState(
    draft?.sgd ? (draft.amountCents / 100).toFixed(2) : ''
  );
  const [merchant, setMerchant] = useState(draft?.merchant ?? '');
  const [card, setCard] = useState(draft?.card ?? '');
  const [pickedType, setPickedType] = useState<ExpenseType | null>(null);
  const [historyTimedOut, setHistoryTimedOut] = useState(false);
  const [at, setAt] = useState(draft?.at ?? '');
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Grouping by merchant needs the decrypted expenses, so it only happens in
  // the browser and only once the vault is unlocked.
  const history = useExpenses({ enabled: !locked });
  const queue = useCaptureQueue({ unlocked: !locked });
  const needsHistory = draft !== null && draft.cat === null;
  const suggestion = needsHistory
    ? suggestCategoryForMerchant(draft.merchant, history.data ?? [])
    : null;
  const type: ExpenseType = pickedType ?? draft?.cat ?? suggestion ?? 'other';
  const historySettled = history.isSuccess || history.isError;
  const categoryReady = !needsHistory || historySettled || historyTimedOut;

  useEffect(() => {
    // Merchant and amount must not linger in the address bar or history.
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const startAutoSave = useEffectEvent(() => {
    if (!autoSave || autoStarted.current) return;
    autoStarted.current = true;
    void save(false);
  });
  useEffect(() => {
    if (categoryReady) startAutoSave();
  }, [categoryReady]);

  useEffect(() => {
    if (!autoSave || !needsHistory) return;
    const timer = setTimeout(
      () => setHistoryTimedOut(true),
      CAPTURE_HISTORY_TIMEOUT_MS
    );
    return () => clearTimeout(timer);
  }, [autoSave, needsHistory]);

  useEffect(() => {
    if (phase !== 'saved' || !undoOpen) return;
    const timer = setTimeout(() => setUndoOpen(false), CAPTURE_UNDO_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [phase, undoOpen]);

  async function undo() {
    if (!savedId || undoing) return;
    setUndoing(true);
    try {
      await deleteExpense(savedId);
      void queryClient.invalidateQueries({ queryKey: EXPENSE_KEY });
      setUndoOpen(false);
      setPhase('undone');
    } catch {
      setUndoFailed(true);
    } finally {
      setUndoing(false);
    }
  }

  function clearQueued() {
    if (queuedKey.current === null) return;
    queue.discard(queuedKey.current);
    queuedKey.current = null;
  }

  // Only network and server failures are queued; a replay of a deliberate
  // "save as new" would come back as a duplicate, so it is never queued.
  function queueFailed(amountCents: number): boolean {
    if (!draft) return false;
    const stillQueued =
      queuedKey.current !== null &&
      readCaptureQueue().some((entry) => entry.key === queuedKey.current);
    if (!stillQueued) {
      queuedKey.current = queue.enqueue({
        merchant: merchant.trim(),
        amountCents,
        card: card.trim(),
        type,
        at,
        sgd: draft.sgd,
      });
    }
    return queuedKey.current !== null;
  }

  function failureMessage(queued: boolean): string {
    return queued
      ? 'Could not save right now. It is kept under Pending captures and retries when you are online and unlocked.'
      : 'Could not save right now. Try again.';
  }

  async function save(saveAsNew: boolean) {
    if (!draft || saving.current) return;
    const amountCents = toCents(amount);
    if (amountCents === null || !merchant.trim() || !card.trim()) {
      setFormError('Check the amount, merchant and card.');
      return;
    }
    saving.current = true;
    setPending(true);
    setFormError(null);
    try {
      const outcome = await captureExpense({
        amountCents,
        merchant,
        card,
        type,
        at,
        sgd: draft.sgd,
        saveAsNew,
      });
      if (outcome.status === 'saved' || outcome.status === 'duplicate') {
        clearQueued();
      }
      if (outcome.status === 'saved') {
        void queryClient.invalidateQueries({ queryKey: EXPENSE_KEY });
        setSavedId(outcome.id);
        setUndoOpen(true);
        setPhase('saved');
      } else if (outcome.status === 'duplicate') {
        setPhase('duplicate');
      } else {
        setPhase('confirm');
        setFormError(
          outcome.status === 'invalid'
            ? 'Check the amount, merchant and card.'
            : failureMessage(
                outcome.status === 'unavailable' &&
                  !saveAsNew &&
                  queueFailed(amountCents)
              )
        );
      }
    } catch {
      setPhase('confirm');
      setFormError(failureMessage(!saveAsNew && queueFailed(amountCents)));
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <>
      {phase === 'empty' && (
        <section className="space-y-3" aria-labelledby={`${ids}-empty`}>
          <h2 id={`${ids}-empty`} className="text-lg font-semibold">
            Nothing to capture
          </h2>
          <p className="text-muted-foreground text-sm">
            This page saves an Apple Pay tap sent by your Shortcut. Add an
            expense by hand instead.
          </p>
          <Link
            href={PAGE_ROUTES.EXPENSES}
            className="text-brand underline underline-offset-4"
          >
            Go to expenses
          </Link>
        </section>
      )}
      {phase === 'autosaving' && (
        <p role="status" className="text-muted-foreground text-sm">
          Saving...
        </p>
      )}
      {(phase === 'saved' || phase === 'undone' || phase === 'duplicate') && (
        <section className="space-y-3" role="status">
          <h2 className="text-lg font-semibold">
            {phase === 'saved'
              ? 'Saved'
              : phase === 'undone'
                ? 'Undone'
                : 'Already saved'}
          </h2>
          {phase === 'saved' && undoOpen && !undoFailed && (
            <Button
              variant="outline"
              disabled={undoing}
              onClick={() => void undo()}
            >
              Undo
            </Button>
          )}
          {phase === 'saved' && undoFailed && (
            <p className="text-sm">
              Could not undo. Delete it from{' '}
              <Link
                href={PAGE_ROUTES.EXPENSES}
                className="text-brand underline underline-offset-4"
              >
                your expenses
              </Link>
              .
            </p>
          )}
          {phase === 'duplicate' && (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => void save(true)}
            >
              Save as new anyway
            </Button>
          )}
          <div>
            <Link
              href={PAGE_ROUTES.EXPENSES}
              className="text-brand underline underline-offset-4"
            >
              View expenses
            </Link>
          </div>
        </section>
      )}
      {phase === 'confirm' && draft && (
        <form
          className="bg-card max-w-md space-y-4 rounded-xl border p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void save(false);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-amount`}>
              {draft.sgd ? 'Amount (SGD)' : 'Amount in SGD'}
            </Label>
            <Input
              id={`${ids}-amount`}
              inputMode="decimal"
              value={amount}
              required
              onChange={(event) => setAmount(event.target.value)}
            />
            {!draft.sgd && (
              <p className="text-muted-foreground text-xs">
                Foreign-currency purchase (
                {(draft.amountCents / 100).toFixed(2)}
                ). Enter the SGD amount charged; it is not matched against
                statements.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-merchant`}>Merchant</Label>
            <Input
              id={`${ids}-merchant`}
              value={merchant}
              maxLength={256}
              required
              onChange={(event) => setMerchant(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-type`}>Category</Label>
            <select
              id={`${ids}-type`}
              className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
              value={type}
              onChange={(event) =>
                setPickedType(event.target.value as ExpenseType)
              }
            >
              {EXPENSE_TYPES.map((value) => (
                <option key={value} value={value}>
                  {EXPENSE_TYPE_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-date`}>Date</Label>
            <Input
              id={`${ids}-date`}
              type="date"
              value={at.slice(0, 10)}
              required
              onChange={(event) =>
                event.target.value && setAt(withDate(at, event.target.value))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-card`}>Card</Label>
            <Input
              id={`${ids}-card`}
              value={card}
              maxLength={128}
              required
              onChange={(event) => setCard(event.target.value)}
            />
          </div>
          {formError && (
            <p role="alert" className="text-destructive text-sm">
              {formError}
            </p>
          )}
          <Button type="submit" disabled={pending} className="w-full">
            Save
          </Button>
        </form>
      )}
      <CaptureQueuePanel
        entries={queue.entries}
        locked={locked}
        retrying={queue.retrying}
        droppedCount={queue.droppedCount}
        onRetry={(key) => void queue.retryOne(key)}
        onDiscard={queue.discard}
        onDiscardAll={queue.discardAll}
      />
    </>
  );
}

function CaptureShortcutHelp() {
  return (
    <details className="bg-card max-w-2xl rounded-xl border p-5 text-sm">
      <summary className="cursor-pointer font-medium">
        Set up the Apple Pay Shortcut
      </summary>
      <ol className="mt-4 list-decimal space-y-3 pl-5">
        <li>
          In Settings, add each Apple Pay card (its Wallet name) and map it to a
          bank and a label.
        </li>
        <li>
          Shortcuts app, Automation, New Automation, Transaction (Wallet).
          Select the cards to include and choose Run Immediately.
        </li>
        <li>
          Optional: add the Use Model action (on-device) with this prompt,
          inserting the Transaction&apos;s Merchant variable where{' '}
          {'{Merchant}'} is. Output: text. Without it, Fynfo uses the category
          of your past expenses at the same merchant. If you add it, append{' '}
          <code>&amp;cat=</code> and the result (URL Encoded) to the address
          below.
          <pre className="bg-muted mt-2 overflow-x-auto rounded-md p-3 text-xs whitespace-pre-wrap">
            {CAPTURE_SHORTCUT_PROMPT}
          </pre>
        </li>
        <li>
          Add a Text action with your Fynfo address followed by the path below,
          using the matching Transaction variables. Use URL Encode on the
          Merchant and Card values.
          <pre className="bg-muted mt-2 overflow-x-auto rounded-md p-3 text-xs break-all whitespace-pre-wrap">
            {`https://<fynfo-host>${CAPTURE_SHORTCUT_URL_TEMPLATE}`}
          </pre>
        </li>
        <li>Add an Open URLs action with that text.</li>
        <li>
          After a tap, Safari opens Fynfo. Unlock with your PIN if asked, check
          the category and tap Save.
        </li>
        <li>
          Known limits: automations occasionally do not fire, and a tap while
          offline opens a page that cannot load. If the page loads but the save
          fails, the capture waits under Pending captures on this device. The
          statement import stays the source of truth, so a missed tap is just a
          normal review row.
        </li>
      </ol>
    </details>
  );
}
