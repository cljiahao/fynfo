import {
  addCaptureInboxEntry,
  discardCaptureInboxEntry,
  runCaptureInbox,
} from '@/features/expenses/actions/capture-inbox-actions';
import { CAPTURE_HISTORY_TIMEOUT_MS } from '@/features/expenses/constants';
import { deriveCaptureId } from '@/features/expenses/lib/capture-id';
import type { ExpenseData } from '@/features/expenses/types';
import type { CaptureExpenseRow } from '@/integrations/services/capture-rpc';
import { sealCapturePayload } from '@/lib/capture-ingest';
import { wrapCapturePrivateKey } from '@/lib/capture-keypair';
import { decryptPayload, encryptPayload } from '@/lib/crypto';
import { generateJournalKeyPair } from '@/lib/sealed-box';
import { VAULT_CANARY } from '@/lib/vault-canary';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const dek = Buffer.alloc(32, 7);
const USER = 'synthetic-owner';

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  expenses: vi.fn(),
  cookieDelete: vi.fn(),
  hold: vi.fn(),
  file: vi.fn(),
  discard: vi.fn(),
  reset: vi.fn(),
  rulebook: vi.fn(),
}));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: mocks.rulebook,
  saveMerchantRulebook: vi.fn(),
}));
vi.mock('@/lib/action-guard', () => ({ requireActionContext: mocks.context }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ delete: mocks.cookieDelete }),
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  getExpenses: mocks.expenses,
}));
vi.mock('@/integrations/services/capture-rpc', () => ({
  holdCapture: mocks.hold,
  fileCapture: mocks.file,
  discardCapture: mocks.discard,
  resetCaptureKeypair: mocks.reset,
  createCaptureKeypair: vi.fn(),
}));

type Row = { id: string; sealed: string; held_reason: string | null };

const pair = generateJournalKeyPair();
const publicKeyBase64 = pair.publicKey.toString('base64');
let inbox: Row[];
let history: ExpenseData[];
let filed: CaptureExpenseRow[];
let canaryKey: Buffer;
let publicKey: string;
/** Most rows the fake server returns for one request. */
let serverCap: number;
/** Page offset from which the fake server errors. */
let failFrom: number;
/** Changes the inbox between two page reads, once. */
let afterPage: ((from: number) => void) | undefined;

const rowId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Tap {
  amountCents?: number;
  cur?: string;
  merchant?: string;
  at?: string;
  cat?: string;
}

function tapRow(n: number, tap: Tap = {}, held: string | null = null): Row {
  const sealed = sealCapturePayload(publicKeyBase64, {
    v: 1,
    amountCents: 1230,
    cur: 'SGD',
    merchant: 'Invented Cafe',
    at: '2026-12-13T10:15:00+08:00',
    ...tap,
  });
  return { id: rowId(n), sealed: sealed!, held_reason: held };
}

const saved = (over: Partial<ExpenseData> = {}): ExpenseData => ({
  id: 'saved-1',
  date: '2026-12-13T00:00:00.000Z',
  type: 'other',
  item: 'Statement line',
  info: '',
  amount: 12.3,
  splitType: 'self',
  splits: [],
  ...over,
});

async function fakeClient() {
  const canary = await encryptPayload(VAULT_CANARY, canaryKey);
  const wrapped = wrapCapturePrivateKey(pair.privateKey, dek, USER);
  return {
    from(table: string) {
      let wanted: string | undefined;
      let from = 0;
      let to = Infinity;
      const builder = {
        select: () => builder,
        order: () => builder,
        range: (first: number, last: number) => {
          from = first;
          to = last;
          return builder;
        },
        eq: (column: string, value: string) => {
          if (column === 'id' && table === 'expense_capture_inbox') {
            wanted = value;
          }
          return builder;
        },
        maybeSingle: async () => ({
          data:
            table === 'users_profile'
              ? { vault_check_v2: canary }
              : { public_key: publicKey, wrapped_private_key: wrapped },
          error: null,
        }),
        then: (resolve: (value: unknown) => unknown) => {
          const end = Math.min(to + 1, from + serverCap);
          const data = inbox
            .filter((row) => !wanted || row.id === wanted)
            .slice(from, end);
          const error = from >= failFrom ? { code: 'XX000' } : null;
          resolve({ data: error ? null : data, error });
          afterPage?.(from);
          afterPage = undefined;
        },
      };
      return builder;
    },
  };
}

