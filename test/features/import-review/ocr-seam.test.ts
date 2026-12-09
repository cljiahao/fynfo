import {
  mergeSeamItems,
  OCR_FOOTER_CLEARANCE_POINTS,
  OCR_SEAM_STRIP_POINTS,
  remapSeamLines,
  seamLayout,
} from '@/features/import-review/lib/ocr-seam';
import { ocrStatementPages } from '@/features/import-review/lib/statement-ocr';
import type { PositionedStatementText } from '@/features/import-review/types';
import { expect, it, vi } from 'vitest';

const SCALE = 2;
const PAGE_HEIGHT = 800;
const layout = seamLayout(SCALE);

const line = (text: string, y0: number, y1: number, x0 = 50) => ({
  words: [
    {
      text,
      confidence: 90,
      bbox: { x0, y0, x1: x0 + 100, y1 },
    },
  ],
});

const item = (
  text: string,
  y: number,
  height = 10
): PositionedStatementText => ({ text, x: 50, y, height, confidence: 90 });

it('sizes the strips from the named point constants at the render scale', () => {
  expect(layout.stripPx).toBe(OCR_SEAM_STRIP_POINTS * SCALE);
  expect(layout.seamHeightPx).toBe(layout.stripPx * 2);
  expect(layout.clearancePx).toBe(OCR_FOOTER_CLEARANCE_POINTS * SCALE);
  expect(layout.stripPoints).toBe(OCR_SEAM_STRIP_POINTS);
});

it('maps lines in each half back to their page with the right y', () => {
  // Seam is 160 px tall: the upper half (0-80 px) is page N from 70 down to 30 pt.
  const remap = remapSeamLines(
    [line('UPPER', 20, 40), line('LOWER', 100, 120)],
    SCALE,
    layout,
    PAGE_HEIGHT
  );
  // Baseline (160 - 40) / 2 = 60 pt in the seam -> 60 - 40 + 30 on the page.
  expect(remap.upper.map((entry) => [entry.text, entry.y])).toEqual([
    ['UPPER', 50],
  ]);
  // Baseline (160 - 120) / 2 = 20 pt in the seam -> 20 + 800 - 40.
  expect(remap.lower.map((entry) => [entry.text, entry.y])).toEqual([
    ['LOWER', 780],
  ]);
});

it('puts a line straddling the join at the top of the lower page', () => {
  const remap = remapSeamLines(
    [line('Thu, 12 Sep 2026', 60, 100)],
    SCALE,
    layout,
    PAGE_HEIGHT
  );
  expect(remap.upper).toEqual([]);
  expect(remap.lower).toHaveLength(1);
  expect(remap.lower[0].y).toBe(PAGE_HEIGHT);
});

it('drops seam lines the crop cut at the outer edges', () => {
  const remap = remapSeamLines(
    [line('CUT TOP', 0, 14), line('CUT BOTTOM', 140, 160)],
    SCALE,
    layout,
    PAGE_HEIGHT
  );
  expect(remap).toEqual({ upper: [], lower: [] });
});

it('replaces strip lines, keeps the footer, and sorts the header ahead of the next row, dropping the cut junk', () => {
  const remap = remapSeamLines(
    [
      line('LAST', 20, 40),
      line('Thu, 12 Sep 2026', 60, 100),
      line('ROW', 110, 130),
    ],
    SCALE,
    layout,
    PAGE_HEIGHT
  );
  const upper = [
    item('EARLIER', 400),
    item('junk', 43.3),
    item('Page 2 of 3', 15),
  ];
  const lower = [item('garbage', 839.1), item('DEEP', 500)];
  const merged = mergeSeamItems(upper, lower, remap, layout, PAGE_HEIGHT);
  expect(merged.upper.map((entry) => entry.text)).toEqual([
    'EARLIER',
    'LAST',
    'Page 2 of 3',
  ]);
  expect(merged.lower.map((entry) => entry.text)).toEqual([
    'Thu, 12 Sep 2026',
    'ROW',
    'DEEP',
  ]);
});

it('has no seam to read for a single page', async () => {
  const recognize = vi.fn(async () => [line('A', 20, 40)]);
  const canvas = { width: 100, height: 1600 } as HTMLCanvasElement;
  const pages = await ocrStatementPages({
    pageNumbers: [1],
    renderPage: async () => ({
      canvas,
      scale: SCALE,
      heightPoints: PAGE_HEIGHT,
    }),
    recognizer: { recognize, terminate: vi.fn() },
    isActive: () => true,
  });
  expect(recognize).toHaveBeenCalledTimes(1);
  expect(pages).toHaveLength(1);
});
