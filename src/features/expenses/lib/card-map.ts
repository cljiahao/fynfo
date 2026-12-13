import { z } from 'zod';

export const CARD_MAP_BANKS = ['dbs', 'citibank', 'hsbc'] as const;
export type CardMapBank = (typeof CARD_MAP_BANKS)[number];

export const CARD_MAP_BANK_LABELS: Record<CardMapBank, string> = {
  dbs: 'DBS',
  citibank: 'Citibank',
  hsbc: 'HSBC',
};

export const CARD_MAP_MAX_ENTRIES = 50;

const text = z.string().trim().min(1).max(200);

export const cardMapEntrySchema = z.strictObject({
  walletCard: text,
  bank: z.enum(CARD_MAP_BANKS),
  cardLabel: text,
});

export const cardMapSchema = z
  .array(cardMapEntrySchema)
  .max(CARD_MAP_MAX_ENTRIES)
  .refine(
    (entries) =>
      new Set(entries.map((entry) => entry.walletCard.toLowerCase())).size ===
      entries.length,
    { message: 'Each Wallet card can map to one label' }
  );

export type CardMapEntry = z.infer<typeof cardMapEntrySchema>;

export function isCardMapBank(bank: string): bank is CardMapBank {
  return (CARD_MAP_BANKS as readonly string[]).includes(bank);
}

/** Distinct labels for one bank, in first-seen order. */
export function cardLabelsForBank(
  entries: readonly CardMapEntry[],
  bank: string
): string[] {
  if (!isCardMapBank(bank)) return [];
  return [
    ...new Set(
      entries.filter((entry) => entry.bank === bank).map((e) => e.cardLabel)
    ),
  ];
}

/**
 * The label that applies to an import: the user's choice when it is a label of
 * this bank, else the bank's only label, else none.
 */
export function resolveCardLabel(
  entries: readonly CardMapEntry[],
  bank: string,
  choice: string | null
): string | null {
  const labels = cardLabelsForBank(entries, bank);
  if (choice && labels.includes(choice)) return choice;
  return labels.length === 1 ? (labels[0] ?? null) : null;
}
