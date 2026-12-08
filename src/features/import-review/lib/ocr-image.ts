import type { OcrPreprocess } from '../constants';

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function toGrayscale(data: Uint8ClampedArray): Uint8ClampedArray {
  const gray = new Uint8ClampedArray(data.length / 4);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = Math.round(
      0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
    );
  }
  return gray;
}

/** Global Otsu threshold: the level that best separates dark text from the
 * lighter background by maximising between-class variance. */
export function otsuThreshold(gray: Uint8ClampedArray): number {
  const histogram = new Array<number>(256).fill(0);
  for (const value of gray) histogram[value] += 1;
  let sumAll = 0;
  for (let level = 0; level < 256; level++) sumAll += level * histogram[level];
  let weightBackground = 0;
  let sumBackground = 0;
  let best = 0;
  let threshold = 0;
  for (let level = 0; level < 256; level++) {
    weightBackground += histogram[level];
    if (weightBackground === 0) continue;
    const weightForeground = gray.length - weightBackground;
    if (weightForeground === 0) break;
    sumBackground += level * histogram[level];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sumAll - sumBackground) / weightForeground;
    const variance =
      weightBackground *
      weightForeground *
      (meanBackground - meanForeground) ** 2;
    if (variance > best) {
      best = variance;
      threshold = level;
    }
  }
  return threshold;
}

function write(data: Uint8ClampedArray, index: number, value: number) {
  const p = index * 4;
  data[p] = value;
  data[p + 1] = value;
  data[p + 2] = value;
  data[p + 3] = 255;
}

/** Cleans the pixels in place. Dimensions never change, so word boxes still
 * map back to PDF points. A uniform image has nothing to separate and stays
 * one flat tone. */
export function preprocessPixels(
  image: PixelBuffer,
  mode: OcrPreprocess
): PixelBuffer {
  if (mode === 'none') return image;
  const gray = toGrayscale(image.data);
  if (mode === 'binarize') {
    const threshold = otsuThreshold(gray);
    for (let i = 0; i < gray.length; i++)
      write(image.data, i, gray[i] > threshold ? 255 : 0);
    return image;
  }
  let min = 255;
  let max = 0;
  for (const value of gray) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const range = max - min;
  for (let i = 0; i < gray.length; i++)
    write(
      image.data,
      i,
      range === 0 ? gray[i] : Math.round(((gray[i] - min) * 255) / range)
    );
  return image;
}

export function preprocessCanvas(
  canvas: HTMLCanvasElement,
  mode: OcrPreprocess
): void {
  if (mode === 'none') return;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || !canvas.width || !canvas.height) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  preprocessPixels(image, mode);
  context.putImageData(image, 0, 0);
}
