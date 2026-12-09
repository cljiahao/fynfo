import type { PositionedStatementText } from '../types';
import { ocrLinesToItems, type OcrLine } from './statement-ocr-items';

/** Rows sit about 37-39 pt apart, so a strip taller than one line but shorter
 * than two row spacings holds whole lines without pulling in a second row. */
export const OCR_SEAM_STRIP_POINTS = 40;
/** The "Page N of M" footer baseline is at 15 pt; clearing 30 pt keeps it and
 * its descenders out of the seam, where it would read as a content line. */
export const OCR_FOOTER_CLEARANCE_POINTS = 30;

export interface SeamLayout {
  /** Strip height in canvas pixels, rounded once so both halves match. */
  stripPx: number;
  clearancePx: number;
  seamHeightPx: number;
  /** Strip height and footer clearance in points, from the rounded pixels. */
  stripPoints: number;
  clearancePoints: number;
}

export function seamLayout(scale: number): SeamLayout {
  const stripPx = Math.round(OCR_SEAM_STRIP_POINTS * scale);
  const clearancePx = Math.round(OCR_FOOTER_CLEARANCE_POINTS * scale);
  return {
    stripPx,
    clearancePx,
    seamHeightPx: stripPx * 2,
    stripPoints: stripPx / scale,
    clearancePoints: clearancePx / scale,
  };
}

/** Small copies of the two strips, taken from the raw render before the page
 * canvas is preprocessed and released. */
export interface SeamStrips {
  top: HTMLCanvasElement;
  bottom: HTMLCanvasElement;
}

export function captureSeamStrips(
  canvas: HTMLCanvasElement,
  scale: number
): SeamStrips | undefined {
  if (!(canvas.height > 0) || typeof globalThis.document === 'undefined')
    return undefined;
  const layout = seamLayout(scale);
  const bottomSourceY = canvas.height - layout.clearancePx - layout.stripPx;
  if (layout.stripPx < 1 || bottomSourceY < layout.stripPx) return undefined;
  const crop = (sourceY: number) => {
    const strip = globalThis.document.createElement('canvas');
    strip.width = canvas.width;
    strip.height = layout.stripPx;
    strip
      .getContext('2d')
      ?.drawImage(
        canvas,
        0,
        sourceY,
        canvas.width,
        layout.stripPx,
        0,
        0,
        canvas.width,
        layout.stripPx
      );
    return strip;
  };
  return { top: crop(0), bottom: crop(bottomSourceY) };
}

/** The upper page's bottom strip stacked over the lower page's top strip. */
export function composeSeamCanvas(
  upper: SeamStrips,
  lower: SeamStrips
): HTMLCanvasElement {
  const seam = globalThis.document.createElement('canvas');
  seam.width = Math.max(upper.bottom.width, lower.top.width);
  seam.height = upper.bottom.height + lower.top.height;
  const context = seam.getContext('2d');
  if (context) {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, seam.width, seam.height);
    context.drawImage(upper.bottom, 0, 0);
    context.drawImage(lower.top, 0, upper.bottom.height);
  }
  return seam;
}

