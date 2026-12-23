/** Supported pixel-art drawing tools in the SHP Studio canvas. */
export type DrawingTool =
  | 'pencil'
  | 'eraser'
  | 'fill'
  | 'eyedropper'
  | 'line'
  | 'rectangle';

/** Backdrop modes available for the Live Preview and canvas viewport. */
export type PreviewBackground = 'checker' | 'black' | 'temperate' | 'snow';

/** Supported SHP compression modes when saving to disk. */
export type ShpCompressionMode = 'rle' | 'scanline' | 'raw';

/** Preset definition for Tiberian Sun house remap colors (palette indices 16..31). */
export interface RemapPreset {
  id: string;
  label: string;
  rgb: [number, number, number] | null;
  swatchHex: string;
}

/** Built-in faction remap presets matching Tiberian Sun house colors and `usePaletteStore`. */
export const REMAP_PRESETS: readonly RemapPreset[] = [
  { id: 'original', label: 'Original', rgb: null, swatchHex: '#94a3b8' },
  { id: 'gdi-gold', label: 'GDI Dourado', rgb: [232, 184, 32], swatchHex: '#e8b820' },
  { id: 'nod-red', label: 'Nod Vermelho', rgb: [220, 36, 36], swatchHex: '#dc2424' },
  { id: 'blue', label: 'Azul', rgb: [48, 128, 240], swatchHex: '#3080f0' },
  { id: 'green', label: 'Verde', rgb: [48, 192, 88], swatchHex: '#30c058' },
];

/** Converts an RGB tuple into an uppercase `#RRGGBB` string. */
export function rgbToHex(rgb: readonly [number, number, number]): string {
  const redHex = rgb[0].toString(16).padStart(2, '0');
  const greenHex = rgb[1].toString(16).padStart(2, '0');
  const blueHex = rgb[2].toString(16).padStart(2, '0');
  return `#${redHex}${greenHex}${blueHex}`.toUpperCase();
}

/**
 * Builds a 256-entry RGBA lookup table (1024 bytes) from a 256-color RGB palette.
 * Index 0 is always transparent; indices 16..31 receive a house-color luminance ramp when `remapRgb` is set.
 */
export function buildEffectivePaletteRgba(
  colors: readonly [number, number, number][],
  remapRgb: readonly [number, number, number] | null,
): Uint8ClampedArray {
  const lookup = new Uint8ClampedArray(256 * 4);

  for (let index = 0; index < 256; index += 1) {
    const offset = index * 4;
    if (index === 0) {
      lookup[offset] = 0;
      lookup[offset + 1] = 0;
      lookup[offset + 2] = 0;
      lookup[offset + 3] = 0;
      continue;
    }

    const entry = colors[index] ?? [0, 0, 0];

    /** Applies Westwood's 16-step brightness ramp across remap indices 16 (brightest) through 31 (darkest). */
    if (remapRgb !== null && index >= 16 && index <= 31) {
      const rampFactor = (31 - index + 1) / 16;
      lookup[offset] = Math.min(255, Math.round(remapRgb[0] * rampFactor));
      lookup[offset + 1] = Math.min(255, Math.round(remapRgb[1] * rampFactor));
      lookup[offset + 2] = Math.min(255, Math.round(remapRgb[2] * rampFactor));
      lookup[offset + 3] = 255;
      continue;
    }

    lookup[offset] = entry[0];
    lookup[offset + 1] = entry[1];
    lookup[offset + 2] = entry[2];
    lookup[offset + 3] = 255;
  }

  return lookup;
}

/**
 * Converts a palette-indexed frame buffer into an RGBA buffer using a prebuilt 1024-byte palette lookup.
 * Reuses `targetRgba` when provided with matching length to avoid per-pointermove allocations.
 */
export function renderIndicesToRgba(
  indices: Uint8Array,
  paletteRgba: Uint8ClampedArray,
  targetRgba?: Uint8ClampedArray,
): Uint8ClampedArray {
  const pixelCount = indices.length;
  const output =
    targetRgba && targetRgba.length === pixelCount * 4
      ? targetRgba
      : new Uint8ClampedArray(pixelCount * 4);

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    const colorOffset = indices[pixelIndex] * 4;
    const outputOffset = pixelIndex * 4;
    output[outputOffset] = paletteRgba[colorOffset];
    output[outputOffset + 1] = paletteRgba[colorOffset + 1];
    output[outputOffset + 2] = paletteRgba[colorOffset + 2];
    output[outputOffset + 3] = paletteRgba[colorOffset + 3];
  }

  return output;
}

/** Writes a single palette index at `(x, y)` if within bounds. */
export function setPixelIndex(
  buffer: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  colorIndex: number,
): boolean {
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const offset = y * width + x;
  if (buffer[offset] === colorIndex) return false;
  buffer[offset] = colorIndex;
  return true;
}

/** Rasterizes a 1px Bresenham line between `(x0, y0)` and `(x1, y1)` directly onto `buffer`. */
export function drawLineOnBuffer(
  buffer: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colorIndex: number,
): void {
  let currentX = x0;
  let currentY = y0;
  const deltaX = Math.abs(x1 - x0);
  const deltaY = Math.abs(y1 - y0);
  const stepX = x0 < x1 ? 1 : -1;
  const stepY = y0 < y1 ? 1 : -1;
  let error = deltaX - deltaY;

  while (true) {
    setPixelIndex(buffer, width, height, currentX, currentY, colorIndex);
    if (currentX === x1 && currentY === y1) break;
    const doubledError = error * 2;
    if (doubledError > -deltaY) {
      error -= deltaY;
      currentX += stepX;
    }
    if (doubledError < deltaX) {
      error += deltaX;
      currentY += stepY;
    }
  }
}

