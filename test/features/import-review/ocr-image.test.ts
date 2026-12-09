import { DEFAULT_OCR_SETTINGS } from '@/features/import-review/constants';
import {
  otsuThreshold,
  preprocessPixels,
} from '@/features/import-review/lib/ocr-image';
import { expect, it } from 'vitest';

function image(width: number, height: number, grays: number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  grays.forEach((gray, i) => {
    data.set([gray, gray, gray, 255], i * 4);
  });
  return { data, width, height };
}

const grayAt = (data: Uint8ClampedArray, i: number) => data[i * 4];

it('turns grey text on a light-grey band and white page into black on white', () => {
  const WHITE = 255;
  const BAND = 225;
  const TEXT = 120;
  // 6x3: white row, light-grey band row with grey text, white row.
  const grays = [
    ...Array(6).fill(WHITE),
    BAND,
    TEXT,
    TEXT,
    BAND,
    BAND,
    BAND,
    ...Array(6).fill(WHITE),
  ];
  const result = preprocessPixels(image(6, 3, grays), 'binarize');
  expect(grayAt(result.data, 0)).toBe(255);
  expect(grayAt(result.data, 6)).toBe(255);
  expect(grayAt(result.data, 7)).toBe(0);
  expect(grayAt(result.data, 8)).toBe(0);
  expect(grayAt(result.data, 9)).toBe(255);
  expect(grayAt(result.data, 12)).toBe(255);
  expect(result.data[3]).toBe(255);
});

it('keeps dimensions and survives uniform input', () => {
  const result = preprocessPixels(image(4, 2, Array(8).fill(200)), 'binarize');
  expect([result.width, result.height, result.data.length]).toEqual([4, 2, 32]);
  expect(Array.from(result.data.filter((_, i) => i % 4 === 0))).toEqual(
    Array(8).fill(255)
  );
  expect(otsuThreshold(new Uint8ClampedArray(0))).toBe(0);
});

it('stretches contrast without thresholding', () => {
  const result = preprocessPixels(
    image(3, 1, [100, 150, 200]),
    'grayscale-contrast'
  );
  expect([0, 1, 2].map((i) => grayAt(result.data, i))).toEqual([0, 128, 255]);
});

it('leaves pixels untouched for none, and import defaults are black and white, single column', () => {
  const source = image(2, 1, [10, 240]);
  expect(Array.from(preprocessPixels(source, 'none').data)).toEqual([
    10, 10, 10, 255, 240, 240, 240, 255,
  ]);
  expect(DEFAULT_OCR_SETTINGS).toEqual({
    preprocess: 'binarize',
    pageMode: 'single-column',
  });
});
