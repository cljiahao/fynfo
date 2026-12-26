import { POST } from '@/app/api/capture/route';
import { capturePayloadSchema } from '@/lib/capture-ingest';
import { generateJournalKeyPair, open } from '@/lib/sealed-box';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  authenticate: vi.fn(),
  ingest: vi.fn(),
  limit: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));
vi.mock('@/integrations/services/capture-rpc', () => ({
  authenticateCaptureKey: boundary.authenticate,
  ingestCapture: boundary.ingest,
}));
vi.mock('@/integrations/services/security-rpc', () => ({
  consumeRateLimit: boundary.limit,
}));
vi.mock('@/lib/logger', () => ({
  logger: { warn: boundary.warn, error: boundary.error, info: boundary.info },
}));

const KEY = `fynfo_cap_${'A'.repeat(43)}`;
const pair = generateJournalKeyPair();
const tap = { amt: '12.50', cur: 'sgd', merchant: ' Kopi Stall ' };

beforeEach(() => {
  vi.resetAllMocks();
  boundary.limit.mockResolvedValue(true);
  boundary.authenticate.mockResolvedValue({
    keyId: 'key-1',
    publicKey: pair.publicKey.toString('base64'),
  });
  boundary.ingest.mockResolvedValue('stored');
});
afterEach(() => vi.useRealTimers());

