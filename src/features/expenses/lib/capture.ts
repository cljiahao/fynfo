import { z } from 'zod';

export const expenseCaptureMarkerSchema = z.strictObject({
  v: z.literal(1),
  card: z.string().min(1).max(200),
  at: z.iso.datetime({ offset: true }),
  sgd: z.boolean(),
});

export type ExpenseCaptureMarker = z.infer<typeof expenseCaptureMarkerSchema>;
