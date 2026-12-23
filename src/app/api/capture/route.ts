import {
  authenticateCaptureKey,
  ingestCapture,
} from '@/integrations/services/capture-rpc';
import { consumeRateLimit } from '@/integrations/services/security-rpc';
import {
  bearerCaptureKey,
  CAPTURE_BODY_MAX_BYTES,
  captureBodySchema,
  captureDedupeTag,
  hashCaptureKey,
  readCappedText,
  sealCapturePayload,
  toCapturePayload,
} from '@/lib/capture-ingest';
import { logger } from '@/lib/logger';
import { clientRateKey } from '@/lib/rate-limit';
import { rejectUnsafeRequest } from '@/lib/request-guard';
import { withLogging } from '@/lib/utils/with-logging';
import { NextResponse } from 'next/server';

const IP_MAX_PER_MINUTE = 30;
const KEY_MAX_PER_MINUTE = 20;
const KEY_MAX_PER_DAY = 200;
const MINUTE_SECONDS = 60;
const DAY_SECONDS = 86_400;

// Bodies are opaque (constitution §2.2 capture carve-out): failures differ only by status.
function reply(status: number): NextResponse {
  return NextResponse.json(
    { result: status === 200 ? 'ok' : 'error' },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function ingest(req: Request): Promise<number> {
  const rejected = rejectUnsafeRequest(req, {
    json: true,
    maxBodyBytes: CAPTURE_BODY_MAX_BYTES,
  });
  if (rejected) return rejected.status;

  const ipAllowed = await consumeRateLimit(
    `capture:ip:${clientRateKey(req)}`,
    IP_MAX_PER_MINUTE,
    MINUTE_SECONDS
  );
  if (!ipAllowed) return 429;

  const key = bearerCaptureKey(req.headers.get('authorization'));
  if (!key) return 401;
  const authenticated = await authenticateCaptureKey(hashCaptureKey(key));
  if (!authenticated) return 401;
  const { keyId, publicKey } = authenticated;

  const keyAllowed =
    (await consumeRateLimit(
      `capture:key-minute:${keyId}`,
      KEY_MAX_PER_MINUTE,
      MINUTE_SECONDS
    )) &&
    (await consumeRateLimit(
      `capture:key-day:${keyId}`,
      KEY_MAX_PER_DAY,
      DAY_SECONDS
    ));
  if (!keyAllowed) return 429;

  const text = await readCappedText(req, CAPTURE_BODY_MAX_BYTES);
  if (text === null) return 413;
  const body = captureBodySchema.safeParse(parseJson(text));
  if (!body.success) return 400;

  const payload = toCapturePayload(body.data);
  const sealed = sealCapturePayload(publicKey, payload);
  if (!sealed) return 400;
  const outcome = await ingestCapture({
    keyId,
    dedupeTag: captureDedupeTag(key, payload),
    sealed,
  });
  if (outcome === 'revoked') return 401;
  return outcome === 'full' ? 429 : 200;
}

export const POST = withLogging('api.capture', async (req: Request) => {
  try {
    return reply(await ingest(req));
  } catch {
    // Limiter, lookup, seal and insert failures all fail closed; the error may quote input.
    logger.error({ code: 'CAPTURE_UNAVAILABLE' }, 'capture ingest failed');
    return reply(503);
  }
});
