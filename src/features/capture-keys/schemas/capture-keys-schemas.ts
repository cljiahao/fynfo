import { z } from 'zod';

export const MAX_ACTIVE_CAPTURE_KEYS = 2;

export const revokeCaptureKeyInputSchema = z.object({
  keyId: z.uuid(),
  discardPending: z.boolean(),
});

export type RevokeCaptureKeyInput = z.infer<typeof revokeCaptureKeyInputSchema>;

export type CaptureKeySummary = {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
};

/** `reset` is true when the capture keypair failed its check and was replaced. */
export type CreateCaptureKeyResult =
  | { ok: true; keyId: string; secret: string; reset: boolean }
  | { ok: false; message: string; reset: boolean };

export type RevokeCaptureKeyResult =
  | { ok: true; discarded: number }
  | { ok: false; message: string };
