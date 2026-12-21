export type DeltaKind = 'income' | 'assets' | 'spending';
export type DeltaTone = 'gain' | 'loss' | 'neutral';

/**
 * Spending rising is bad news while income and assets rising is good news, so
 * the tone follows meaning, not sign. Masked amounts must not leak direction
 * through color, so they are always neutral.
 */
export function deltaTone(
  kind: DeltaKind,
  value: number,
  masked: boolean
): DeltaTone {
  if (masked || value === 0 || Number.isNaN(value)) return 'neutral';
  const up = value > 0;
  if (kind === 'spending') return up ? 'loss' : 'gain';
  return up ? 'gain' : 'loss';
}

export function deltaArrow(value: number, masked: boolean): string {
  if (masked || value === 0 || Number.isNaN(value)) return '';
  return value > 0 ? '▲' : '▼';
}

export const DELTA_TONE_CLASS: Record<DeltaTone, string> = {
  gain: 'text-gain',
  loss: 'text-loss',
  neutral: 'text-muted-foreground',
};
