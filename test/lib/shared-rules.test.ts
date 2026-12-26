import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Each data rule, the text a copy of it carries, and the module that owns it. */
const RULES = [
  {
    name: 'cents from an amount (toCents, lib/money)',
    pattern: /\bfunction toCents\b|\bconst toCents\s*=/,
    home: 'lib/money.ts',
  },
  {
    name: 'commas in amount text (amountFromText, lib/amount-text)',
    pattern: /replaceAll\(\s*(['"]),\1\s*,\s*(['"])\2\s*\)|replace\(\s*\/,\/g/,
    home: 'lib/amount-text.ts',
  },
  {
    name: 'the Singapore calendar (singaporeToday, lib/dates)',
    pattern: /timeZone:\s*(['"])Asia\/Singapore\1/,
    home: 'lib/dates.ts',
  },
  {
    name: 'the device calendar (localToday, lib/dates)',
    pattern: /\bformat\(\s*new Date\(\),\s*['"`]yyyy-/,
    home: 'lib/dates.ts',
  },
  {
    name: 'the stored date pattern (ISO_DATE, lib/dates)',
    pattern: /\\d\{4\}-\\d\{2\}-\\d\{2\}\(T\.\*\)\?/,
    home: 'lib/dates.ts',
  },
];

const ALLOWED = [
  {
    file: 'features/import-review/lib/statement-parser.ts',
    rule: 'commas in amount text (amountFromText, lib/amount-text)',
    reason: 'keeps the figure as text, so there is no number to read',
  },
];

const SOURCE_ROOT = path.resolve(__dirname, '../../src');

const sources = readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file))
  .map((file) => ({
    file: file.replaceAll('\\', '/'),
    text: readFileSync(path.join(SOURCE_ROOT, file), 'utf8'),
  }));

const matches = RULES.flatMap((rule) =>
  sources
    .filter(({ file, text }) => file !== rule.home && rule.pattern.test(text))
    .map(({ file }) => ({ file, rule: rule.name }))
);

const isAllowed = (match: { file: string; rule: string }) =>
  ALLOWED.some(
    (entry) => entry.file === match.file && entry.rule === match.rule
  );

describe('shared data rules', () => {
  it('are written only in their home modules', () => {
    expect(matches.filter((match) => !isAllowed(match))).toEqual([]);
  });

  it('allow no exception that has gone', () => {
    const gone = ALLOWED.filter(
      (entry) =>
        !matches.some(
          (match) => match.file === entry.file && match.rule === entry.rule
        )
    );
    expect(gone).toEqual([]);
  });
});
