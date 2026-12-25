export type TimelineEvent = {
  id: string;
  caller: string;
  eventType: 'plan' | 'sell_flag' | 'verdict' | 'decision';
  occurredAt: string;
  /** Opened plaintext, or null when the event could not be opened. */
  payload: string | null;
};