export function releaseStrips(strips: SeamStrips | undefined): void {
  if (!strips) return;
  strips.top.width = 0;
  strips.bottom.width = 0;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export interface SeamRemap {
  /** Items for the upper page's bottom strip, in that page's coordinates. */
  upper: PositionedStatementText[];
  /** Items for the lower page's top strip, in that page's coordinates. */
  lower: PositionedStatementText[];
}

/**
 * Maps seam OCR lines back onto their pages. A line that crosses the join is
 * one printed line the page break cut in two; it belongs to the lower page,
 * placed at that page's top so it sorts ahead of the page's other rows. Lines
 * touching the outer edges of the seam are dropped: the crop cut them, and the
 * original page read (which saw the whole line) is kept instead.
 */
export function remapSeamLines(
  lines: readonly OcrLine[],
  scale: number,
  layout: SeamLayout,
  lowerPageHeightPoints: number
): SeamRemap {
  const seamHeightPoints = layout.seamHeightPx / scale;
  const join = layout.stripPx;
  const result: SeamRemap = { upper: [], lower: [] };
  for (const line of lines) {
    const boxes = line.words.filter((word) =>
      Object.values(word.bbox).every(Number.isFinite)
    );
    if (!boxes.length) continue;
    const top = Math.min(...boxes.map((word) => word.bbox.y0));
    const bottom = median(boxes.map((word) => word.bbox.y1));
    const lowest = Math.max(...boxes.map((word) => word.bbox.y1));
    if (top <= 0 || lowest >= layout.seamHeightPx) continue;
    const items = ocrLinesToItems([line], scale, seamHeightPoints);
    if (top < join && bottom > join) {
      result.lower.push(
        ...items.map((item) => ({ ...item, y: lowerPageHeightPoints }))
      );
    } else if (bottom <= join) {
      result.upper.push(
        ...items.map((item) => ({
          ...item,
          y: item.y - layout.stripPoints + layout.clearancePoints,
        }))
      );
    } else {
      result.lower.push(
        ...items.map((item) => ({
          ...item,
          y: item.y + lowerPageHeightPoints - layout.stripPoints,
        }))
      );
    }
  }
  return result;
}

function byReadingOrder(
  a: PositionedStatementText,
  b: PositionedStatementText
): number {
  return b.y - a.y || a.x - b.x;
}

/** Swaps the original page reads inside the seam strips for the seam reads.
 * An original line only partly inside a strip is kept: the seam saw a cropped
 * copy of it, which the remap discards. */
export function mergeSeamItems(
  upperItems: readonly PositionedStatementText[],
  lowerItems: readonly PositionedStatementText[],
  remap: SeamRemap,
  layout: SeamLayout,
  lowerPageHeightPoints: number
): { upper: PositionedStatementText[]; lower: PositionedStatementText[] } {
  const lowEdge = layout.clearancePoints;
  const highEdge = layout.clearancePoints + layout.stripPoints;
  const lowerEdge = lowerPageHeightPoints - layout.stripPoints;
  return {
    upper: [
      ...upperItems.filter(
        (item) =>
          !(item.y >= lowEdge && item.y + (item.height ?? 0) <= highEdge)
      ),
      ...remap.upper,
    ].sort(byReadingOrder),
    lower: [
      ...lowerItems.filter((item) => item.y < lowerEdge),
      ...remap.lower,
    ].sort(byReadingOrder),
  };
}

export interface SeamPage {
  page: number;
  items: PositionedStatementText[];
  scale: number;
  heightPoints: number;
  strips: SeamStrips | undefined;
}

/** Re-reads the break between consecutive pages. Pages are pushed in order;
 * each push settles the previous page, whose final items come back. Pages that
 * are not adjacent (text pages between them) have no seam to read. */
export function createSeamStitcher(recognize: {
  (image: HTMLCanvasElement): Promise<OcrLine[]>;
}) {
  let previous: SeamPage | undefined;
  return {
    async push(
      current: SeamPage
    ): Promise<{ previous?: PositionedStatementText[] }> {
      const before = previous;
      previous = current;
      if (
        !before ||
        before.page + 1 !== current.page ||
        !before.strips ||
        !current.strips
      ) {
        releaseStrips(before?.strips);
        return { previous: before?.items };
      }
      const seam = composeSeamCanvas(before.strips, current.strips);
      try {
        const lines = await recognize(seam);
        const layout = seamLayout(before.scale);
        const remap = remapSeamLines(
          lines,
          before.scale,
          layout,
          current.heightPoints
        );
        const merged = mergeSeamItems(
          before.items,
          current.items,
          remap,
          layout,
          current.heightPoints
        );
        current.items = merged.lower;
        return { previous: merged.upper };
      } finally {
        seam.width = 0;
        releaseStrips(before.strips);
      }
    },
    /** The last pushed page, once no later page will settle it. */
    finish(): PositionedStatementText[] | undefined {
      releaseStrips(previous?.strips);
      const items = previous?.items;
      previous = undefined;
      return items;
    },
  };
}
