import {
  consumeRateLimit,
  finishVaultUnlock,
  initializeVault,
  reserveVaultUnlock,
  resetVault,
} from '@/integrations/services/security-rpc';
import { createSupabaseServerClient } from '@/integrations/services/supabase';
import { sealCookie } from '@/lib/cookie-seal';
import { encryptPayload } from '@/lib/crypto';
import { AppError, handleApiError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { readBoundedJson, rejectUnsafeRequest } from '@/lib/request-guard';
import { withLogging } from '@/lib/utils/with-logging';
import { canaryOpens, VAULT_CANARY } from '@/lib/vault-canary';
import {
  VAULT_COOKIE_BASE_OPTS,
  VAULT_COOKIE_MAX_AGE,
  VAULT_DEK_COOKIE,
} from '@/lib/vault-cookie';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';

const VAULT_BODY_MAX_BYTES = 2048;
// A forgotten PIN must stay recoverable, so reset requires a fresh sign-in
// instead of the PIN: a stolen long-lived session cannot wipe the vault.
const RESET_MAX_SESSION_AGE_MS = 10 * 60 * 1000;
const RESET_MAX_PER_WINDOW = 3;
const RESET_WINDOW_SECONDS = 15 * 60;

const base64Dek = z
  .string()
  .length(44)
  .refine(
    (v) => {
      try {
        const decoded = Buffer.from(v, 'base64');
        return decoded.length === 32 && decoded.toString('base64') === v;
      } catch {
        return false;
      }
    },
    { message: 'derived key must be base64-encoded 32-byte value' }
  );

const VaultUnlockSchema = z.object({
  derivedKey: base64Dek,
});

const COOKIE_OPTS = {
  ...VAULT_COOKIE_BASE_OPTS,
  maxAge: VAULT_COOKIE_MAX_AGE,
};

const TOO_MANY = { error: 'Too many attempts. Try again later.' };

export const GET = withLogging('api.vault.status', async () => {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      throw new AppError('UNAUTHORIZED', 'Unauthorized');
    }
    const { data: profile, error } = await supabase
      .from('users_profile')
      .select('vault_check_v2')
      .eq('id', user.id)
      .maybeSingle();
    if (error) {
      logger.error({ code: error.code }, 'failed to read vault status');
      throw new AppError('INTERNAL', 'Vault unavailable');
    }
    return NextResponse.json(
      { initialized: Boolean(profile?.vault_check_v2) },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    const response = handleApiError('api.vault.status', error);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
});

export const DELETE = withLogging('api.vault.reset', async (req: Request) => {
  const rejected = rejectUnsafeRequest(req);
  if (rejected) return rejected;
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      throw new AppError('UNAUTHORIZED', 'Unauthorized');
    }

    const age = Date.now() - Date.parse(user.last_sign_in_at ?? '');
    if (!Number.isFinite(age) || age < 0 || age > RESET_MAX_SESSION_AGE_MS) {
      throw new AppError(
        'REAUTH_REQUIRED',
        'Please sign in again to reset your vault'
      );
    }

    let allowed: boolean;
    try {
      allowed = await consumeRateLimit(
        `vault_reset:${user.id}`,
        RESET_MAX_PER_WINDOW,
        RESET_WINDOW_SECONDS
      );
    } catch {
      logger.error('vault reset rate limiter unavailable');
      throw new AppError('INTERNAL', 'Failed to reset vault');
    }
    if (!allowed) {
      throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.');
    }

    try {
      await resetVault(user.id);
    } catch {
      logger.error('failed to reset vault');
      throw new AppError('INTERNAL', 'Failed to reset vault');
    }

    const cookieStore = await cookies();
    cookieStore.delete(VAULT_DEK_COOKIE);

    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError('api.vault.reset', error);
  }
});

export const POST = withLogging('api.vault.unlock', async (req: Request) => {
  const rejected = rejectUnsafeRequest(req, {
    json: true,
    maxBodyBytes: VAULT_BODY_MAX_BYTES,
  });
  if (rejected) return rejected;
  try {
    const [supabase, raw] = await Promise.all([
      createSupabaseServerClient(),
      readBoundedJson(req, VAULT_BODY_MAX_BYTES),
    ]);

    const parsed = VaultUnlockSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request', issues: z.flattenError(parsed.error) },
        { status: 400 }
      );
    }

    const dek = Buffer.from(parsed.data.derivedKey, 'base64');

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      throw new AppError('UNAUTHORIZED', 'Unauthorized');
    }

    // Reserve before verification so concurrent guesses share the same budget.
    const [{ data: profile, error: profileError }, attemptId] =
      await Promise.all([
        supabase
          .from('users_profile')
          .select('vault_check_v2')
          .eq('id', user.id)
          .maybeSingle(),
        reserveVaultUnlock(user.id),
      ]);

    // Fail closed: a read error must never fall through to first-unlock, which
    // would re-init the vault with a fresh canary and orphan existing data.
    if (profileError) {
      logger.error({ code: profileError.code }, 'failed to read vault profile');
      throw new AppError('INTERNAL', 'Vault unavailable');
    }

    if (!attemptId) return NextResponse.json(TOO_MANY, { status: 429 });

    let canary = profile?.vault_check_v2;
    if (!canary) {
      try {
        canary = await initializeVault(
          user.id,
          user.email ?? '',
          encryptPayload(VAULT_CANARY, dek)
        );
      } catch {
        logger.error('failed to initialize vault');
        throw new AppError('INTERNAL', 'Failed to initialize vault');
      }
    }

    if (!canaryOpens(canary, dek)) {
      const nowLocked = await finishVaultUnlock(user.id, attemptId, false);
      return nowLocked
        ? NextResponse.json(TOO_MANY, { status: 429 })
        : NextResponse.json({ error: 'Incorrect PIN' }, { status: 401 });
    }

    await finishVaultUnlock(user.id, attemptId, true);
    const cookieStore = await cookies();
    cookieStore.set(
      VAULT_DEK_COOKIE,
      sealCookie(dek.toString('base64'), user.id, 'vault-dek'),
      COOKIE_OPTS
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError('api.vault.unlock', error);
  }
});