const changed = () =>
  mocks.hold.mock.calls.length +
  mocks.file.mock.calls.length +
  mocks.discard.mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  inbox = [];
  history = [];
  filed = [];
  canaryKey = dek;
  publicKey = publicKeyBase64;
  serverCap = 1000;
  failFrom = Infinity;
  afterPage = undefined;
  mocks.context.mockImplementation(async () => ({
    userId: USER,
    dek,
    supabase: await fakeClient(),
  }));
  mocks.expenses.mockImplementation(async () => [...history]);
  mocks.rulebook.mockResolvedValue(null);
  mocks.hold.mockImplementation(async (_user, id, reason) => {
    const row = inbox.find((entry) => entry.id === id);
    if (!row) return false;
    row.held_reason = reason;
    return true;
  });
  mocks.file.mockImplementation(async (_user, id, expense, { allowHeld }) => {
    const row = inbox.find((entry) => entry.id === id);
    if (!row) return 'gone';
    if (row.held_reason && !allowHeld) return 'held';
    if (filed.some((done) => done.id === expense.id)) {
      row.held_reason = 'possible-duplicate';
      return 'duplicate';
    }
    filed.push(expense);
    inbox = inbox.filter((entry) => entry.id !== id);
    return 'filed';
  });
  mocks.discard.mockImplementation(async (_user, id) => {
    inbox = inbox.filter((entry) => entry.id !== id);
    return true;
  });
  mocks.reset.mockResolvedValue(true);
});

const linkId = (amountCents = 1230, at = '2026-12-13T10:15:00+08:00') =>
  deriveCaptureId(dek, {
    amountCents,
    merchant: 'Invented Cafe',
    card: '',
    at,
  });