/** Rasterizes a 1px rectangle outline (or filled rectangle) onto `buffer`. */
export function drawRectangleOnBuffer(
  buffer: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colorIndex: number,
  filled: boolean,
): void {
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(width - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(height - 1, Math.max(y0, y1));

  if (filled) {
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        buffer[y * width + x] = colorIndex;
      }
    }
    return;
  }

  for (let x = minX; x <= maxX; x += 1) {
    buffer[minY * width + x] = colorIndex;
    buffer[maxY * width + x] = colorIndex;
  }
  for (let y = minY; y <= maxY; y += 1) {
    buffer[y * width + minX] = colorIndex;
    buffer[y * width + maxX] = colorIndex;
  }
}

/** Performs iterative 4-connected flood fill starting at `(startX, startY)`. */
export function floodFillBuffer(
  buffer: Uint8Array,
  width: number,
  height: number,
  startX: number,
  startY: number,
  replacementIndex: number,
): boolean {
  if (startX < 0 || startY < 0 || startX >= width || startY >= height) return false;
  const targetIndex = buffer[startY * width + startX];
  if (targetIndex === replacementIndex) return false;

  const stack: number[] = [startX, startY];

  while (stack.length > 0) {
    const currentY = stack.pop()!;
    const currentX = stack.pop()!;
    const offset = currentY * width + currentX;
    if (buffer[offset] !== targetIndex) continue;

    buffer[offset] = replacementIndex;

    if (currentX > 0) stack.push(currentX - 1, currentY);
    if (currentX + 1 < width) stack.push(currentX + 1, currentY);
    if (currentY > 0) stack.push(currentX, currentY - 1);
    if (currentY + 1 < height) stack.push(currentX, currentY + 1);
  }

  return true;
}

/** Mirrors an indexed pixel buffer horizontally in-place, returning a new buffer. */
export function mirrorBufferHorizontal(
  source: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const result = new Uint8Array(source.length);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      result[rowOffset + (width - 1 - x)] = source[rowOffset + x];
    }
  }
  return result;
}

/** Mirrors an indexed pixel buffer vertically in-place, returning a new buffer. */
export function mirrorBufferVertical(
  source: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const result = new Uint8Array(source.length);
  for (let y = 0; y < height; y += 1) {
    const sourceRow = y * width;
    const targetRow = (height - 1 - y) * width;
    result.set(source.subarray(sourceRow, sourceRow + width), targetRow);
  }
  return result;
}

/**
 * Finds the nearest palette index to an RGB triple via squared Euclidean distance.
 * Always skips index 0 (transparency) and optionally skips indices 16..31 (house remap).
 */
export function findNearestPaletteIndex(
  red: number,
  green: number,
  blue: number,
  colors: readonly [number, number, number][],
  lockRemap: boolean,
): number {
  let bestIndex = 1;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let index = 1; index < Math.min(256, colors.length); index += 1) {
    if (lockRemap && index >= 16 && index <= 31) continue;
    const entry = colors[index];
    const deltaRed = red - entry[0];
    const deltaGreen = green - entry[1];
    const deltaBlue = blue - entry[2];
    const distance =
      deltaRed * deltaRed + deltaGreen * deltaGreen + deltaBlue * deltaBlue;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
      if (distance === 0) break;
    }
  }

  return bestIndex;
}

/**
 * Paints the selected backdrop onto a 2D canvas context.
 * Supports checkerboard, solid black, and isometric Tiberian Sun terrain diamonds (Temperate / Snow).
 */
export function drawBackdropOnCanvas(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  background: PreviewBackground,
): void {
  if (background === 'black') {
    context.fillStyle = '#090b0f';
    context.fillRect(0, 0, width, height);
    return;
  }

  if (background === 'checker') {
    const cellSize = 8;
    for (let y = 0; y < height; y += cellSize) {
      for (let x = 0; x < width; x += cellSize) {
        const isDark = ((x / cellSize + y / cellSize) & 1) === 0;
        context.fillStyle = isDark ? '#1e2430' : '#2a3242';
        context.fillRect(x, y, cellSize, cellSize);
      }
    }
    return;
  }

  /** Renders 2:1 isometric terrain diamonds resembling Tiberian Sun Temperate or Snow ground tiles. */
  const isSnow = background === 'snow';
  context.fillStyle = isSnow ? '#9db0c2' : '#4a5534';
  context.fillRect(0, 0, width, height);

  const tileWidth = 48;
  const tileHeight = 24;
  const halfWidth = tileWidth / 2;
  const halfHeight = tileHeight / 2;

  for (let row = -1; row <= Math.ceil(height / halfHeight) + 1; row += 1) {
    for (let col = -1; col <= Math.ceil(width / tileWidth) + 1; col += 1) {
      const centerX = col * tileWidth + (row % 2 === 0 ? 0 : halfWidth);
      const centerY = row * halfHeight;
      const isAlt = ((row + col) & 1) === 0;

      context.beginPath();
      context.moveTo(centerX, centerY - halfHeight);
      context.lineTo(centerX + halfWidth, centerY);
      context.lineTo(centerX, centerY + halfHeight);
      context.lineTo(centerX - halfWidth, centerY);
      context.closePath();

      context.fillStyle = isSnow
        ? isAlt
          ? '#b8cadb'
          : '#a7bacd'
        : isAlt
          ? '#56643c'
          : '#495632';
      context.fill();

      context.strokeStyle = isSnow
        ? 'rgba(255, 255, 255, 0.25)'
        : 'rgba(20, 28, 12, 0.35)';
      context.lineWidth = 1;
      context.stroke();
    }
  }
}
