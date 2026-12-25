import { encryptPayload } from '@/lib/crypto';
import { canaryOpens } from '@/lib/vault-canary';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.SESSION_SECRET = 'x'.repeat(32);
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost';
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'anon';

const VAULT_CANARY = 'fynfo_vault_ok';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const DEK = Buffer.alloc(32, 2);
const ATTEMPT_ID = '71111111-1111-4111-8111-111111111111';
const securityRpc = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ rpc: securityRpc }),
}));

type ProfileRow = {
  vault_check_v2: string | null;
  vault_version: number;
  email?: string;
};

interface CookieJar {
  set: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  get: (name: string) => { value: string } | undefined;
}

let cookieJar: CookieJar;
let profileRow: ProfileRow | null;
let profileError: { code: string } | null;
let upsertSpy: ReturnType<typeof vi.fn>;
let readBarrier: (() => Promise<void>) | null;
let updateSpy: ReturnType<typeof vi.fn>;
let fromSpy: ReturnType<typeof vi.fn<typeof buildFromBuilder>>;
let initializeReply: { data: unknown; error: unknown } | null;
let resetReply: { data: unknown; error: unknown } | null;
let getUserResult: {
  data: { user: { id: string; email: string } | null };
  error: { message: string } | null;
};
let rpcLocked: { data: unknown; error: unknown };
let rpcRecord: { data: unknown; error: unknown };
let rateLimit: { data: unknown; error: unknown };

vi.mock('next/headers', () => ({
  cookies: async () => cookieJar,
}));

vi.mock('@/integrations/services/supabase', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => getUserResult },
    from: (table: string) => fromSpy(table),
    rpc: async (fn: string) =>
      fn === 'vault_unlock_locked' ? rpcLocked : rpcRecord,
  }),
}));

function buildFromBuilder(table: string) {
  if (table !== 'users_profile') {
    return {
      select: () => ({
        eq: () => ({ single: async () => ({ data: null, error: null }) }),
      }),
      upsert: upsertSpy,
    };
  }
  return {
    select: () => ({
      eq: () => ({
        maybeSingle: async () => {
          const data = profileRow ? { ...profileRow } : null;
          await readBarrier?.();
          return { data, error: profileError };
        },
      }),
    }),
    upsert: upsertSpy,
    update: updateSpy,
  };
}

// Mirrors public.vault_initialize and public.vault_reset.
function vaultWriteRpc(name: string, args: Record<string, string>) {
  if (name === 'vault_initialize') {
    if (initializeReply) return initializeReply;
    profileRow ??= {
      vault_check_v2: null,
      vault_version: 1,
      email: args.p_email,
    };
    if (profileRow.vault_check_v2 === null) {
      profileRow = {
        ...profileRow,
        vault_check_v2: args.p_vault_check,
        vault_version: 2,
      };
    }
    return { data: profileRow.vault_check_v2, error: null };
  }
  if (resetReply) return resetReply;
  if (profileRow) {
    profileRow = { ...profileRow, vault_check_v2: null, vault_version: 1 };
  }
  return { data: null, error: null };
}

function callsTo(name: string) {
  return securityRpc.mock.calls.filter(([called]) => called === name);
}