describe('runCaptureInbox', () => {
  it('files with the link-flow id and the capture marker', async () => {
    inbox = [tapRow(1, { cat: 'food_drink' })];
    const result = await runCaptureInbox();
    expect(result).toMatchObject({ held: [], hasMore: false });
    expect(result.filed).toEqual([
      {
        id: linkId(),
        merchant: 'Invented Cafe',
        amountCents: 1230,
        date: '2026-12-13T00:00:00.000Z',
        category: 'food_drink',
      },
    ]);
    const [row] = filed;
    expect(row!.id).toBe(linkId());
    expect(row!.date).toBe('2026-12-13T00:00:00.000Z');
    expect(row!.type).toBe('food_drink');
    expect(decryptPayload(row!.item, dek)).toBe('Invented Cafe');
    expect(decryptPayload(row!.amount, dek)).toBe('12.3');
    expect(JSON.parse(decryptPayload(row!.capture, dek))).toEqual({
      v: 1,
      at: '2026-12-13T10:15:00+08:00',
      sgd: true,
    });
    expect(mocks.file.mock.calls[0]![3]).toEqual({ allowHeld: false });
  });

  it('suggests the category from history, else other', async () => {
    history = [saved({ item: 'invented cafe', type: 'transport', amount: 99 })];
    inbox = [tapRow(1), tapRow(2, { merchant: 'New Place', amountCents: 5 })];
    await runCaptureInbox();
    expect(filed.map((row) => row.type)).toEqual(['transport', 'other']);
  });

  it('checks the key on an empty inbox and reads no history', async () => {
    publicKey = generateJournalKeyPair().publicKey.toString('base64');
    expect(await runCaptureInbox()).toMatchObject({ reset: true, held: [] });
    expect(mocks.reset).toHaveBeenCalledWith(USER, publicKey);
    expect(mocks.expenses).not.toHaveBeenCalled();
  });

  it('returns held rows without reading history', async () => {
    inbox = [tapRow(1, {}, 'possible-duplicate')];
    const result = await runCaptureInbox();
    expect(result.held).toEqual([
      {
        id: rowId(1),
        reason: 'possible-duplicate',
        tap: {
          merchant: 'Invented Cafe',
          amountCents: 1230,
          currency: 'SGD',
          at: '2026-12-13T10:15:00+08:00',
        },
      },
    ]);
    expect(mocks.expenses).not.toHaveBeenCalled();
  });

  it('files newer taps past held rows, and held stays held', async () => {
    inbox = [
      tapRow(1, {}, 'possible-duplicate'),
      tapRow(2, { merchant: 'Elsewhere', amountCents: 400 }),
    ];
    const result = await runCaptureInbox();
    expect(result.filed).toHaveLength(1);
    // Nothing left that resembles it; it still waits for the owner.
    expect(result.held.map((entry) => entry.id)).toEqual([rowId(1)]);
    expect(inbox.map((row) => row.id)).toEqual([rowId(1)]);
  });

  it('holds foreign and unreadable rows', async () => {
    inbox = [
      tapRow(1, { cur: 'USD' }),
      { id: rowId(2), sealed: 'garbage', held_reason: null },
    ];
    const result = await runCaptureInbox();
    expect(result.newlyHeld).toBe(2);
    expect(result.held.map((entry) => entry.reason)).toEqual([
      'needs-amount',
      'unreadable',
    ]);
    expect(filed).toEqual([]);
  });

  it.each([
    ['the same id', saved({ id: linkId(), amount: 99 })],
    [
      'a capture within 10 minutes',
      saved({
        item: 'INVENTED cafe',
        capture: {
          v: 1,
          card: '',
          at: '2026-12-13T10:25:00+08:00',
          sgd: true,
        },
      }),
    ],
    ['an imported row 7 days later', saved({ date: '2026-12-20' })],
    ['a manual row 7 days earlier', saved({ date: '2026-12-06' })],
  ])('holds %s as a possible duplicate', async (_name, existing) => {
    history = [existing];
    inbox = [tapRow(1)];
    const result = await runCaptureInbox();
    expect(result.held[0]?.reason).toBe('possible-duplicate');
    expect(filed).toEqual([]);
  });

  it.each([
    [
      'a capture 11 minutes apart',
      saved({
        item: 'Invented Cafe',
        capture: {
          v: 1,
          card: '',
          at: '2026-12-13T10:26:00+08:00',
          sgd: true,
        },
      }),
    ],
    [
      'a capture at another merchant',
      saved({
        capture: {
          v: 1,
          card: '',
          at: '2026-12-13T10:15:00+08:00',
          sgd: true,
        },
      }),
    ],
    ['a saved row 8 days away', saved({ date: '2026-12-21' })],
    ['a refund', saved({ kind: 'refund' })],
  ])('files past %s', async (_name, existing) => {
    history = [existing];
    inbox = [tapRow(1)];
    expect((await runCaptureInbox()).filed).toHaveLength(1);
  });

  it('applies the duplicate rules within one run', async () => {
    inbox = [tapRow(1), tapRow(2, { at: '2026-12-13T10:20:00+08:00' })];
    const result = await runCaptureInbox();
    expect(result.filed).toHaveLength(1);
    expect(result.newlyHeld).toBe(1);
    expect(result.held[0]?.id).toBe(rowId(2));
  });

  it('files each row once across concurrent runs', async () => {
    inbox = [tapRow(1)];
    const results = await Promise.all([runCaptureInbox(), runCaptureInbox()]);
    expect(filed).toHaveLength(1);
    expect(results.flatMap((result) => result.filed)).toHaveLength(1);
  });

  it('holds the second of a near pair when another run filed the first', async () => {
    inbox = [tapRow(1), tapRow(2, { at: '2026-12-13T10:20:00+08:00' })];
    const hold = mocks.hold.getMockImplementation()!;
    // A slow hold lets the second run reach the later tap before the first marks it.
    mocks.hold.mockImplementation(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return hold(...args);
    });
    await Promise.all([runCaptureInbox(), runCaptureInbox()]);
    expect(filed).toHaveLength(1);
    expect(inbox).toMatchObject([
      { id: rowId(2), held_reason: 'possible-duplicate' },
    ]);
  });

  it('keeps the held rows when history cannot be read', async () => {
    inbox = [tapRow(1, {}, 'possible-duplicate'), tapRow(2)];
    mocks.expenses.mockRejectedValue(new Error('Expense read failed'));
    const result = await runCaptureInbox();
    expect(result).toMatchObject({ failed: true, filed: [] });
    expect(result.held.map((entry) => entry.id)).toEqual([rowId(1)]);
    expect(changed()).toBe(0);
  });

  it('reports what was filed when a later row fails', async () => {
    inbox = [tapRow(1), tapRow(2, { merchant: 'Elsewhere', amountCents: 4 })];
    const real = mocks.file.getMockImplementation()!;
    mocks.file
      .mockImplementationOnce(real)
      .mockRejectedValueOnce(new Error('Capture service unavailable'));
    const result = await runCaptureInbox();
    expect(result.failed).toBe(true);
    expect(result.filed).toHaveLength(1);
    expect(inbox.map((row) => row.id)).toEqual([rowId(2)]);
  });

  it('takes 50 unheld rows a call and reports more', async () => {
    inbox = Array.from({ length: 51 }, (_, i) =>
      tapRow(i + 1, { merchant: `Shop ${i}`, amountCents: i + 1 })
    );
    const first = await runCaptureInbox();
    expect(first.hasMore).toBe(true);
    expect(first.filed).toHaveLength(50);
    const second = await runCaptureInbox();
    expect(second.hasMore).toBe(false);
    expect(second.filed).toHaveLength(1);
  });
});

