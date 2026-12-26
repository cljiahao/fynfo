import 'server-only';

import {
  captureAmountTextSchema,
  captureAtSchema,
  captureCurrencyOf,
  captureCurrencySchema,
  captureMerchantSchema,
} from '@/lib/capture-fields';
import { seal } from '@/lib/sealed-box';
import crypto from 'node:crypto';
import { z } from 'zod';

export const CAPTURE_BODY_MAX_BYTES = 2048;
/** Every payload is this long, so the ciphertext length says nothing about the merchant. */
export const CAPTURE_PAYLOAD_BYTES = 1536;

const BEARER_PATTERN = /^Bearer (fynfo_cap_[A-Za-z0-9_-]{43})$/i;
const SINGAPORE_OFFSET_MS = 8 * 60 * 60 * 1000;

export const captureBodySchema = z.strictObject({
  amt: captureAmountTextSchema,
  cur: captureCurrencySchema,
  merchant: captureMerchantSchema,
  at: captureAtSchema,
  // Kept raw: the expenses feature resolves it at filing.
  cat: z.string().max(64).optional(),
});

export type CaptureBody = z.output<typeof captureBodySchema>;

/** What an inbox row's sealed box holds, as JSON padded with trailing spaces. */
export const capturePayloadSchema = z.strictObject({
  v: z.literal(1),
  amountCents: z.number().int().positive(),
  cur: z.string().regex(/^[A-Z]{3}$/),
  merchant: z.string().min(1).max(256),
  at: z.iso.datetime({ offset: true }),
  cat: z.string().max(64).optional(),
});

export type CapturePayload = z.output<typeof capturePayloadSchema>;

export function bearerCaptureKey(header: string | null): string | null {
  return BEARER_PATTERN.exec(header ?? '')?.[1] ?? null;
}

export function hashCaptureKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

// The runtime's zone is UTC in production, which would date early-morning taps to the day before.
function singaporeTimestamp(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + SINGAPORE_OFFSET_MS);
  return `${shifted.toISOString().slice(0, 19)}+08:00`;
}

export function toCapturePayload(body: CaptureBody): CapturePayload {
  return {
    v: 1,
    amountCents: body.amt.cents,
    cur: captureCurrencyOf(body.amt.currency, body.cur),
    merchant: body.merchant,
    at: body.at ?? singaporeTimestamp(),
    ...(body.cat === undefined ? {} : { cat: body.cat }),
  };
}

/** Keyed by the capture key, so the stored tag cannot be used to guess a tap. */
export function captureDedupeTag(key: string, payload: CapturePayload): string {
  const fields = [
    payload.amountCents,
    payload.cur,
    payload.merchant.toLowerCase(),
    Math.floor(Date.parse(payload.at) / 60_000),
  ];
  return crypto
    .createHmac('sha256', key)
    .update(JSON.stringify(fields))
    .digest('hex');
}

/** Null when the JSON cannot fit, which takes a merchant full of control characters. */
export function sealCapturePayload(
  publicKey: string,
  payload: CapturePayload
): string | null {
  const json = Buffer.from(JSON.stringify(payload), 'utf8');
  if (json.length > CAPTURE_PAYLOAD_BYTES) return null;
  const padded = Buffer.alloc(CAPTURE_PAYLOAD_BYTES, ' ');
  json.copy(padded);
  return seal(Buffer.from(publicKey, 'base64'), padded);
}

/** Stops reading past the cap, whatever `content-length` claimed. */
export async function readCappedText(
  req: Request,
  maxBytes: number
): Promise<string | null> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
