import { proxy } from '@/proxy';
import type { CookieOptions } from '@supabase/ssr';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, createClient } = vi.hoisted(() => ({
  getUser: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock('@/lib/constants/env', () => ({
  getSupabaseEnv: () => ({ url: 'https://fixture.example', key: 'fixture' }),
}));
vi.mock('@supabase/ssr', () => ({ createServerClient: createClient }));

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: null } });
  createClient.mockReturnValue({ auth: { getUser } });
});

describe('proxy boundaries', () => {
  it.each([
    ['/dashboard', { id: 'fixture-user' }],
    ['/login', { id: 'fixture-user' }],
    ['/dashboard', null],
    ['/api/vault', null],
  ])(
    'preserves only supplied session cache headers for %s',
    async (path, user) => {
      createClient.mockImplementation(
        (
          _url,
          _key,
          options: {
            cookies: {
              setAll: (cookies: [], headers: Record<string, string>) => void;
            };
          }
        ) => ({
          auth: {
            getUser: async () => {
              options.cookies.setAll([], {
                'Cache-Control':
                  'private, no-cache, no-store, must-revalidate, max-age=0',
                Expires: '0',
                Pragma: 'no-cache',
                'X-Unrelated': 'ignored',
              });
              return { data: { user }, error: null };
            },
          },
        })
      );
      const response = await proxy(
        new NextRequest(`https://fynfo.example${path}`)
      );
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(response.headers.get('expires')).toBe('0');
      expect(response.headers.get('pragma')).toBe('no-cache');
      expect(response.headers.get('x-unrelated')).toBeNull();
    }
  );

  it.each([
    ['/login', { id: 'fixture-user' }, 307, 'https://fynfo.example/dashboard'],
    ['/dashboard/assets', null, 307, 'https://fynfo.example/login'],
    ['/api/vault', null, 401, null],
  ])(
    'preserves refreshed cookies for %s',
    async (path, user, status, location) => {
      createClient.mockImplementation(
        (
          _url,
          _key,
          options: {
            cookies: {
              setAll: (
                cookies: {
                  name: string;
                  value: string;
                  options: CookieOptions;
                }[]
              ) => void;
            };
          }
        ) => ({
          auth: {
            getUser: async () => {
              options.cookies.setAll([
                {
                  name: 'fixture-session',
                  value: 'refreshed',
                  options: {
                    httpOnly: true,
                    secure: true,
                    sameSite: 'lax',
                    path: '/',
                    maxAge: 120,
                  },
                },
              ]);
              return { data: { user }, error: null };
            },
          },
        })
      );
      const response = await proxy(
        new NextRequest(`https://fynfo.example${path}`)
      );
      expect(response.status).toBe(status);
      expect(response.headers.get('location')).toBe(location);
      expect(response.headers.get('set-cookie')).toContain(
        'fixture-session=refreshed'
      );
      expect(response.headers.get('set-cookie')).toContain('HttpOnly');
      expect(response.headers.get('set-cookie')).toContain('Secure');
      expect(response.headers.get('set-cookie')).toContain('Max-Age=120');
    }
  );

  it('does not accept a user returned alongside an authentication error', async () => {
    getUser.mockResolvedValue({
      data: { user: { id: 'fixture-user' } },
      error: { message: 'fixture auth failure' },
    });
    const response = await proxy(
      new NextRequest('https://fynfo.example/dashboard/assets')
    );
    expect(response.headers.get('location')).toBe(
      'https://fynfo.example/login'
    );
  });
  it('allows key-cookie teardown without an authentication dependency', async () => {
    const response = await proxy(
      new NextRequest('https://fynfo.example/api/vault/lock', {
        method: 'POST',
      })
    );
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(createClient).not.toHaveBeenCalled();
    const other = await proxy(
      new NextRequest('https://fynfo.example/api/vault/lock-private', {
        method: 'POST',
      })
    );
    expect(other.status).toBe(401);
  });
  it('allows anonymous telemetry without an authentication round-trip', async () => {
    const response = await proxy(
      new NextRequest('https://fynfo.example/api/track', { method: 'POST' })
    );
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(getUser).not.toHaveBeenCalled();
  });

  it('allows health checks without depending on Supabase', async () => {
    await proxy(new NextRequest('https://fynfo.example/api/health'));
    expect(createClient).not.toHaveBeenCalled();
  });

  it('does not extend public access to similarly prefixed endpoints', async () => {
    const response = await proxy(
      new NextRequest('https://fynfo.example/api/health-private')
    );
    expect(response.status).toBe(401);
  });

  it('does not skip API authentication for a forged action header', async () => {
    const response = await proxy(
      new NextRequest('https://fynfo.example/api/vault', {
        method: 'POST',
        headers: { 'next-action': 'fixture' },
      })
    );
    expect(response.status).toBe(401);
    expect(getUser).toHaveBeenCalledOnce();
  });

  it('redirects anonymous dashboard navigation to login', async () => {
    const response = await proxy(
      new NextRequest('https://fynfo.example/dashboard')
    );
    expect(response.headers.get('location')).toBe(
      'https://fynfo.example/login'
    );
  });
});

describe('proxy CSP', () => {
  it.each(['/', '/login', '/dashboard'])(
    'sets a nonce CSP on page %s',
    async (path) => {
      const response = await proxy(
        new NextRequest(`https://fynfo.example${path}`)
      );
      const csp = response.headers.get('content-security-policy') ?? '';
      expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
      expect(csp).toContain("connect-src 'self' https://fixture.example");
    }
  );

  it('uses a fresh nonce for each request', async () => {
    const nonce = async () =>
      (
        (
          await proxy(new NextRequest('https://fynfo.example/login'))
        ).headers.get('content-security-policy') ?? ''
      ).match(/'nonce-([^']+)'/)?.[1];
    expect(await nonce()).not.toBe(await nonce());
  });

  it('does not add a page CSP to API responses', async () => {
    const response = await proxy(
      new NextRequest('https://fynfo.example/api/health')
    );
    expect(response.headers.get('content-security-policy')).toBeNull();
  });
});

describe('capture ingest bypass', () => {
  it('passes a cookie-less POST to the exact path without a session lookup', async () => {
    const response = await proxy(
      new NextRequest('https://fynfo.example/api/capture', { method: 'POST' })
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each([
    '/api/capture/',
    '/api/capture/keys',
    '/api/captured',
    '/api/capture-inbox',
  ])('keeps %s behind the session check', async (path) => {
    const response = await proxy(
      new NextRequest(`https://fynfo.example${path}`, { method: 'POST' })
    );
    expect(response.status).toBe(401);
  });
});
