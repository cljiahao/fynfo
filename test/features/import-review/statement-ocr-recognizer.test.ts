import { DEFAULT_OCR_SETTINGS } from '@/features/import-review/constants';
import { loadTesseractRecognizer } from '@/features/import-review/lib/statement-ocr';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setParameters: vi.fn(async () => ({})),
  recognize: vi.fn(async () => ({ data: { blocks: [] } })),
}));

vi.mock('tesseract.js', () => ({
  OEM: { LSTM_ONLY: 1 },
  PSM: {
    AUTO: '3',
    SINGLE_COLUMN: '4',
    SINGLE_BLOCK: '6',
    SPARSE_TEXT: '11',
  },
  createWorker: vi.fn(async () => ({
    setParameters: mocks.setParameters,
    recognize: mocks.recognize,
    terminate: vi.fn(async () => {}),
  })),
}));

beforeEach(() => vi.clearAllMocks());

it('defaults to single-column page segmentation', async () => {
  await loadTesseractRecognizer();
  expect(DEFAULT_OCR_SETTINGS).toEqual({
    preprocess: 'binarize',
    pageMode: 'single-column',
  });
  expect(mocks.setParameters).toHaveBeenCalledWith({
    tessedit_pageseg_mode: '4',
  });
});

it.each([
  ['auto', '3'],
  ['uniform-block', '6'],
  ['sparse', '11'],
] as const)('applies the %s page mode', async (pageMode, expected) => {
  await loadTesseractRecognizer({ preprocess: 'none', pageMode });
  expect(mocks.setParameters).toHaveBeenCalledWith({
    tessedit_pageseg_mode: expected,
  });
});
