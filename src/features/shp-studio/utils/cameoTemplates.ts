import { findNearestPaletteIndex, setPixelIndex } from './pixelTools';

/** Canonical Tiberian Sun sidebar cameo width in pixels. */
export const CAMEO_WIDTH = 60;

/** Canonical Tiberian Sun sidebar cameo height in pixels. */
export const CAMEO_HEIGHT = 48;

/** Rank badge styles supported by the Cameo Studio overlay. */
export type CameoBadgeStyle = 'none' | 'veteran' | 'elite';

/** Configuration for compositing Tiberian Sun cameo template overlays. */
export interface CameoTemplateOptions {
  bevel: boolean;
  textBar: boolean;
  labelText: string;
  badge: CameoBadgeStyle;
}

/**
 * Compact 3x5 uppercase pixel-art bitmap font (each row is a 3-bit mask).
 * Produces crisp, legible Tiberian Sun cameo labels at 60x48 resolution.
 */
const BITMAP_FONT_3X5: Record<string, readonly [number, number, number, number, number]> = {
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  F: [0b111, 0b100, 0b110, 0b100, 0b100],
  G: [0b011, 0b100, 0b101, 0b101, 0b011],
  H: [0b101, 0b101, 0b111, 0b101, 0b101],
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  J: [0b001, 0b001, 0b001, 0b101, 0b010],
  K: [0b101, 0b101, 0b110, 0b101, 0b101],
  L: [0b100, 0b100, 0b100, 0b100, 0b111],
  M: [0b101, 0b111, 0b111, 0b101, 0b101],
  N: [0b110, 0b101, 0b101, 0b101, 0b101],
  O: [0b010, 0b101, 0b101, 0b101, 0b010],
  P: [0b110, 0b101, 0b110, 0b100, 0b100],
  Q: [0b010, 0b101, 0b101, 0b111, 0b011],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  S: [0b011, 0b100, 0b010, 0b001, 0b110],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  U: [0b101, 0b101, 0b101, 0b101, 0b111],
  V: [0b101, 0b101, 0b101, 0b101, 0b010],
  W: [0b101, 0b101, 0b111, 0b111, 0b101],
  X: [0b101, 0b101, 0b010, 0b101, 0b101],
  Y: [0b101, 0b101, 0b010, 0b010, 0b010],
  Z: [0b111, 0b001, 0b010, 0b100, 0b111],
  '0': [0b111, 0b101, 0b101, 0b101, 0b111],
  '1': [0b010, 0b110, 0b010, 0b010, 0b111],
  '2': [0b110, 0b001, 0b010, 0b100, 0b111],
  '3': [0b110, 0b001, 0b010, 0b001, 0b110],
  '4': [0b101, 0b101, 0b111, 0b001, 0b001],
  '5': [0b111, 0b100, 0b110, 0b001, 0b110],
  '6': [0b011, 0b100, 0b111, 0b101, 0b111],
  '7': [0b111, 0b001, 0b010, 0b010, 0b010],
  '8': [0b111, 0b101, 0b111, 0b101, 0b111],
  '9': [0b111, 0b101, 0b111, 0b001, 0b110],
  '-': [0b000, 0b000, 0b111, 0b000, 0b000],
  '+': [0b000, 0b010, 0b111, 0b010, 0b000],
  '.': [0b000, 0b000, 0b000, 0b000, 0b010],
  '/': [0b001, 0b001, 0b010, 0b100, 0b100],
  '!': [0b010, 0b010, 0b010, 0b000, 0b010],
  ' ': [0b000, 0b000, 0b000, 0b000, 0b000],
};

/**
 * Applies native Tiberian Sun cameo elements (bevel, dark text bar, bitmap text, and rank badge)
 * onto a copy of `baseIndices`, quantizing overlay colors to the active palette.
 */
