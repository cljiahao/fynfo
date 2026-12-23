import { AUTH_CACHE_HEADERS } from '@/lib/constants/auth';
import { getSupabaseEnv } from '@/lib/constants/env';
import { API_ROUTES, PAGE_ROUTES } from '@/lib/constants/routes';
import { buildCsp, generateNonce } from '@/lib/csp';
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = new Set<string>([
  PAGE_ROUTES.HOME,
  PAGE_ROUTES.LOGIN,
  PAGE_ROUTES.AUTH_CALLBACK,
]);
const PUBLIC_API_PATHS = new Set<string>([
  API_ROUTES.HEALTH,
  API_ROUTES.TRACK,
  `${API_ROUTES.VAULT}/lock`,
]);

function isApiRoute(pathname: string): boolean {
  return pathname.startsWith('/api/');
}

// Machine callers authenticate with a signed request, never a session; the route guard owns auth,
// so the proxy must neither redirect them nor touch session cookies.
function isInvestApiRoute(pathname: string): boolean {
  return pathname.startsWith('/api/v1/');
}

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname) || PUBLIC_API_PATHS.has(pathname);
}

/**
 * A Next.js server action (POST carrying the `next-action` header). These
 * self-validate auth via `requireActionContext`/`requireDbContext` and rotate
 * the session cookie through their own Supabase client, so the proxy's
 * `getUser()` pass on them is a redundant auth round-trip. Fails secure: any
 * request this does not positively classify still gets the full proxy pass.
 */
export function isServerActionRequest(
  method: string,
  headers: Headers
): boolean {
  return method === 'POST' && headers.has('next-action');
}

export async function proxy(req: NextRequest) {
  const response = await handle(req);
  const csp = req.headers.get('content-security-policy');
  if (csp) response.headers.set('Content-Security-Policy', csp);
  return response;
}

async function handle(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (!isApiRoute(pathname)) {
    const nonce = generateNonce();
    req.headers.set('x-nonce', nonce);
    req.headers.set(
      'content-security-policy',
      buildCsp(
        nonce,
        getSupabaseEnv().url,
        process.env.NODE_ENV === 'development'
      )
    );
  }
  if (
    PUBLIC_API_PATHS.has(pathname) ||
    isInvestApiRoute(pathname) ||
    // Authenticated by a capture key, never a session. Exact match: nothing below it is open.
    pathname === API_ROUTES.CAPTURE
  ) {
    return NextResponse.next({ request: req });
  }
  // Skip the redundant auth/refresh pass on self-guarded server actions.
  if (!isApiRoute(pathname) && isServerActionRequest(req.method, req.headers)) {
    return NextResponse.next({ request: req });
  }

  let supabaseResponse = NextResponse.next({
    request: req,
  });

  const { url, key } = getSupabaseEnv();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return req.cookies.getAll();
      },
      setAll(cookiesToSet, headers = {}) {
        cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
        supabaseResponse = NextResponse.next({
          request: req,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
        const cacheHeaders = new Headers(headers);
        for (const name of Object.keys(AUTH_CACHE_HEADERS)) {
          const value = cacheHeaders.get(name);
          if (value) supabaseResponse.headers.set(name, value);
        }
      },
    },
  });

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  const isAuthenticated = !authError && !!user;

  function withSessionCookies(response: NextResponse) {
    // Redirects and denied requests must carry Supabase's refresh or expiry.
    for (const cookie of supabaseResponse.cookies.getAll()) {
      response.cookies.set(cookie);
    }
    for (const name of Object.keys(AUTH_CACHE_HEADERS)) {
      const value = supabaseResponse.headers.get(name);
      if (value) response.headers.set(name, value);
    }
    return response;
  }

  if (!isAuthenticated && !isPublicRoute(pathname)) {
    if (isApiRoute(pathname)) {
      return withSessionCookies(new NextResponse(null, { status: 401 }));
    }
    return withSessionCookies(
      NextResponse.redirect(new URL(PAGE_ROUTES.LOGIN, req.url))
    );
  }

  // Prevent logged-in users from hitting the login page
  if (isAuthenticated && pathname === PAGE_ROUTES.LOGIN) {
    return withSessionCookies(
      NextResponse.redirect(new URL(PAGE_ROUTES.DASHBOARD, req.url))
    );
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|ico|webp)$).*)',
  ],
};
