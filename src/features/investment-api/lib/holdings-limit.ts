// Worst-case payload (20-char tickers, long floats) must seal to <= 8192 chars, the
// invest_summaries.sealed CHECK, so holdings can never block the surplus publish.
export const MAX_HOLDINGS = 50;
