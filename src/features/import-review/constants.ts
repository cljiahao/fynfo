export const STATEMENT_BANKS = [
  { value: 'uob', label: 'UOB', identity: /\bUOB\b|UNITED OVERSEAS BANK/i },
  // Checked ahead of DBS: PayLah! statements also name DBS Bank Ltd.
  {
    value: 'paylah',
    label: 'DBS PayLah',
    identity: /PayLah!/i,
    // DBS card statements can mention PayLah! in a merchant line.
    exclude: /AMOUNT\s*\(S\$\)/i,
  },
  // The app export's logos are images, so OCR may never read "DBS" from them;
  // "DBS Points" is body text, and the title is what separates it from a card
  // e-statement.
  {
    value: 'dbs-app',
    label: 'DBS/POSB app history',
    identity: /^(?=[\s\S]*Transaction history)(?=[\s\S]*(?:\bDBS\b|\bPOSB\b))/i,
  },
  {
    value: 'dbs',
    label: 'DBS',
    identity: /\bDBS\b|\bPOSB\b/i,
    // PayLah! wallet statements name DBS but are not card statements.
    exclude:
      /STATEMENT DATE\s+MOBILE NUMBER\s+WALLET ACCOUNT|Total Balance Carried Forward/i,
  },
  { value: 'hsbc', label: 'HSBC', identity: /\bHSBC\b/i },
  { value: 'citibank', label: 'Citibank', identity: /\bCITI(?:BANK)?\b/i },
] as const;
export const IMPORT_OUTCOME_LABELS = {
  not_started: 'Not started',
  pending: 'Saving',
  confirmed: 'Confirmed saved',
  not_saved: 'Not saved',
  unconfirmed: 'Save unconfirmed',
  conflict: 'Saved record changed — review conflict',
} as const;
export const STATEMENT_CLASSIFICATIONS = [
  { value: 'expense', label: 'Expense' },
  { value: 'refund', label: 'Refund' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'card_repayment', label: 'Card repayment' },
  { value: 'other_credit', label: 'Other credit' },
  { value: 'unknown', label: 'Unknown' },
] as const;
export const STATEMENT_REVIEW_STATUS_LABELS = {
  candidate: 'Expense suggestion',
  unresolved: 'Needs review',
  excluded: 'Excluded from expenses',
} as const;
export const STATEMENT_LIMITS = {
  bytes: 10 * 1024 * 1024,
  pages: 100,
  characters: 2_000_000,
  textItems: 200_000,
  pixels: 4_000_000,
  deadlineMs: 45_000,
} as const;
/** Scanned statements need per-page recognition, so they get a longer budget
 * than text PDFs, which keep `STATEMENT_LIMITS.deadlineMs`. */
export const OCR_DEADLINE_MS = 120_000;
/** Fewer text items than this across the whole PDF means there is no usable
 * text layer, so the pages are read by OCR instead. */
export const OCR_MIN_TEXT_ITEMS = 5;
/** OCR rows below this confidence must be checked against the statement image
 * and confirmed one by one before they can be imported. */
export const OCR_CONFIDENCE_THRESHOLD = 80;
/** Render scale for OCR: about 300 dpi, before the pixel cap is applied. */
export const OCR_RENDER_SCALE = 300 / 72;

export type OcrPreprocess = 'none' | 'binarize' | 'grayscale-contrast';
export type OcrPageMode = 'auto' | 'single-column' | 'uniform-block' | 'sparse';
export interface OcrSettings {
  preprocess: OcrPreprocess;
  pageMode: OcrPageMode;
}
/** The import pipeline reads statements with these; the admin OCR dump can
 * override them to compare settings on a real statement. Black and white with a
 * single column read "SGD" labels and decimal points best on app statements. */
export const DEFAULT_OCR_SETTINGS: OcrSettings = {
  preprocess: 'binarize',
  pageMode: 'single-column',
};
export const STATEMENT_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
] as const;
export const STATEMENT_ROWS_PER_PAGE = 20;
export const IMPORT_STEPS = [
  { value: 'choose', label: 'Choose' },
  { value: 'review', label: 'Review' },
  { value: 'save', label: 'Save' },
  { value: 'done', label: 'Done' },
] as const;
export const DUPLICATE_RESOLUTIONS = [
  { value: 'keep', label: 'Save both' },
  { value: 'skip', label: "Don't save this row" },
  { value: 'amend', label: 'Edit this row' },
] as const;
// Full class strings so Tailwind can see them; above Fit the canvas keeps its
// aspect ratio and the container scrolls.
export const STATEMENT_ZOOM_LEVELS = [
  {
    value: 'fit',
    label: 'Fit',
    factor: 1,
    className: 'h-full w-full object-contain',
  },
  {
    value: '100',
    label: '100%',
    factor: 1,
    className: 'h-auto w-full max-w-none',
  },
  {
    value: '150',
    label: '150%',
    factor: 1.5,
    className: 'h-auto w-[150%] max-w-none',
  },
  {
    value: '200',
    label: '200%',
    factor: 2,
    className: 'h-auto w-[200%] max-w-none',
  },
  {
    value: '300',
    label: '300%',
    factor: 3,
    className: 'h-auto w-[300%] max-w-none',
  },
] as const;
export const IMPORT_ABOUT_TEXT =
  'Self expenses in SGD only. Selected purchases are saved in automatic groups. Each expense saves its Item / Brand and an optional description you write; the statement text is not stored. Duplicate warnings do not guarantee prevention across imports.';
export const STATEMENT_DUPLICATE_ISSUE =
  'Possible duplicate: compare the source rows.';
/** A line that fails a parser check shows that issue's own text instead. */
export const NEEDS_YOU_REASON_LABELS = {
  'not-purchase': 'Not sure this is a purchase',
  scanned: 'Scanned line, please compare',
  duplicate: 'Possible duplicate',
  'rule-conflict': 'Two rules disagree',
  'new-merchant': 'New merchant',
  'mixed-history': 'Mixed past categories',
} as const;

const lines = (count: number) => `${count} line${count === 1 ? '' : 's'}`;

export const IMPORT_REVIEW_COPY = {
  needsYou: 'Needs you',
  ready: 'Ready',
  notTicked: (count: number | string) => `${count} not ticked`,
  nothingNeedsALook: 'Nothing needs a look',
  chooseCategory: 'Choose category',
  checking: 'Checking against your saved expenses…',
  checkingStatus: 'Save is ready once the check finishes.',
  checkFailed:
    'Lines could not be checked against your past expenses, so every line is shown.',
  totalMatches: "Matches the bank's total",
  totalDiffers: (amount: string) =>
    `Differs from the bank's total by SGD ${amount}`,
  totalMissing: 'This statement has no total to check',
  textMismatch:
    'No line is ticked for you. Compare the lines with the statement.',
  scannedMismatch: 'Select all is off; compare each row with the statement.',
  notImported: (count: number) =>
    `${lines(count)} still need${count === 1 ? 's' : ''} you and will not be imported`,
  wereNotImported: (count: number) =>
    `${lines(count)} still need${count === 1 ? 's' : ''} you and ${count === 1 ? 'was' : 'were'} not imported.`,
  leftOut: (count: number) =>
    `${lines(count)} ready to save did not fit in this batch. Save these first, then tick the rest.`,
  decideFirst: 'Choose a category above, or open a line to tick it.',
  groupDecided: (category: string, count: number) =>
    `${category} set for ${lines(count)}, now ready.`,
  counts: (needs: number, ready: number) =>
    `${lines(needs)} need you, ${lines(ready)} ready.`,
  lineCount: lines,
} as const;
