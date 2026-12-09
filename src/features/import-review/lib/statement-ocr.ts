import { DEFAULT_OCR_SETTINGS, type OcrSettings } from '../constants';
import type { PositionedStatementText } from '../types';
import { preprocessCanvas } from './ocr-image';
import { captureSeamStrips, createSeamStitcher } from './ocr-seam';
import { ocrLinesToItems, type OcrLine } from './statement-ocr-items';

/** Same-origin copy made by `scripts/copy-ocr-assets.mjs`; nothing is fetched
 * from a CDN, so statement pixels and text never leave the browser. */
export const OCR_RESOURCE_ROOT = '/ocr/7.0.0/';

export interface OcrRecognizer {
  recognize(image: HTMLCanvasElement): Promise<OcrLine[]>;
  terminate(): Promise<void>;
}

export interface OcrPageImage {
  canvas: HTMLCanvasElement;
  /** Canvas pixels per PDF point. */
  scale: number;
  heightPoints: number;
}

export interface OcrStatementPagesOptions {
  /** 1-based pages to read, in order; text pages are left alone. */
  pageNumbers: readonly number[];
  renderPage(page: number): Promise<OcrPageImage>;
  /** Injected so tests never load the engine. */
  recognizer: OcrRecognizer;
  isActive(): boolean;
  onProgress?(page: number, total: number): void;
  /** Items and characters OCR may add, the share of the text limits that the
   * text layer has not used; exceeding it fails like an oversized text PDF. */
  budget?: { items: number; characters: number };
}

/** Pages run one at a time: a single worker keeps memory flat on phones. */
export async function ocrStatementPages({
  pageNumbers,
  renderPage,
  recognizer,
  isActive,
  onProgress,
  budget,
}: OcrStatementPagesOptions): Promise<PositionedStatementText[][]> {
  const pages: PositionedStatementText[][] = [];
  const stitcher = createSeamStitcher((image) => recognizer.recognize(image));
  const checkBudget = () => {
    if (!budget) return;
    const all = pages.flat();
    const characters = all.reduce((sum, item) => sum + item.text.length, 0);
    if (all.length > budget.items || characters > budget.characters)
      throw new Error('Statement text limit');
  };
  try {
    for (const [index, page] of pageNumbers.entries()) {
      if (!isActive()) throw new Error('Cancelled');
      onProgress?.(index + 1, pageNumbers.length);
      const image = await renderPage(page);
      try {
        // Strips come off the raw render: recognize preprocesses in place.
        const touchesNeighbour =
          pageNumbers[index - 1] === page - 1 ||
          pageNumbers[index + 1] === page + 1;
        const strips = touchesNeighbour
          ? captureSeamStrips(image.canvas, image.scale)
          : undefined;
        const lines = await recognizer.recognize(image.canvas);
        if (!isActive()) throw new Error('Cancelled');
        const current = {
          page,
          items: ocrLinesToItems(lines, image.scale, image.heightPoints),
          scale: image.scale,
          heightPoints: image.heightPoints,
          strips,
        };
        pages.push(current.items);
        const settled = await stitcher.push(current);
        if (!isActive()) throw new Error('Cancelled');
        if (settled.previous) pages[index - 1] = settled.previous;
        pages[index] = current.items;
        checkBudget();
      } finally {
        image.canvas.width = 0;
      }
    }
  } finally {
    stitcher.finish();
  }
  return pages;
}

/** The engine is imported only here, so text-PDF imports never download it. */
export async function loadTesseractRecognizer(
  settings: OcrSettings = DEFAULT_OCR_SETTINGS
): Promise<OcrRecognizer> {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const pageModes = {
    auto: PSM.AUTO,
    'single-column': PSM.SINGLE_COLUMN,
    'uniform-block': PSM.SINGLE_BLOCK,
    sparse: PSM.SPARSE_TEXT,
  } as const;
  // Explicit same-origin paths keep the engine's default CDN URLs unreachable.
  // `workerBlobURL: false` starts the worker straight from `/ocr/` so worker-src
  // 'self' applies instead of a blob wrapper.
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: `${OCR_RESOURCE_ROOT}worker.js`,
    corePath: `${OCR_RESOURCE_ROOT}core`,
    langPath: `${OCR_RESOURCE_ROOT}lang`,
    cacheMethod: 'none',
    workerBlobURL: false,
    gzip: true,
  });
  await worker.setParameters({
    tessedit_pageseg_mode: pageModes[settings.pageMode],
  });
  return {
    async recognize(image) {
      preprocessCanvas(image, settings.preprocess);
      const { data } = await worker.recognize(image, {}, { blocks: true });
      return (data.blocks ?? []).flatMap((block) =>
        block.paragraphs.flatMap((paragraph) =>
          paragraph.lines.map((line) => ({
            words: line.words.map((word) => ({
              text: word.text,
              confidence: word.confidence,
              bbox: word.bbox,
            })),
          }))
        )
      );
    },
    async terminate() {
      await worker.terminate();
    },
  };
}