function makeRequest(body: Record<string, string>): Request {
  return new Request('http://localhost/api/vault', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function storedProfile(): ProfileRow | null {
  return profileRow;
}

async function freshPost() {
  vi.resetModules();
  const mod = await import('@/app/api/vault/route');
  return mod.POST;
}

describe('/api/vault lifecycle', () => {
  it.each([
    DEK.toString('base64') + '!'.repeat(100),
    DEK.toString('base64').replace('=', ''),
    ' ' + DEK.toString('base64'),
  ])(
    'rejects noncanonical key input before storing a canary',
    async (derivedKey) => {
      const POST = await freshPost();
      const response = await POST(makeRequest({ derivedKey }));
      expect(response.status).toBe(400);
      expect(upsertSpy).not.toHaveBeenCalled();
      expect(cookieJar.set).not.toHaveBeenCalled();
    }
  );
  beforeEach(() => {
    vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture-secret-key');
    rateLimit = { data: true, error: null };
    securityRpc.mockImplementation(async (name, args) =>
      name === 'vault_initialize' || name === 'vault_reset'
        ? vaultWriteRpc(name, args)
        : name === 'consume_rate_limit'
          ? rateLimit
          : name === 'reserve_vault_unlock'
            ? {
                data: rpcLocked.error
                  ? null
                  : rpcLocked.data === true
                    ? null
                    : ATTEMPT_ID,
                error: rpcLocked.error,
              }
            : rpcRecord
    );
    cookieJar = {
      set: vi.fn(),
      delete: vi.fn(),
      get: () => undefined,
    };
    readBarrier = null;
    fromSpy = vi.fn(buildFromBuilder);
    upsertSpy = vi.fn();
    updateSpy = vi.fn();
    initializeReply = null;
    resetReply = null;
    getUserResult = {
      data: { user: { id: USER_ID, email: 'user@test' } },
      error: null,
    };
    profileRow = null;
    profileError = null;
    rpcLocked = { data: false, error: null };
    rpcRecord = { data: false, error: null };
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('first unlock: stores the v2 canary through the RPC and sets the cookie', async () => {
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: DEK.toString('base64') }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(callsTo('vault_initialize')).toEqual([
      [
        'vault_initialize',
        {
          p_user_id: USER_ID,
          p_email: 'user@test',
          p_vault_check: storedProfile()?.vault_check_v2,
        },
      ],
    ]);
    expect(storedProfile()?.vault_version).toBe(2);
    expect(canaryOpens(storedProfile()?.vault_check_v2 ?? '', DEK)).toBe(true);
    expect(upsertSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();
    expect(cookieJar.set).toHaveBeenCalledWith(
      'fynfo_vault_dek',
      expect.any(String),
      expect.objectContaining({ httpOnly: true, path: '/' })
    );
  });

  it('takes the user id and email from the session, not the request body', async () => {
    const POST = await freshPost();

    await POST(
      makeRequest({
        derivedKey: DEK.toString('base64'),
        userId: '22222222-2222-2222-2222-222222222222',
        email: 'attacker@test',
      })
    );

    expect(callsTo('vault_initialize')[0][1]).toMatchObject({
      p_user_id: USER_ID,
      p_email: 'user@test',
    });
  });

  it('returns only no-store lifecycle metadata without writing a profile or cookie', async () => {
    profileRow = {
      vault_check_v2: encryptPayload(VAULT_CANARY, DEK),
      vault_version: 2,
    };
    const { GET } = await import('@/app/api/vault/route');
    const response = await GET(new Request('http://localhost/api/vault'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ initialized: true });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(upsertSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();
    expect(cookieJar.set).not.toHaveBeenCalled();
  });

  it('reports a new vault only after a successful authenticated read', async () => {
    const { GET } = await import('@/app/api/vault/route');
    const response = await GET(new Request('http://localhost/api/vault'));
    expect(await response.json()).toEqual({ initialized: false });
    profileError = { code: 'private detail' };
    const failed = await GET(new Request('http://localhost/api/vault'));
    expect(failed.status).toBe(500);
    expect(await failed.json()).not.toHaveProperty('initialized');
    getUserResult.data.user = null;
    expect((await GET(new Request('http://localhost/api/vault'))).status).toBe(
      401
    );
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('concurrent first unlock preserves the winning key and rejects the loser', async () => {
    profileRow = {
      vault_check_v2: null,
      vault_version: 1,
      email: 'preserved@test',
    };
    let release: () => void = () => {};
    const bothReads = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    readBarrier = async () => {
      reads += 1;
      if (reads === 2) {
        readBarrier = null;
        release();
      }
      await bothReads;
    };
    const POST = await freshPost();
    const responses = await Promise.all([
      POST(makeRequest({ derivedKey: DEK.toString('base64') })),
      POST(makeRequest({ derivedKey: Buffer.alloc(32, 8).toString('base64') })),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 401,
    ]);
    expect(profileRow?.email).toBe('preserved@test');
    expect(callsTo('vault_initialize')).toHaveLength(2);
    expect(upsertSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();
    expect(cookieJar.set).toHaveBeenCalledTimes(1);
    const finishes = securityRpc.mock.calls.filter(
      ([name]) => name === 'finish_vault_unlock'
    );
    expect(finishes.map(([, args]) => args.p_success).sort()).toEqual([
      false,
      true,
    ]);
  });

  it('returning v2 user: verifies canary, returns success, no write', async () => {
    profileRow = {
      vault_check_v2: await encryptPayload(VAULT_CANARY, DEK),
      vault_version: 2,
    };
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: DEK.toString('base64') }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true });
    expect(callsTo('vault_initialize')).toEqual([]);
    expect(cookieJar.set).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an error', { data: null, error: { code: 'private-detail' } }],
    ['no stored check', { data: null, error: null }],
    ['an empty check', { data: '', error: null }],
  ])('fails closed when initialization returns %s', async (_label, reply) => {
    initializeReply = reply;
    const POST = await freshPost();
    const response = await POST(
      makeRequest({ derivedKey: DEK.toString('base64') })
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'Failed to initialize vault',
      code: 'INTERNAL',
    });
    expect(cookieJar.set).not.toHaveBeenCalled();
    expect(callsTo('finish_vault_unlock')).toEqual([]);
  });

  it('wrong PIN: 401, no cookie set', async () => {
    profileRow = {
      vault_check_v2: await encryptPayload(VAULT_CANARY, DEK),
      vault_version: 2,
    };
    const POST = await freshPost();

    const wrong = Buffer.alloc(32, 8);
    const res = await POST(
      makeRequest({ derivedKey: wrong.toString('base64') })
    );

    expect(res.status).toBe(401);
    expect(cookieJar.set).not.toHaveBeenCalled();
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('rejects malformed body with 400', async () => {
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: 'not-base64-32-bytes' }));

    expect(res.status).toBe(400);
  });

  it('rejects missing derivedKey with 400', async () => {
    const POST = await freshPost();

    const res = await POST(
      new Request('http://localhost/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
    );

    expect(res.status).toBe(400);
  });

  it('returns 401 when unauthenticated', async () => {
    getUserResult = {
      data: { user: null },
      error: { message: 'no session' },
    };
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: DEK.toString('base64') }));

    expect(res.status).toBe(401);
    expect(cookieJar.set).not.toHaveBeenCalled();
  });

  it('rate-limit: returns 429 and skips the canary check when locked', async () => {
    profileRow = {
      vault_check_v2: await encryptPayload(VAULT_CANARY, DEK),
      vault_version: 2,
    };
    rpcLocked = { data: true, error: null };
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: DEK.toString('base64') }));

    expect(res.status).toBe(429);
    expect(cookieJar.set).not.toHaveBeenCalled();
  });

  it('does not initialize a new vault once the unlock budget is spent', async () => {
    rpcLocked = { data: true, error: null };
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: DEK.toString('base64') }));

    expect(res.status).toBe(429);
    expect(callsTo('vault_initialize')).toEqual([]);
  });

  it('rate-limit: a wrong PIN that trips the lock returns 429', async () => {
    profileRow = {
      vault_check_v2: await encryptPayload(VAULT_CANARY, DEK),
      vault_version: 2,
    };
    // record() reports now-locked
    rpcRecord = { data: true, error: null };
    const POST = await freshPost();

    const wrong = Buffer.alloc(32, 8);
    const res = await POST(
      makeRequest({ derivedKey: wrong.toString('base64') })
    );

    expect(res.status).toBe(429);
    expect(cookieJar.set).not.toHaveBeenCalled();
  });

  it('fails closed (500, no re-init) when the profile read errors', async () => {
    // connection failure
    profileError = { code: '08006' };
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: DEK.toString('base64') }));

    expect(res.status).toBe(500);
    expect(callsTo('vault_initialize')).toEqual([]);
    expect(cookieJar.set).not.toHaveBeenCalled();
  });

  it('rate-limit: fails closed without a cookie when the throttle RPC errors', async () => {
    profileRow = {
      vault_check_v2: await encryptPayload(VAULT_CANARY, DEK),
      vault_version: 2,
    };
    // function missing
    rpcLocked = { data: null, error: { code: '42883' } };
    const POST = await freshPost();

    const res = await POST(makeRequest({ derivedKey: DEK.toString('base64') }));

    expect(res.status).toBe(500);
    expect(cookieJar.set).not.toHaveBeenCalled();
  });
  describe('DELETE /api/vault', () => {
    const freshUser = (minutesAgo: number) => ({
      data: {
        user: {
          id: USER_ID,
          email: 'user@test',
          last_sign_in_at: new Date(
            Date.now() - minutesAgo * 60_000
          ).toISOString(),
        },
      },
      error: null,
    });
    beforeEach(() => {
      getUserResult = freshUser(1);
    });
    const del = async () => {
      const { DELETE } = await import('@/app/api/vault/route');
      return DELETE(
        new Request('http://localhost/api/vault', { method: 'DELETE' })
      );
    };

    it.each([11, -5])(
      'rejects a stale or invalid sign-in age (%s min) with an opaque 403',
      async (minutesAgo) => {
        getUserResult = freshUser(minutesAgo);
        const response = await del();
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({
          error: 'Please sign in again to reset your vault',
          code: 'REAUTH_REQUIRED',
        });
        expect(updateSpy).not.toHaveBeenCalled();
        expect(cookieJar.delete).not.toHaveBeenCalled();
        expect(securityRpc).not.toHaveBeenCalled();
      }
    );

    it('rejects a session with no sign-in timestamp', async () => {
      getUserResult = {
        data: { user: { id: USER_ID, email: 'user@test' } },
        error: null,
      };
      expect((await del()).status).toBe(403);
      expect(callsTo('vault_reset')).toEqual([]);
    });

    it('returns 429 once the reset budget is spent', async () => {
      rateLimit = { data: false, error: null };
      const response = await del();
      expect(response.status).toBe(429);
      expect(callsTo('vault_reset')).toEqual([]);
      expect(cookieJar.delete).not.toHaveBeenCalled();
    });

    it('fails closed when the limiter is unavailable', async () => {
      rateLimit = { data: null, error: { message: 'private' } };
      const response = await del();
      expect(response.status).toBe(500);
      expect(callsTo('vault_reset')).toEqual([]);
      expect(cookieJar.delete).not.toHaveBeenCalled();
    });

    it('resets only the authenticated profile before clearing the personal vault cookie', async () => {
      let finishWrite: () => void = () => {};
      const writeCompleted = vi.fn();
      const write = new Promise<{ data: null; error: null }>((resolve) => {
        finishWrite = () => {
          writeCompleted();
          resolve({ data: null, error: null });
        };
      });
      securityRpc.mockImplementation(async (name) =>
        name === 'vault_reset' ? write : rateLimit
      );
      const pending = del();
      await vi.waitFor(() => expect(callsTo('vault_reset')).toHaveLength(1));
      expect(cookieJar.delete).not.toHaveBeenCalled();
      finishWrite();
      const response = await pending;
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true });
      expect(securityRpc.mock.calls).toEqual([
        [
          'consume_rate_limit',
          {
            p_key: `vault_reset:${USER_ID}`,
            p_max: 3,
            p_window_seconds: 900,
          },
        ],
        ['vault_reset', { p_user_id: USER_ID }],
      ]);
      expect(fromSpy).not.toHaveBeenCalled();
      expect(cookieJar.delete).toHaveBeenCalledExactlyOnceWith(
        'fynfo_vault_dek'
      );
      expect(cookieJar.set).not.toHaveBeenCalled();
      expect(writeCompleted.mock.invocationCallOrder[0]).toBeLessThan(
        cookieJar.delete.mock.invocationCallOrder[0]
      );
    });

    it.each(['missing-user', 'auth-error'] as const)(
      'rejects %s without database or cookie changes',
      async (mode) => {
        getUserResult =
          mode === 'missing-user'
            ? { data: { user: null }, error: null }
            : {
                data: { user: { id: USER_ID, email: 'user@test' } },
                error: { message: 'private auth provider detail' },
              };
        const { DELETE } = await import('@/app/api/vault/route');
        const response = await DELETE(
          new Request('http://localhost/api/vault', { method: 'DELETE' })
        );
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          error: 'Unauthorized',
          code: 'UNAUTHORIZED',
        });
        expect(fromSpy).not.toHaveBeenCalled();
        expect(updateSpy).not.toHaveBeenCalled();
        expect(cookieJar.delete).not.toHaveBeenCalled();
        expect(cookieJar.set).not.toHaveBeenCalled();
        expect(securityRpc).not.toHaveBeenCalled();
      }
    );

    it('keeps the cookie when the reset RPC fails and returns an opaque error', async () => {
      resetReply = { data: null, error: { code: 'private-reset-constraint' } };
      const response = await del();
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: 'Failed to reset vault',
        code: 'INTERNAL',
      });
      expect(callsTo('vault_reset')).toHaveLength(1);
      expect(fromSpy).not.toHaveBeenCalled();
      expect(cookieJar.delete).not.toHaveBeenCalled();
      expect(cookieJar.set).not.toHaveBeenCalled();
    });
  });

  it.each([
    Buffer.alloc(31, 2).toString('base64'),
    DEK.toString('base64').slice(0, -2) + 'J=',
  ])(
    'rejects a noncanonical 44-character key without profile or cookie changes',
    async (derivedKey) => {
      expect(derivedKey).toHaveLength(44);
      const POST = await freshPost();
      const response = await POST(makeRequest({ derivedKey }));
      expect(response.status).toBe(400);
      expect(fromSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
      expect(upsertSpy).not.toHaveBeenCalled();
      expect(securityRpc).not.toHaveBeenCalled();
      expect(cookieJar.set).not.toHaveBeenCalled();
      expect(cookieJar.delete).not.toHaveBeenCalled();
    }
  );

  it.each(['short', 'fynfo_vault_no'])(
    'rejects a decrypted wrong canary without reinitializing or setting a cookie',
    async (plaintext) => {
      expect(plaintext.length === VAULT_CANARY.length).toBe(
        plaintext === 'fynfo_vault_no'
      );
      profileRow = {
        vault_check_v2: encryptPayload(plaintext, DEK),
        vault_version: 2,
      };
      const POST = await freshPost();
      const response = await POST(
        makeRequest({ derivedKey: DEK.toString('base64') })
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Incorrect PIN' });
      expect(securityRpc).toHaveBeenCalledWith('finish_vault_unlock', {
        p_user_id: USER_ID,
        p_attempt_id: ATTEMPT_ID,
        p_success: false,
      });
      expect(upsertSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
      expect(cookieJar.set).not.toHaveBeenCalled();
      expect(cookieJar.delete).not.toHaveBeenCalled();
    }
  );

  it.each(['correct', 'incorrect'] as const)(
    'fails closed when finalization fails after a %s canary',
    async (mode) => {
      profileRow = {
        vault_check_v2: encryptPayload(
          mode === 'correct' ? VAULT_CANARY : 'fynfo_vault_no',
          DEK
        ),
        vault_version: 2,
      };
      rpcRecord = { data: null, error: { code: 'private-finalization-error' } };
      const POST = await freshPost();
      const response = await POST(
        makeRequest({ derivedKey: DEK.toString('base64') })
      );
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'Internal Server Error' });
      expect(securityRpc).toHaveBeenCalledWith('finish_vault_unlock', {
        p_user_id: USER_ID,
        p_attempt_id: ATTEMPT_ID,
        p_success: mode === 'correct',
      });
      expect(upsertSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
      expect(cookieJar.set).not.toHaveBeenCalled();
      expect(cookieJar.delete).not.toHaveBeenCalled();
    }
  );
});