const rulebook = (over: Record<string, unknown> = {}) => ({
  id: rowId(900),
  revision: '1',
  payload: {
    schemaVersion: 1,
    rules: [
      {
        id: rowId(901),
        label: 'Invented',
        enabled: true,
        matchMode: 'phrase',
        matchTexts: ['invented cafe'],
        bank: null,
        displayName: 'Renamed Cafe',
        category: 'gift',
        ...over,
      },
    ],
  },
});

describe('merchant rules when filing', () => {
  it('reads the rulebook once per run and keeps the tapped name', async () => {
    mocks.rulebook.mockResolvedValue(rulebook());
    history = [saved({ item: 'Invented Cafe', type: 'travel', amount: 1 })];
    inbox = [
      tapRow(1, { cat: 'bills' }),
      tapRow(2, { at: '2026-12-14T10:15:00+08:00' }),
    ];
    const result = await runCaptureInbox();
    expect(
      result.filed.map((entry) => [entry.category, entry.merchant])
    ).toEqual([
      ['gift', 'Invented Cafe'],
      ['gift', 'Invented Cafe'],
    ]);
    expect(decryptPayload(filed[0]!.item, dek)).toBe('Invented Cafe');
    expect(mocks.rulebook).toHaveBeenCalledTimes(1);
  });

  it('reads no rulebook when nothing is pending', async () => {
    inbox = [tapRow(1, {}, 'possible-duplicate')];
    await runCaptureInbox();
    expect(mocks.rulebook).not.toHaveBeenCalled();
  });

  it('files by the next source when the rulebook cannot be read', async () => {
    mocks.rulebook.mockRejectedValue(new Error('unreadable'));
    inbox = [tapRow(1, { cat: 'bills' })];
    const result = await runCaptureInbox();
    expect(result).toMatchObject({
      failed: false,
      filed: [{ category: 'bills' }],
    });
  });

  it('files by the next source when the rulebook read times out', async () => {
    vi.useFakeTimers();
    try {
      mocks.rulebook.mockReturnValue(new Promise(() => undefined));
      inbox = [tapRow(1, { cat: 'bills' })];
      const running = runCaptureInbox();
      await vi.waitFor(() => expect(mocks.rulebook).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(CAPTURE_HISTORY_TIMEOUT_MS);
      await expect(running).resolves.toMatchObject({
        failed: false,
        filed: [{ category: 'bills' }],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies the rules to a held tap the owner adds, reading them once', async () => {
    mocks.rulebook.mockResolvedValue(rulebook());
    inbox = [tapRow(1, { cat: 'bills' }, 'possible-duplicate')];
    await expect(addCaptureInboxEntry(rowId(1))).resolves.toMatchObject({
      status: 'filed',
      entry: { category: 'gift', merchant: 'Invented Cafe' },
    });
    expect(mocks.rulebook).toHaveBeenCalledTimes(1);
  });
});

describe('built-in list when filing', () => {
  const listed = { merchant: 'NETS FairPrice', cat: 'bills' };

  // The two inbox paths: filing a run, and the owner adding a held tap.
  const paths = [
    [
      'a run',
      async () => {
        inbox = [tapRow(1, listed)];
        return (await runCaptureInbox()).filed[0];
      },
    ],
    [
      'an added held tap',
      async () => {
        inbox = [tapRow(1, listed, 'possible-duplicate')];
        const added = await addCaptureInboxEntry(rowId(1));
        return added.status === 'filed' ? added.entry : undefined;
      },
    ],
  ] as const;

  const fairPrice = (type: ExpenseData['type']) =>
    saved({ item: 'NETS FairPrice', type, amount: 1 });

  describe.each(paths)('on %s', (_name, file) => {
    it('beats cat and keeps the tapped name', async () => {
      await expect(file()).resolves.toMatchObject({
        category: 'groceries',
        merchant: 'NETS FairPrice',
      });
      expect(decryptPayload(filed[0]!.item, dek)).toBe('NETS FairPrice');
    });

    it('loses to history', async () => {
      history = [fairPrice('travel')];
      await expect(file()).resolves.toMatchObject({ category: 'travel' });
    });

    it('loses to a rule', async () => {
      mocks.rulebook.mockResolvedValue(rulebook({ matchTexts: ['fairprice'] }));
      await expect(file()).resolves.toMatchObject({ category: 'gift' });
    });

    it('is skipped when switched off', async () => {
      const book = rulebook();
      mocks.rulebook.mockResolvedValue({
        ...book,
        payload: { ...book.payload, builtInMerchants: false },
      });
      await expect(file()).resolves.toMatchObject({ category: 'bills' });
    });

    it('is skipped when the rulebook cannot be read', async () => {
      mocks.rulebook.mockRejectedValue(new Error('unreadable'));
      await expect(file()).resolves.toMatchObject({ category: 'bills' });
    });

    it('is skipped when the rulebook read times out', async () => {
      vi.useFakeTimers();
      try {
        mocks.rulebook.mockReturnValue(new Promise(() => undefined));
        const running = file();
        await vi.waitFor(() => expect(mocks.rulebook).toHaveBeenCalled());
        await vi.advanceTimersByTimeAsync(CAPTURE_HISTORY_TIMEOUT_MS);
        await expect(running).resolves.toMatchObject({ category: 'bills' });
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe('addCaptureInboxEntry', () => {
  it('files a held duplicate under a distinct id', async () => {
    inbox = [tapRow(1, {}, 'possible-duplicate')];
    history = [saved({ id: linkId() })];
    const added = await addCaptureInboxEntry(rowId(1));
    expect(added).toMatchObject({
      status: 'filed',
      entry: {
        merchant: 'Invented Cafe',
        amountCents: 1230,
        category: 'other',
      },
    });
    expect(filed[0]!.id).not.toBe(linkId());
    expect(mocks.file.mock.calls[0]![3]).toEqual({ allowHeld: true });
  });

  it('files a foreign tap with the entered SGD amount', async () => {
    inbox = [tapRow(1, { cur: 'USD' }, 'needs-amount')];
    expect(await addCaptureInboxEntry(rowId(1), '16.50')).toMatchObject({
      status: 'filed',
      entry: { amountCents: 1650 },
    });
    expect(filed[0]!.id).toBe(linkId(1650));
    expect(decryptPayload(filed[0]!.amount, dek)).toBe('16.5');
    expect(JSON.parse(decryptPayload(filed[0]!.capture, dek)).sgd).toBe(false);
  });

  it('asks for the amount of a foreign tap', async () => {
    inbox = [tapRow(1, { cur: 'USD' }, 'needs-amount')];
    expect(await addCaptureInboxEntry(rowId(1))).toEqual({
      status: 'needs-amount',
    });
    expect(await addCaptureInboxEntry(rowId(1), '-1')).toEqual({
      status: 'needs-amount',
    });
    expect(filed).toEqual([]);
  });

  it('holds a foreign tap that duplicates a saved expense', async () => {
    inbox = [tapRow(1, { cur: 'USD' }, 'needs-amount')];
    history = [saved()];
    expect(await addCaptureInboxEntry(rowId(1), '12.30')).toEqual({
      status: 'duplicate',
    });
    expect(inbox[0]!.held_reason).toBe('possible-duplicate');
    expect(filed).toEqual([]);
  });

  it('reports a reset when the key check fails', async () => {
    inbox = [tapRow(1, {}, 'possible-duplicate')];
    publicKey = generateJournalKeyPair().publicKey.toString('base64');
    expect(await addCaptureInboxEntry(rowId(1))).toEqual({ status: 'reset' });
    expect(mocks.reset).toHaveBeenCalledWith(USER, publicKey);
    expect(filed).toEqual([]);
  });

  it('reports a row another tab removed', async () => {
    expect(await addCaptureInboxEntry(rowId(9))).toEqual({ status: 'gone' });
  });
});

describe('stale DEK', () => {
  beforeEach(() => {
    // The vault was reset and set up again elsewhere.
    canaryKey = Buffer.alloc(32, 9);
  });

  it.each([
    ['file', () => [tapRow(1)], () => runCaptureInbox()],
    ['hold', () => [tapRow(1, { cur: 'USD' })], () => runCaptureInbox()],
    [
      'add',
      () => [tapRow(1, {}, 'possible-duplicate')],
      () => addCaptureInboxEntry(rowId(1)),
    ],
    [
      'discard',
      () => [tapRow(1, {}, 'possible-duplicate')],
      () => discardCaptureInboxEntry(rowId(1)),
    ],
  ])('%s changes nothing and deletes the cookie', async (_n, rows, act) => {
    inbox = rows();
    await expect(act()).rejects.toMatchObject({ code: 'VAULT_LOCKED' });
    expect(changed()).toBe(0);
    expect(mocks.cookieDelete).toHaveBeenCalled();
  });
});

describe('discardCaptureInboxEntry', () => {
  it('removes the row', async () => {
    inbox = [tapRow(1, {}, 'unreadable')];
    await discardCaptureInboxEntry(rowId(1));
    expect(mocks.discard).toHaveBeenCalledWith(USER, rowId(1));
    expect(inbox).toEqual([]);
  });
});

describe('reading the inbox in pages', () => {
  const heldRows = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      tapRow(i + 1, {}, 'possible-duplicate')
    );
  const ids = async () =>
    (await runCaptureInbox()).held.map((entry) => entry.id);

  it('returns every row when the server returns fewer than asked', async () => {
    inbox = heldRows(8);
    serverCap = 3;
    expect(await ids()).toEqual(inbox.map((row) => row.id));
  });

  it('includes a row that arrives between pages', async () => {
    inbox = heldRows(4);
    serverCap = 3;
    afterPage = () => inbox.push(tapRow(9, {}, 'possible-duplicate'));
    expect(await ids()).toEqual([1, 2, 3, 4, 9].map(rowId));
  });

  it('returns a row once when the pages shift', async () => {
    inbox = heldRows(5);
    serverCap = 3;
    // A row sorting first pushes the last one of the page into the next.
    afterPage = () => inbox.unshift(tapRow(9, {}, 'possible-duplicate'));
    expect(await ids()).toEqual([1, 2, 3, 4, 5].map(rowId));
  });

  it('fails the run when a later page cannot be read', async () => {
    inbox = heldRows(5);
    serverCap = 3;
    failFrom = 3;
    await expect(runCaptureInbox()).rejects.toThrow('Capture unavailable');
    expect(changed()).toBe(0);
  });

  it('drains a full inbox across runs', async () => {
    inbox = Array.from({ length: 1000 }, (_, i) =>
      tapRow(i + 1, { merchant: `Shop ${i}`, amountCents: 100 + i })
    );
    serverCap = 200;
    let result = await runCaptureInbox();
    let runs = 1;
    while (result.hasMore && !result.failed) {
      result = await runCaptureInbox();
      runs += 1;
    }
    expect(runs).toBe(20);
    expect(result).toMatchObject({ failed: false, held: [] });
    expect(inbox).toEqual([]);
    expect(new Set(filed.map((row) => row.id)).size).toBe(1000);
  });
});