export function applyCameoTemplate(
  baseIndices: Uint8Array,
  width: number,
  height: number,
  colors: readonly [number, number, number][],
  options: CameoTemplateOptions,
): Uint8Array {
  const output = new Uint8Array(baseIndices);

  const brightEdgeIndex = findNearestPaletteIndex(225, 225, 225, colors, true);
  const midEdgeIndex = findNearestPaletteIndex(140, 140, 140, colors, true);
  const darkEdgeIndex = findNearestPaletteIndex(24, 24, 24, colors, true);
  const barFillIndex = findNearestPaletteIndex(12, 14, 18, colors, true);
  const textFillIndex = findNearestPaletteIndex(248, 244, 212, colors, true);
  const goldIndex = findNearestPaletteIndex(248, 204, 48, colors, true);
  const eliteAccentIndex = findNearestPaletteIndex(232, 52, 44, colors, true);

  /** Renders the dark bottom caption bar (8px tall) before beveling so the outer border stays crisp. */
  if (options.textBar && height >= 12) {
    const barTop = height - 9;
    for (let y = barTop; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        setPixelIndex(output, width, height, x, y, barFillIndex);
      }
    }
    for (let x = 1; x < width - 1; x += 1) {
      setPixelIndex(output, width, height, x, barTop - 1, midEdgeIndex);
    }
  }

  /** Renders centered uppercase 3x5 bitmap text inside the bottom caption region. */
  const normalizedText = options.labelText.trim().toUpperCase();
  if (normalizedText.length > 0 && width >= 12 && height >= 12) {
    const charStep = 4;
    const totalTextWidth = normalizedText.length * charStep - 1;
    const startX = Math.max(2, Math.floor((width - totalTextWidth) / 2));
    const startY = height - 7;

    for (let charIndex = 0; charIndex < normalizedText.length; charIndex += 1) {
      const glyph = BITMAP_FONT_3X5[normalizedText[charIndex]] ?? BITMAP_FONT_3X5[' '];
      const glyphOriginX = startX + charIndex * charStep;

      for (let row = 0; row < 5; row += 1) {
        const mask = glyph[row];
        for (let col = 0; col < 3; col += 1) {
          if (((mask >> (2 - col)) & 1) === 0) continue;
          const pixelX = glyphOriginX + col;
          const pixelY = startY + row;
          if (pixelX >= width - 2) continue;
          setPixelIndex(output, width, height, pixelX + 1, pixelY + 1, darkEdgeIndex);
          setPixelIndex(output, width, height, pixelX, pixelY, textFillIndex);
        }
      }
    }
  }

  /** Draws the classic 1px bright top-left / dark bottom-right Tiberian Sun sidebar bevel. */
  if (options.bevel && width >= 4 && height >= 4) {
    for (let x = 0; x < width; x += 1) {
      setPixelIndex(output, width, height, x, 0, brightEdgeIndex);
      setPixelIndex(output, width, height, x, height - 1, darkEdgeIndex);
    }
    for (let y = 0; y < height; y += 1) {
      setPixelIndex(output, width, height, 0, y, brightEdgeIndex);
      setPixelIndex(output, width, height, width - 1, y, darkEdgeIndex);
    }
    for (let x = 1; x < width - 1; x += 1) {
      setPixelIndex(output, width, height, x, 1, midEdgeIndex);
      setPixelIndex(output, width, height, x, height - 2, darkEdgeIndex);
    }
  }

  /** Draws Veteran (single gold chevron) or Elite (double gold/red chevron) insignia at top-left. */
  if (options.badge !== 'none' && width >= 16 && height >= 16) {
    const drawChevron = (originX: number, originY: number, fill: number): void => {
      const points: readonly [number, number][] = [
        [0, 2],
        [1, 1],
        [2, 0],
        [3, 1],
        [4, 2],
        [1, 2],
        [2, 1],
        [3, 2],
      ];
      for (const [dx, dy] of points) {
        setPixelIndex(output, width, height, originX + dx + 1, originY + dy + 1, darkEdgeIndex);
      }
      for (const [dx, dy] of points) {
        setPixelIndex(output, width, height, originX + dx, originY + dy, fill);
      }
    };

    drawChevron(3, 3, goldIndex);
    if (options.badge === 'elite') {
      drawChevron(3, 7, eliteAccentIndex);
      setPixelIndex(output, width, height, 5, 11, goldIndex);
    }
  }

  return output;
}

/**
 * Loads an external image File (PNG/JPG/WebP), center-crops and scales it to `(targetWidth, targetHeight)`,
 * and quantizes every opaque pixel into the active 256-color palette.
 */
export async function importAndQuantizeCameoImage(
  file: File,
  targetWidth: number,
  targetHeight: number,
  colors: readonly [number, number, number][],
  lockRemap: boolean,
): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  try {
    const offscreen = document.createElement('canvas');
    offscreen.width = targetWidth;
    offscreen.height = targetHeight;

    const context = offscreen.getContext('2d');
    if (context === null) throw new Error('Falha ao inicializar contexto 2D para importação de cameo.');

    /** Computes aspect-preserving cover crop so the image fills the cameo frame without distortion. */
    const sourceAspect = bitmap.width / bitmap.height;
    const targetAspect = targetWidth / targetHeight;
    let sourceX = 0;
    let sourceY = 0;
    let sourceWidth = bitmap.width;
    let sourceHeight = bitmap.height;

    if (sourceAspect > targetAspect) {
      sourceWidth = bitmap.height * targetAspect;
      sourceX = (bitmap.width - sourceWidth) / 2;
    } else {
      sourceHeight = bitmap.width / targetAspect;
      sourceY = (bitmap.height - sourceHeight) / 2;
    }

    context.imageSmoothingEnabled = true;
    context.drawImage(
      bitmap,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      0,
      0,
      targetWidth,
      targetHeight,
    );

    const imageData = context.getImageData(0, 0, targetWidth, targetHeight).data;
    const result = new Uint8Array(targetWidth * targetHeight);

    for (let pixelIndex = 0; pixelIndex < result.length; pixelIndex += 1) {
      const offset = pixelIndex * 4;
      const alpha = imageData[offset + 3];
      if (alpha < 128) {
        result[pixelIndex] = 0;
        continue;
      }
      result[pixelIndex] = findNearestPaletteIndex(
        imageData[offset],
        imageData[offset + 1],
        imageData[offset + 2],
        colors,
        lockRemap,
      );
    }

    return result;
  } finally {
    bitmap.close();
  }
}