function request(
  body: unknown = tap,
  headers: Record<string, string> = {}
): Request {
  return new Request('http://localhost/api/capture', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${KEY}`,
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function expectReply(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({
    result: status === 200 ? 'ok' : 'error',
  });
}

function sent(call = 0): { sealed: string; dedupeTag: string; keyId: string } {
  return boundary.ingest.mock.calls[call]![0];
}

function opened(call = 0) {
  const plaintext = open(pair.privateKey, sent(call).sealed);
  return {
    length: plaintext.length,
    payload: capturePayloadSchema.parse(JSON.parse(plaintext.toString('utf8'))),
  };
}

describe('POST /api/capture', () => {
  it('seals the normalised tap, padded, under the key hash', async () => {
    await expectReply(await POST(request({ ...tap, cat: 'Food' })), 200);
    expect(boundary.authenticate).toHaveBeenCalledWith(
      crypto.createHash('sha256').update(KEY).digest('hex')
    );
    expect(sent().keyId).toBe('key-1');
    expect(sent().dedupeTag).toMatch(/^[0-9a-f]{64}$/);
    expect(sent().sealed.length).toBeLessThanOrEqual(4096);
    expect(opened().length).toBe(1536);
    expect(opened().payload).toMatchObject({
      amountCents: 1250,
      cur: 'SGD',
      merchant: 'Kopi Stall',
      cat: 'Food',
    });
  });

  it('gives short and long merchants the same ciphertext length', async () => {
    await POST(request({ ...tap, merchant: 'a' }));
    await POST(request({ ...tap, merchant: '店'.repeat(256) }));
    expect(sent(0).sealed.length).toBe(sent(1).sealed.length);
  });

  it('stamps Singapore time when `at` is absent and defaults to SGD', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T17:30:05.123Z'));
    await expectReply(
      await POST(request({ amt: '1', merchant: 'Shop', cur: '' })),
      200
    );
    expect(opened().payload).toMatchObject({
      at: '2027-01-01T01:30:05+08:00',
      cur: 'SGD',
    });
  });

  it('tags the same tap alike and any changed field differently', async () => {
    const at = new Date(Date.now() - 3_600_000);
    at.setUTCSeconds(10, 0);
    const later = new Date(at.getTime() + 20_000);
    const base = { ...tap, at: at.toISOString() };
    const bodies = [
      base,
      { ...base, merchant: 'KOPI STALL', at: later.toISOString() },
      { ...base, amt: '12.51' },
      { ...base, cur: 'USD' },
      { ...base, merchant: 'Teh Stall' },
      { ...base, at: new Date(at.getTime() + 60_000).toISOString() },
    ];
    for (const body of bodies)
      await expectReply(await POST(request(body)), 200);
    const tags = bodies.map((_, index) => sent(index).dedupeTag);
    expect(tags[1]).toBe(tags[0]);
    expect(new Set(tags).size).toBe(bodies.length - 1);
  });

  it.each([
    ['no header', ''],
    ['another scheme', `Basic ${KEY}`],
    ['a short key', 'Bearer fynfo_cap_abc'],
  ])('answers 401 for %s without a lookup', async (_name, authorization) => {
    await expectReply(
      await POST(request(tap, { Authorization: authorization })),
      401
    );
    expect(boundary.authenticate).not.toHaveBeenCalled();
    expect(boundary.ingest).not.toHaveBeenCalled();
  });

  it('answers unknown and revoked keys identically', async () => {
    boundary.authenticate.mockResolvedValueOnce(null);
    const unknown = await POST(request());
    boundary.ingest.mockResolvedValueOnce('revoked');
    const revoked = await POST(request());
    await expectReply(unknown, 401);
    await expectReply(revoked, 401);
  });

  it('limits by client before any key lookup', async () => {
    boundary.limit.mockResolvedValue(false);
    await expectReply(await POST(request()), 429);
    expect(boundary.limit).toHaveBeenCalledWith(
      expect.stringMatching(/^capture:ip:[0-9a-f]{32}$/),
      30,
      60
    );
    expect(boundary.authenticate).not.toHaveBeenCalled();
  });

  it('gives each client address its own bucket', async () => {
    for (const address of ['203.0.113.1', '203.0.113.2']) {
      await POST(request(tap, { 'x-vercel-forwarded-for': address }));
    }
    const buckets = boundary.limit.mock.calls
      .map(([name]) => String(name))
      .filter((name) => name.startsWith('capture:ip:'));
    expect(buckets).toHaveLength(2);
    expect(buckets[0]).not.toBe(buckets[1]);
  });

  it.each([
    ['capture:key-minute:key-1', 20, 60],
    ['capture:key-day:key-1', 200, 86_400],
  ])('enforces %s', async (bucket, max, seconds) => {
    boundary.limit.mockImplementation(async (name: string) => name !== bucket);
    await expectReply(await POST(request()), 429);
    expect(boundary.limit).toHaveBeenCalledWith(bucket, max, seconds);
    expect(boundary.ingest).not.toHaveBeenCalled();
  });

  it('answers 429 for a full inbox', async () => {
    boundary.ingest.mockResolvedValue('full');
    await expectReply(await POST(request()), 429);
  });

  it.each(['limit', 'authenticate', 'ingest'] as const)(
    'fails closed with 503 when %s is unavailable',
    async (name) => {
      boundary[name].mockRejectedValue(new Error('down'));
      await expectReply(await POST(request()), 503);
    }
  );

  it('answers 503 for an unusable stored public key', async () => {
    boundary.authenticate.mockResolvedValue({ keyId: 'k', publicKey: 'AA==' });
    await expectReply(await POST(request()), 503);
    expect(boundary.ingest).not.toHaveBeenCalled();
  });

  it.each([
    ['cross-site', 403, { 'Sec-Fetch-Site': 'cross-site' }],
    ['non-JSON', 415, { 'Content-Type': 'text/plain' }],
    ['a declared oversize body', 413, { 'Content-Length': '2049' }],
  ])('rejects %s with %i', async (_name, status, headers) => {
    await expectReply(await POST(request(tap, headers)), status);
    expect(boundary.limit).not.toHaveBeenCalled();
  });

  it('stops reading an undeclared oversize body and cancels it', async () => {
    const cancel = vi.fn();
    let chunks = 0;
    // Finite only so that a missing cap fails the test instead of hanging it.
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks += 1;
        if (chunks > 1000) controller.close();
        else controller.enqueue(new Uint8Array(512).fill(32));
      },
      cancel,
    });
    const response = await POST(
      new Request('http://localhost/api/capture', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${KEY}`,
        },
        body,
        duplex: 'half',
      } as RequestInit)
    );
    await expectReply(response, 413);
    expect(cancel).toHaveBeenCalled();
    expect(chunks).toBeLessThan(10);
    expect(boundary.ingest).not.toHaveBeenCalled();
  });

  it.each([
    ['broken JSON', '{'],
    ['an empty body', ''],
    ['an unknown field', { ...tap, card: 'x' }],
    ['a numeric amount', { ...tap, amt: 12 }],
    ['a zero amount', { ...tap, amt: '0' }],
    ['a signed amount', { ...tap, amt: '-$12' }],
    ['two currency tokens', { ...tap, amt: 'US$12 USD' }],
    ['an over-long amount', { ...tap, amt: '$12'.padEnd(65) }],
    ['an over-long currency', { ...tap, cur: 'x'.repeat(65) }],
    ['a blank merchant', { ...tap, merchant: '  ' }],
    ['a stale time', { ...tap, at: '2000-01-01T00:00:00+08:00' }],
    ['a long category', { ...tap, cat: 'c'.repeat(65) }],
    [
      'a merchant too big to pad',
      { ...tap, merchant: `a${'\u0001'.repeat(254)}a` },
    ],
  ])('rejects %s with 400', async (_name, body) => {
    await expectReply(await POST(request(body)), 400);
    expect(boundary.ingest).not.toHaveBeenCalled();
  });

  it.each([
    ['$12', undefined, 1200, 'SGD'],
    ['S$12', undefined, 1200, 'SGD'],
    ['12.50', 'S$', 1250, 'SGD'],
    ['$1,234.50', '$', 123450, 'SGD'],
    ['US$12.34', undefined, 1234, 'USD'],
    ['US$12.34', 'SGD', 1234, 'USD'],
    ['$12.34', 'usd', 1234, 'USD'],
    ['\u00a51200', undefined, 120000, 'XXX'],
    ['$12.34', 'Euros', 1234, 'XXX'],
    ['\u20ac12.34', 'GBP', 1234, 'XXX'],
  ])('seals %j with cur %j', async (amt, cur, amountCents, currency) => {
    await expectReply(await POST(request({ ...tap, amt, cur })), 200);
    expect(opened().payload).toMatchObject({ amountCents, cur: currency });
  });

  it('never logs raw amount text, accepted or refused', async () => {
    await POST(request({ ...tap, amt: 'US$9,876.54' }));
    await POST(request({ ...tap, amt: 'US$9,876.54 USD' }));
    boundary.ingest.mockRejectedValue(new Error('insert failed'));
    await POST(request({ ...tap, amt: 'US$9,876.54' }));
    const logs = JSON.stringify([
      boundary.info.mock.calls,
      boundary.warn.mock.calls,
      boundary.error.mock.calls,
    ]);
    expect(boundary.error).toHaveBeenCalled();
    for (const value of ['9,876', '9876', '987654', 'US$']) {
      expect(logs).not.toContain(value);
    }
  });

  it('never logs the key or what was sent', async () => {
    const secret = {
      amt: '9876.54',
      merchant: 'Private Clinic',
      cat: 'Health',
    };
    await POST(request(secret));
    await POST(request({ ...secret, extra: true }));
    boundary.ingest.mockRejectedValue(
      new Error(`insert failed for Private Clinic ${KEY}`)
    );
    await POST(request(secret));
    const logs = JSON.stringify([
      boundary.info.mock.calls,
      boundary.warn.mock.calls,
      boundary.error.mock.calls,
    ]);
    expect(boundary.error).toHaveBeenCalled();
    for (const value of ['Private Clinic', '9876', '987654', 'Health', KEY]) {
      expect(logs).not.toContain(value);
    }
  });
});
