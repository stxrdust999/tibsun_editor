import type {
  DetectedGameInstallDto,
  DialogFileFilter,
  GameStatusDto,
  MixInfoDto,
  PaletteDto,
  PaletteSummaryDto,
  ReplaceMixEntrySourceDto,
  RgbTuple,
  ShpCompressionMode,
  ShpFrameMetaDto,
  ShpFrameOp,
  ShpInfoDto,
} from "../../types/ipc";

/** Persistence key for in-browser SHP sessions so reloads and agents resume seamlessly. */
const STORAGE_KEY = "tibsun_web_agent_shp_v1";

/** Default palette identifiers exposed in browser-only development mode. */
const UNITTEM_PALETTE_ID = 1;
const UNITTEM_PALETTE_NAME = "unittem.pal";
const CAMEO_PALETTE_ID = 2;
const CAMEO_PALETTE_NAME = "cameo.pal";

/** Expected byte length of a Westwood 256-color 6-bit RGB palette file. */
const WESTWOOD_PALETTE_BYTE_LENGTH = 768;
const WESTWOOD_MAX_CHANNEL_VALUE = 63;
const PALETTE_COLOR_COUNT = 256;

/** Palette index reserved for isometric ground shadows in Tiberian Sun. */
const TS_SHADOW_PALETTE_INDEX = 1;

/** Inclusive palette range reserved for dynamic faction color remapping. */
const TS_REMAP_START = 16;
const TS_REMAP_COUNT = 16;

/** Binary SHP format header sizes in bytes. */
const SHP_GLOBAL_HEADER_SIZE = 8;
const SHP_FRAME_HEADER_SIZE = 24;

/**
 * Embedded 768-byte Westwood 6-bit RGB payload from `assets/palettes/unittem.pal`.
 * Decoded once into 256 8-bit RGB triplets matching `ts_formats::pal::Palette::from_bytes`.
 */
const UNITTEM_PALETTE_BASE64 =
  "AAAAKgAqACoqACoAFT8VPz8VPxUVKhUAKgAAFT8/FBQ/AAAqAAAAFRUVKioqPz8/PwAAOwAANwAANAAAMAAALAAAKQAAJQAAIQAAHgAAGgAAFgAAEwAADwAACwAACAAAPz8/PT09Ozs7ODg4NjY2NDQ0MjIyMDAwLi4uLCwsKioqKCgoJiYmJCQkIiIiICAgHh4eHBwcGhoaGBgYFRUVExMTERERDw8PDQ0NCwsLCQkJBwcHBQUFAwMDAQEBAAAANDQuMTErLi4oKyslKCgiJSUfIiIcHx8ZHBwWGRkTFhYQExMNEBAKDQ0HCgoEBwcBNzc9NDQ6MTE3Li40KysxKCguJSUrIiIoHx8lHBwiGRkfFhYcExMZEBAWDQ0TCgoQOy8rOCwoNSklMiYiLyMfLCAcKR0ZJhoWIxcTIBQQHRENGg4KFwsHFAgEEQUBDQEAIiAWIB4VHh0UHRsTHBoSGhgRGBYQFhQPFBIOEhAMDg4KDAwJCwsICgoHCAgFBgYDNS8eMy0cMSscLykaKycaKSUYJyMWJSEUIx4UIRwSHhoQHBgPGhgSGRcRGBYQFxUQLyQPLCMOKSEOJh4OIxwOIRsOHhkOHBcMGxYLGhULGRQKGBMKFxIKFhIKFREKExAKEQ4JDw0IDQsICwkHCggHCQcHCAcHBgYGIi8dHSsYGCcTFCQPESALDR0IChkFCBYDPz8cPz0bPzoaPzgZPzYYPzQYPzAWPS0UOysSOSUMNR4EMRgALRIAKQ4AJgoAIgYALCw/JSU5Hx8zGhotFRUnEBAhDAwbCQkWPwAANAAAKQAAHwAAPwA/PwA/PwA/PwA/KSEWJR4UIRoSHhgQHBgSGhYQGhQOFhIOFhIKFhAMFBAKEhAMEA4KEAwIDgwKDAwIMScaLyYaLSQZLCMZKiIYKSEYJyAXJR4WJB0WIhwVIRsVHxoUHRgTHBcSGhYRGRURPz8/MTEyKCgpICAhGBgZADIAPz8APy8APx8APwAALwAAMzM/JiY/GRk/AAA/Pz8/";

/**
 * Embedded 768-byte Westwood 6-bit RGB payload from `assets/palettes/cameo.pal`.
 * Used for sidebar cameo icons (`60x48`) in browser-only development mode.
 */
const CAMEO_PALETTE_BASE64 =
  "AAAAAD8APwAAPz8/AQEBAgICJiYmNjY2Dg4OJiIiHhoaGhYWHhYWDgoKFg4OHhISCgYGFgoKBgICLgsLHAYGIwYGDgICLQYGHAICJAICLQICOAICPgICLhMSIwwLFAQDOw4LOx0aGwwLKx0bNhgVJxkWIxQSLgoFOyUhJAsFHhIOFgoGMigkLRQLKyUjIh0bGwwEIhoWDgYCIxQMPDErFhIPJhoSHhIKOyMRFgoCGxYSMiUbKh0TEg4KOh8JDgoGLhgCHhoWJh4WIhoSHhYOJhoOMyALIxQEKxkFGhQOOy0bKxwMMiUTJhoKOicMKyUbJh4SFxIKIhoOHhYKFg4CCgcDEw4GDwoCGxQFMzErIh4WHhoSMywbKyMUOi4UIhoKNTAkJh4ONCsVKyINIhoFOjMeGhYKJh4JEg4CIh4SFhIFNSwMKiEFHRoNPTQPLiobJSIUIh4OLCokIyIaLioVIR4JMSkEPDMCIyMePTokNzYvPTwyHBoELi4tFhYVEhIRJiYiHh4aGhoWHh4WGhoSDg4JFhYOHh4SFhYKBgYCDg4CJSYZERIKKSodCg4CEhcKFRsMGR8RPT49Gh4WCg4GJjYWERYOBhACJiokEj4GChIIFRoVChYJCSMHGh4aEhYSBg4GBRIFAgcCAg4CAjECAj0CISYhEh4XFh4aDhYSBg4KAgoGAg4KDBoWCBYSCg4NBgoJGSIhHiIhDhIRJSoqEignHR4eBQYGFhoaEhoaDhYWDhoaBg4OCBYWGD09ChoaBhoaAgoKAg4ODx8fBRISIiYmFh4eEhUWNTs9EhoeHSMnAgoPDRIWBgoOCQwTLS80BQobJScvFhceAwUOEhMfKSozERIaHR0iMzM8FRYaBQYKGBgoIiIiCgoKGhoaDg4SICAsIyM9AgIGAgI+Dg0aJiUqOjk7Ih4iKyUrKioqMjIyFhEWDgoOCgYKBgIGJiEmGhUaEg0SHhoeNC0yEgoOGhEWCgIGFgoOHhEWEwUKDgIGIxYaKxUbIxEWJA0SPz8/";

interface CroppedFrameBox {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  pixels: Uint8Array;
}

interface StoredShpPayload {
  name: string;
  width: number;
  height: number;
  frames: string[];
}

interface WebShpDocument {
  shpId: number;
  name: string;
  path: string | null;
  width: number;
  height: number;
  frames: Uint8Array[];
}

interface PickedWebFile {
  name: string;
  bytes: Uint8Array;
}

interface WebFallbackDebugApi {
  clearStoredShp: () => void;
}

declare global {
  interface Window {
    __TIBSUN_WEB_FALLBACK__?: WebFallbackDebugApi;
  }
}

const openShpDocuments = new Map<number, WebShpDocument>();
let nextShpId = 1;

const pickedWebFiles = new Map<string, PickedWebFile>();
let nextUploadId = 1;

/** Expands a Westwood VGA 6-bit channel (`0..63`) to 8-bit (`0..255`). */
function expandSixBitToEightBit(sixBitValue: number): number {
  return ((sixBitValue << 2) | (sixBitValue >> 4)) & 0xff;
}

/** Decodes a Base64 string into a raw byte buffer. */
function decodeBase64ToBytes(encoded: string): Uint8Array {
  const binaryString = atob(encoded);
  const output = new Uint8Array(binaryString.length);
  for (let index = 0; index < binaryString.length; index += 1) {
    output[index] = binaryString.charCodeAt(index);
  }
  return output;
}

/** Encodes a raw byte buffer into Base64 in chunks to avoid call-stack limits on large frames. */
function encodeBytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binaryString = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binaryString += String.fromCharCode(...slice);
  }
  return btoa(binaryString);
}

/** Checks whether a raw byte buffer is a valid 768-byte Westwood 6-bit RGB palette. */
function isValidWestwoodPaletteBytes(rawBytes: Uint8Array): boolean {
  if (rawBytes.length !== WESTWOOD_PALETTE_BYTE_LENGTH) return false;
  for (let index = 0; index < rawBytes.length; index += 1) {
    if (rawBytes[index] > WESTWOOD_MAX_CHANNEL_VALUE) return false;
  }
  return true;
}

/** Decodes a 768-byte Westwood 6-bit RGB palette buffer into 256 8-bit RGB triplets. */
function decodeWestwoodPaletteBytes(rawBytes: Uint8Array): RgbTuple[] {
  if (rawBytes.length !== WESTWOOD_PALETTE_BYTE_LENGTH)
    throw new Error(
      `paleta Westwood inválida: esperado ${WESTWOOD_PALETTE_BYTE_LENGTH} bytes, recebido ${rawBytes.length}`,
    );

  const colors: RgbTuple[] = [];
  for (let colorIndex = 0; colorIndex < PALETTE_COLOR_COUNT; colorIndex += 1) {
    const byteOffset = colorIndex * 3;
    const red = rawBytes[byteOffset];
    const green = rawBytes[byteOffset + 1];
    const blue = rawBytes[byteOffset + 2];

    if (
      red > WESTWOOD_MAX_CHANNEL_VALUE ||
      green > WESTWOOD_MAX_CHANNEL_VALUE ||
      blue > WESTWOOD_MAX_CHANNEL_VALUE
    ) {
      throw new Error(
        `paleta Westwood inválida no índice ${colorIndex}: canal 6-bit fora de 0..63`,
      );
    }

    colors.push([
      expandSixBitToEightBit(red),
      expandSixBitToEightBit(green),
      expandSixBitToEightBit(blue),
    ]);
  }
  return colors;
}

/** Parses a JASC-PAL text file (`JASC-PAL`, `0100`, `256`, followed by 256 `R G B` rows). */
function decodeJascPaletteText(content: string): RgbTuple[] {
  const lines = content
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 3 + PALETTE_COLOR_COUNT)
    throw new Error(
      `arquivo JASC-PAL incompleto: esperado pelo menos ${3 + PALETTE_COLOR_COUNT} linhas`,
    );
  if (lines[0] !== "JASC-PAL" || lines[1] !== "0100")
    throw new Error("cabeçalho JASC-PAL inválido: esperado 'JASC-PAL' e versão '0100'");

  const declaredCount = Number.parseInt(lines[2], 10);
  if (declaredCount !== PALETTE_COLOR_COUNT)
    throw new Error(
      `contagem de cores JASC-PAL inválida: esperado ${PALETTE_COLOR_COUNT}, encontrado '${lines[2]}'`,
    );

  const colors: RgbTuple[] = [];
  for (let colorIndex = 0; colorIndex < PALETTE_COLOR_COUNT; colorIndex += 1) {
    const line = lines[3 + colorIndex];
    const parts = line.split(/\s+/);
    if (parts.length !== 3)
      throw new Error(`linha de cor JASC-PAL inválida no índice ${colorIndex}: '${line}'`);

    const red = Number(parts[0]);
    const green = Number(parts[1]);
    const blue = Number(parts[2]);

    if (
      !Number.isInteger(red) ||
      !Number.isInteger(green) ||
      !Number.isInteger(blue) ||
      red < 0 ||
      red > 255 ||
      green < 0 ||
      green > 255 ||
      blue < 0 ||
      blue > 255
    ) {
      throw new Error(`valores RGB JASC-PAL fora de 0..255 no índice ${colorIndex}: '${line}'`);
    }

    colors.push([red, green, blue]);
  }

  return colors;
}

const UNITTEM_COLORS: RgbTuple[] = decodeWestwoodPaletteBytes(
  decodeBase64ToBytes(UNITTEM_PALETTE_BASE64),
);
const CAMEO_COLORS: RgbTuple[] = decodeWestwoodPaletteBytes(
  decodeBase64ToBytes(CAMEO_PALETTE_BASE64),
);

const loadedPalettes = new Map<number, PaletteDto>([
  [
    UNITTEM_PALETTE_ID,
    {
      palId: UNITTEM_PALETTE_ID,
      name: UNITTEM_PALETTE_NAME,
      colors: UNITTEM_COLORS,
    },
  ],
  [
    CAMEO_PALETTE_ID,
    {
      palId: CAMEO_PALETTE_ID,
      name: CAMEO_PALETTE_NAME,
      colors: CAMEO_COLORS,
    },
  ],
]);
let nextPaletteId = 3;

/** Resolves a loaded palette by ID, falling back to `unittem.pal` when unknown. */
function resolvePalette(palId: number): PaletteDto {
  return (
    loadedPalettes.get(palId) ??
    loadedPalettes.get(UNITTEM_PALETTE_ID) ?? {
      palId: UNITTEM_PALETTE_ID,
      name: UNITTEM_PALETTE_NAME,
      colors: UNITTEM_COLORS,
    }
  );
}

/** Clears any persisted SHP state in `localStorage`. */
export function clearStoredShp(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage quota or privacy restrictions in dev browsers.
  }
}

if (typeof window !== "undefined") window.__TIBSUN_WEB_FALLBACK__ = { clearStoredShp };

/** Persists the active SHP document frames into `localStorage`. */
function persistShpDocument(document: WebShpDocument): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredShpPayload = {
      name: document.name,
      width: document.width,
      height: document.height,
      frames: document.frames.map((frameBuffer) => encodeBytesToBase64(frameBuffer)),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors when quota is exceeded.
  }
}

/** Restores persisted SHP frames when dimensions and frame count match the requested document. */
function tryRestoreMatchingFrames(
  width: number,
  height: number,
  frameCount: number,
): Uint8Array[] | null {
  if (typeof window === "undefined") return null;
  try {
    const rawValue = window.localStorage.getItem(STORAGE_KEY);
    if (!rawValue) return null;

    const parsed = JSON.parse(rawValue) as Partial<StoredShpPayload>;
    if (
      parsed.width !== width ||
      parsed.height !== height ||
      !Array.isArray(parsed.frames) ||
      parsed.frames.length !== frameCount
    ) {
      return null;
    }

    const expectedLength = width * height;
    const restoredFrames: Uint8Array[] = [];
    for (const encodedFrame of parsed.frames) {
      if (typeof encodedFrame !== "string") return null;
      const decodedBytes = decodeBase64ToBytes(encodedFrame);
      if (decodedBytes.length !== expectedLength) return null;
      restoredFrames.push(decodedBytes);
    }
    return restoredFrames;
  } catch {
    return null;
  }
}

/** Computes the minimal non-transparent bounding box of a full-canvas index buffer. */
function cropToBoundingBox(
  pixels: Uint8Array,
  width: number,
  height: number,
): CroppedFrameBox | null {
  if (width === 0 || height === 0 || pixels.length < width * height) return null;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let hasOpaque = false;

  for (let row = 0; row < height; row += 1) {
    const rowStart = row * width;
    for (let column = 0; column < width; column += 1) {
      if (pixels[rowStart + column] !== 0) {
        hasOpaque = true;
        if (column < minX) minX = column;
        if (column > maxX) maxX = column;
        if (row < minY) minY = row;
        if (row > maxY) maxY = row;
      }
    }
  }

  if (!hasOpaque) return null;

  const croppedWidth = maxX - minX + 1;
  const croppedHeight = maxY - minY + 1;
  const croppedPixels = new Uint8Array(croppedWidth * croppedHeight);

  for (let row = minY; row <= maxY; row += 1) {
    const sourceStart = row * width + minX;
    const targetStart = (row - minY) * croppedWidth;
    croppedPixels.set(pixels.subarray(sourceStart, sourceStart + croppedWidth), targetStart);
  }

  return {
    offsetX: minX,
    offsetY: minY,
    width: croppedWidth,
    height: croppedHeight,
    pixels: croppedPixels,
  };
}

/** Checks whether every pixel in a full-canvas frame buffer is transparent (`0`). */
function isCanvasFrameEmpty(pixels: Uint8Array): boolean {
  for (let index = 0; index < pixels.length; index += 1) {
    if (pixels[index] !== 0) return false;
  }
  return true;
}

/**
 * Mirrors `ts_formats::shp::shadows::has_paired_shadows`:
 * requires an even frame count (`>= 2`) where the second half contains only `0` and `1`
 * with at least one shadow pixel (`1`).
 */
function hasPairedShadows(frames: Uint8Array[]): boolean {
  const totalFrames = frames.length;
  if (totalFrames < 2 || totalFrames % 2 !== 0) return false;

  const half = totalFrames / 2;
  let hasAnyShadowPixel = false;

  for (let frameIndex = half; frameIndex < totalFrames; frameIndex += 1) {
    const framePixels = frames[frameIndex];
    for (let pixelIndex = 0; pixelIndex < framePixels.length; pixelIndex += 1) {
      const pixel = framePixels[pixelIndex];
      if (pixel === TS_SHADOW_PALETTE_INDEX) hasAnyShadowPixel = true;
      else if (pixel !== 0) return false;
    }
  }

  return hasAnyShadowPixel;
}

/** Mirrors `ts_formats::shp::shadows::shadow_frame_index` for paired shadow slots. */
function resolveShadowFrameIndex(frameIndex: number, totalFrames: number): number | null {
  if (totalFrames < 2 || totalFrames % 2 !== 0) return null;
  const half = totalFrames / 2;
  return frameIndex < half ? frameIndex + half : null;
}

/**
 * Projects a Tiberian Sun isometric ground shadow (vertical 0.5x squash + horizontal shear)
 * using palette index `1`, matching `ts_formats::shp::shadows::generate_isometric_shadow`.
 */
function generateIsometricShadowCanvas(
  sourceCanvas: Uint8Array,
  canvasWidth: number,
  canvasHeight: number,
): Uint8Array {
  const shadowCanvas = new Uint8Array(canvasWidth * canvasHeight);
  const croppedSource = cropToBoundingBox(sourceCanvas, canvasWidth, canvasHeight);
  if (!croppedSource || canvasWidth === 0 || canvasHeight === 0) return shadowCanvas;

  const anchorY = croppedSource.offsetY + Math.max(0, croppedSource.height - 1);

  for (let localY = 0; localY < croppedSource.height; localY += 1) {
    const rowStart = localY * croppedSource.width;
    const sourceY = croppedSource.offsetY + localY;
    const heightAboveBase = Math.max(0, anchorY - sourceY);
    const projectedY = Math.max(0, anchorY - Math.floor(heightAboveBase / 2));
    const shearX = Math.floor(heightAboveBase / 2);

    if (projectedY >= canvasHeight) continue;

    for (let localX = 0; localX < croppedSource.width; localX += 1) {
      if (croppedSource.pixels[rowStart + localX] === 0) continue;
      const projectedX = croppedSource.offsetX + localX + shearX;
      if (projectedX < canvasWidth)
        shadowCanvas[projectedY * canvasWidth + projectedX] = TS_SHADOW_PALETTE_INDEX;
    }
  }

  return shadowCanvas;
}

/** Builds a `ShpInfoDto` snapshot from an in-memory web SHP document. */
function buildShpInfoDto(document: WebShpDocument): ShpInfoDto {
  const frames: ShpFrameMetaDto[] = document.frames.map((frameBuffer, index) => {
    const cropped = cropToBoundingBox(frameBuffer, document.width, document.height);
    if (!cropped) {
      return {
        index,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        compression: "raw",
      };
    }

    return {
      index,
      x: cropped.offsetX,
      y: cropped.offsetY,
      width: cropped.width,
      height: cropped.height,
      compression: "rle",
    };
  });

  return {
    shpId: document.shpId,
    name: document.name,
    path: document.path,
    width: document.width,
    height: document.height,
    frameCount: document.frames.length,
    hasPairedShadows: hasPairedShadows(document.frames),
    frames,
  };
}

/** Resolves an open web SHP document or throws a descriptive error. */
function requireShpDocument(shpId: number): WebShpDocument {
  const document = openShpDocuments.get(shpId);
  if (!document) throw new Error(`documento SHP ${shpId} não encontrado na sessão web`);
  return document;
}

/** Builds the effective 256-color table applying optional faction remap to indices `16..31`. */
function buildEffectiveColors(baseColors: RgbTuple[], remapRgb: RgbTuple | null): RgbTuple[] {
  if (!remapRgb) return baseColors;

  const remappedColors: RgbTuple[] = baseColors.slice();
  for (let step = 0; step < TS_REMAP_COUNT; step += 1) {
    const intensity = (TS_REMAP_COUNT - step) / TS_REMAP_COUNT;
    remappedColors[TS_REMAP_START + step] = [
      Math.min(255, Math.max(0, Math.round(remapRgb[0] * intensity))),
      Math.min(255, Math.max(0, Math.round(remapRgb[1] * intensity))),
      Math.min(255, Math.max(0, Math.round(remapRgb[2] * intensity))),
    ];
  }
  return remappedColors;
}

/** Computes the average RGB color of non-transparent pixels for the SHP frame `radarColor` header. */
function computeAverageRadarColor(pixels: Uint8Array): [number, number, number, number] {
  let sumRed = 0;
  let sumGreen = 0;
  let sumBlue = 0;
  let opaqueCount = 0;

  for (let index = 0; index < pixels.length; index += 1) {
    const paletteIndex = pixels[index];
    if (paletteIndex === 0) continue;
    const color = UNITTEM_COLORS[paletteIndex];
    sumRed += color[0];
    sumGreen += color[1];
    sumBlue += color[2];
    opaqueCount += 1;
  }

  if (opaqueCount === 0) return [0, 0, 0, 0];

  return [
    Math.floor(sumRed / opaqueCount),
    Math.floor(sumGreen / opaqueCount),
    Math.floor(sumBlue / opaqueCount),
    0,
  ];
}

/** Encodes cropped frame pixels using Westwood SHP compression (`raw`, `scanline`, or `rle`). */
function encodeFramePixels(
  pixels: Uint8Array,
  width: number,
  height: number,
  compression: ShpCompressionMode,
): Uint8Array {
  if (compression === "raw") return pixels;

  if (compression === "scanline") {
    const lineLength = width + 2;
    const output = new Uint8Array(lineLength * height);
    const view = new DataView(output.buffer);
    for (let row = 0; row < height; row += 1) {
      const targetOffset = row * lineLength;
      view.setUint16(targetOffset, lineLength, true);
      output.set(pixels.subarray(row * width, (row + 1) * width), targetOffset + 2);
    }
    return output;
  }

  /** Encodes each scanline with RLE-Zero (`0x00 <runLength>`) prefixed by its 2-byte total length. */
  const chunks: number[] = [];
  for (let row = 0; row < height; row += 1) {
    const rowStart = row * width;
    const lineHeaderOffset = chunks.length;
    chunks.push(0, 0);

    let column = 0;
    while (column < width) {
      const pixel = pixels[rowStart + column];
      if (pixel !== 0) {
        chunks.push(pixel);
        column += 1;
      } else {
        let runLength = 1;
        while (
          column + runLength < width &&
          pixels[rowStart + column + runLength] === 0 &&
          runLength < 255
        ) {
          runLength += 1;
        }
        chunks.push(0, runLength);
        column += runLength;
      }
    }

    const totalLineBytes = chunks.length - lineHeaderOffset;
    chunks[lineHeaderOffset] = totalLineBytes & 0xff;
    chunks[lineHeaderOffset + 1] = (totalLineBytes >> 8) & 0xff;
  }

  return new Uint8Array(chunks);
}

/** Maps a `ShpCompressionMode` string to the Westwood binary frame compression byte. */
function compressionToHeaderByte(compression: ShpCompressionMode): number {
  if (compression === "raw") return 0;
  if (compression === "scanline") return 2;
  return 3;
}

/** Serializes an in-memory web SHP document into a valid Tiberian Sun binary `.shp` buffer. */
function serializeShpBinary(
  document: WebShpDocument,
  compression: ShpCompressionMode,
): Uint8Array {
  interface PreparedFrame {
    x: number;
    y: number;
    width: number;
    height: number;
    compressionByte: number;
    radarColor: [number, number, number, number];
    encodedData: Uint8Array;
  }

  const preparedFrames: PreparedFrame[] = [];
  let totalPayloadSize = 0;
  const compressionByte = compressionToHeaderByte(compression);

  for (const frameCanvas of document.frames) {
    const cropped = cropToBoundingBox(frameCanvas, document.width, document.height);
    if (!cropped) {
      preparedFrames.push({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        compressionByte: 0,
        radarColor: [0, 0, 0, 0],
        encodedData: new Uint8Array(0),
      });
      continue;
    }

    const encodedData = encodeFramePixels(
      cropped.pixels,
      cropped.width,
      cropped.height,
      compression,
    );
    totalPayloadSize += encodedData.length;
    preparedFrames.push({
      x: cropped.offsetX,
      y: cropped.offsetY,
      width: cropped.width,
      height: cropped.height,
      compressionByte,
      radarColor: computeAverageRadarColor(cropped.pixels),
      encodedData,
    });
  }

  const frameCount = preparedFrames.length;
  const dataSectionStart = SHP_GLOBAL_HEADER_SIZE + frameCount * SHP_FRAME_HEADER_SIZE;
  const output = new Uint8Array(dataSectionStart + totalPayloadSize);
  const view = new DataView(output.buffer);

  view.setUint16(0, 0, true);
  view.setUint16(2, document.width, true);
  view.setUint16(4, document.height, true);
  view.setUint16(6, frameCount, true);

  let currentOffset = dataSectionStart;
  for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
    const frame = preparedFrames[frameIndex];
    const headerOffset = SHP_GLOBAL_HEADER_SIZE + frameIndex * SHP_FRAME_HEADER_SIZE;
    const dataOffset = frame.encodedData.length === 0 ? 0 : currentOffset;

    view.setUint16(headerOffset, frame.x, true);
    view.setUint16(headerOffset + 2, frame.y, true);
    view.setUint16(headerOffset + 4, frame.width, true);
    view.setUint16(headerOffset + 6, frame.height, true);
    output[headerOffset + 8] = frame.compressionByte;
    output[headerOffset + 12] = frame.radarColor[0];
    output[headerOffset + 13] = frame.radarColor[1];
    output[headerOffset + 14] = frame.radarColor[2];
    output[headerOffset + 15] = frame.radarColor[3];
    view.setUint32(headerOffset + 16, 0, true);
    view.setUint32(headerOffset + 20, dataOffset, true);

    if (frame.encodedData.length > 0) {
      output.set(frame.encodedData, currentOffset);
      currentOffset += frame.encodedData.length;
    }
  }

  return output;
}

/** Decodes a compression-2 (scanline-length) SHP frame payload into a `width * height` buffer. */
function decodeScanlineLength(frameData: Uint8Array, width: number, height: number): Uint8Array {
  const output = new Uint8Array(width * height);
  const view = new DataView(frameData.buffer, frameData.byteOffset, frameData.byteLength);
  let cursor = 0;

  for (let row = 0; row < height; row += 1) {
    if (cursor + 2 > frameData.length)
      throw new Error(`compressão 2 truncada no cabeçalho da linha ${row}`);

    const lineLength = view.getUint16(cursor, true);
    if (lineLength < 2)
      throw new Error(`comprimento de scanline inválido (${lineLength}) na linha ${row}`);

    const payloadLength = lineLength - 2;
    cursor += 2;
    if (cursor + payloadLength > frameData.length)
      throw new Error(`compressão 2 truncada nos dados da linha ${row}`);

    const copyLength = Math.min(payloadLength, width);
    output.set(frameData.subarray(cursor, cursor + copyLength), row * width);
    cursor += payloadLength;
  }

  return output;
}

/** Decodes a compression-3 (RLE-Zero) SHP frame payload into a `width * height` buffer. */
function decodeRleZero(frameData: Uint8Array, width: number, height: number): Uint8Array {
  const output = new Uint8Array(width * height);
  const view = new DataView(frameData.buffer, frameData.byteOffset, frameData.byteLength);
  let cursor = 0;

  for (let row = 0; row < height; row += 1) {
    if (cursor + 2 > frameData.length)
      throw new Error(`compressão 3 (RLE-Zero) truncada no cabeçalho da linha ${row}`);

    const lineLength = view.getUint16(cursor, true);
    if (lineLength < 2)
      throw new Error(`comprimento de scanline RLE inválido (${lineLength}) na linha ${row}`);

    const payloadLength = lineLength - 2;
    cursor += 2;
    const lineEnd = cursor + payloadLength;
    if (lineEnd > frameData.length)
      throw new Error(`compressão 3 (RLE-Zero) truncada nos dados da linha ${row}`);

    const rowStart = row * width;
    let column = 0;

    while (cursor < lineEnd) {
      const value = frameData[cursor];
      cursor += 1;

      if (value !== 0) {
        if (column < width) {
          output[rowStart + column] = value;
          column += 1;
        }
      } else {
        if (cursor >= lineEnd) throw new Error(`sequência RLE-Zero incompleta na linha ${row}`);
        const runLength = frameData[cursor];
        cursor += 1;
        column += Math.min(runLength, Math.max(0, width - column));
      }
    }
  }

  return output;
}

/** Decodes raw, scanline-length, or RLE-Zero SHP frame pixels matching `ts_formats::shp::codec`. */
function decodeShpFramePixels(
  frameData: Uint8Array,
  width: number,
  height: number,
  compressionByte: number,
): Uint8Array {
  const totalPixels = width * height;
  if (totalPixels === 0) return new Uint8Array(0);

  if (compressionByte === 0 || compressionByte === 1) {
    if (frameData.length < totalPixels)
      throw new Error(
        `frame SHP sem compressão truncado: esperado ${totalPixels} bytes, disponível ${frameData.length}`,
      );
    return frameData.slice(0, totalPixels);
  }
  if (compressionByte === 2) return decodeScanlineLength(frameData, width, height);
  if (compressionByte === 3) return decodeRleZero(frameData, width, height);

  throw new Error(`compressão SHP não suportada: ${compressionByte}`);
}

/**
 * Decodes a Tiberian Sun binary `.shp` buffer into full-canvas palette index frames,
 * matching `ts_formats::shp::ShpFile::from_bytes`.
 */
function decodeShpBinary(bytes: Uint8Array): {
  width: number;
  height: number;
  frames: Uint8Array[];
} {
  if (bytes.length < SHP_GLOBAL_HEADER_SIZE)
    throw new Error(
      `arquivo SHP menor que o cabeçalho mínimo de ${SHP_GLOBAL_HEADER_SIZE} bytes`,
    );

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const reservedZero = view.getUint16(0, true);
  if (reservedZero !== 0)
    throw new Error(
      `assinatura SHP TS inválida: primeiros 2 bytes esperados 0, encontrado ${reservedZero}`,
    );

  const width = view.getUint16(2, true);
  const height = view.getUint16(4, true);
  const frameCount = view.getUint16(6, true);

  const headerTableEnd = SHP_GLOBAL_HEADER_SIZE + frameCount * SHP_FRAME_HEADER_SIZE;
  if (bytes.length < headerTableEnd)
    throw new Error(
      `tabela de headers SHP truncada: esperado ${headerTableEnd} bytes, disponível ${bytes.length}`,
    );

  const frames: Uint8Array[] = [];
  for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
    const headerOffset = SHP_GLOBAL_HEADER_SIZE + frameIndex * SHP_FRAME_HEADER_SIZE;
    const frameX = view.getUint16(headerOffset, true);
    const frameY = view.getUint16(headerOffset + 2, true);
    const frameWidth = view.getUint16(headerOffset + 4, true);
    const frameHeight = view.getUint16(headerOffset + 6, true);
    const compressionByte = bytes[headerOffset + 8];
    const dataOffset = view.getUint32(headerOffset + 20, true);

    if (
      compressionByte !== 0 &&
      compressionByte !== 1 &&
      compressionByte !== 2 &&
      compressionByte !== 3
    ) {
      throw new Error(`compressão SHP não suportada: ${compressionByte}`);
    }

    const canvas = new Uint8Array(width * height);
    if (dataOffset === 0 || frameWidth === 0 || frameHeight === 0) {
      frames.push(canvas);
      continue;
    }

    if (dataOffset >= bytes.length)
      throw new Error(
        `offset (${dataOffset}) do frame ${frameIndex} excede tamanho do arquivo (${bytes.length})`,
      );

    const decodedPixels = decodeShpFramePixels(
      bytes.subarray(dataOffset),
      frameWidth,
      frameHeight,
      compressionByte,
    );

    /** Blits the cropped frame buffer into the full SHP canvas respecting canvas bounds. */
    for (let localY = 0; localY < frameHeight; localY += 1) {
      const targetY = frameY + localY;
      if (targetY >= height) break;
      const sourceRowStart = localY * frameWidth;
      const targetRowStart = targetY * width;
      for (let localX = 0; localX < frameWidth; localX += 1) {
        const targetX = frameX + localX;
        if (targetX >= width) break;
        canvas[targetRowStart + targetX] = decodedPixels[sourceRowStart + localX];
      }
    }

    frames.push(canvas);
  }

  return { width, height, frames };
}

/** Converts dialog file filter definitions into an HTML `<input accept>` extension list. */
function buildAcceptAttribute(filters?: DialogFileFilter[]): string {
  if (!filters || filters.length === 0) return "";
  const extensions: string[] = [];
  for (const filter of filters) {
    for (const rawExtension of filter.extensions) {
      const trimmed = rawExtension.trim();
      if (!trimmed || trimmed === "*") continue;
      extensions.push(trimmed.startsWith(".") ? trimmed : `.${trimmed}`);
    }
  }
  return extensions.join(",");
}

/** Extracts the base filename from a path string for browser downloads. */
function extractDownloadFileName(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const segments = normalized.split("/");
  const lastSegment = segments[segments.length - 1]?.trim();
  return lastSegment && lastSegment.length > 0 ? lastSegment : "building.shp";
}

/* ---------------------------- FALLBACK HANDLERS -------------------------- */

/** Opens an in-browser file picker and stores uploaded bytes under virtual `web-upload://` paths. */
export async function webOpenFileDialog(options?: {
  title?: string;
  filters?: DialogFileFilter[];
  multiple?: boolean;
  defaultPath?: string;
}): Promise<string | string[] | null> {
  if (typeof window === "undefined" || typeof window.document === "undefined") return null;

  return new Promise<string | string[] | null>((resolve) => {
    const fileInput = window.document.createElement("input");
    fileInput.type = "file";
    fileInput.style.display = "none";
    fileInput.multiple = Boolean(options?.multiple);

    const acceptAttribute = buildAcceptAttribute(options?.filters);
    if (acceptAttribute.length > 0) fileInput.accept = acceptAttribute;

    let settled = false;

    const cleanup = (): void => {
      fileInput.removeEventListener("change", handleChange);
      fileInput.removeEventListener("cancel", handleCancel);
      fileInput.remove();
    };

    const finish = (result: string | string[] | null): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const handleCancel = (): void => {
      finish(null);
    };

    const handleChange = async (): Promise<void> => {
      try {
        const selectedFiles = fileInput.files ? Array.from(fileInput.files) : [];
        if (selectedFiles.length === 0) {
          finish(null);
          return;
        }

        const virtualPaths: string[] = [];
        for (const file of selectedFiles) {
          const arrayBuffer = await file.arrayBuffer();
          const uploadId = nextUploadId;
          nextUploadId += 1;
          const virtualPath = `web-upload://${uploadId}/${file.name}`;
          pickedWebFiles.set(virtualPath, {
            name: file.name,
            bytes: new Uint8Array(arrayBuffer),
          });
          virtualPaths.push(virtualPath);
        }

        if (options?.multiple) finish(virtualPaths);
        else finish(virtualPaths[0] ?? null);
      } catch {
        finish(null);
      }
    };

    fileInput.addEventListener("change", handleChange);
    fileInput.addEventListener("cancel", handleCancel);
    window.document.body.appendChild(fileInput);
    fileInput.click();
  });
}

/** Lists all palettes registered in the browser fallback session. */
export async function webPalList(): Promise<PaletteSummaryDto[]> {
  return Array.from(loadedPalettes.values(), (palette) => ({
    palId: palette.palId,
    name: palette.name,
  }));
}

/** Returns the full 256-color RGB table for a loaded palette, falling back to `unittem.pal`. */
export async function webPalGet(palId: number): Promise<PaletteDto> {
  const palette = resolvePalette(palId);
  return {
    palId: palette.palId,
    name: palette.name,
    colors: palette.colors.slice(),
  };
}

/** Loads a `.pal` file (Westwood 6-bit 768B or JASC-PAL) from the in-memory browser upload store. */
export async function webPalLoadFile(path: string): Promise<PaletteDto> {
  const entry = pickedWebFiles.get(path);
  if (!entry) throw new Error(`arquivo de paleta "${path}" não encontrado na sessão web`);

  const colors = isValidWestwoodPaletteBytes(entry.bytes)
    ? decodeWestwoodPaletteBytes(entry.bytes)
    : decodeJascPaletteText(new TextDecoder("utf-8").decode(entry.bytes));

  const palId = nextPaletteId;
  nextPaletteId += 1;

  const palette: PaletteDto = {
    palId,
    name: entry.name,
    colors,
  };
  loadedPalettes.set(palId, palette);

  return {
    palId: palette.palId,
    name: palette.name,
    colors: palette.colors.slice(),
  };
}

/** Selects `cameo.pal` for sidebar cameo sprites (`60x48` or icon filenames) and `unittem.pal` otherwise. */
export async function webPalAutoSelect(
  filename: string,
  width: number,
  height: number,
): Promise<PaletteDto | null> {
  const normalizedName = filename.toLowerCase();
  const isCameoSprite =
    (width === 60 && height === 48) ||
    normalizedName.endsWith("icon.shp") ||
    normalizedName.endsWith("icnh.shp") ||
    normalizedName.includes("cameo");

  if (isCameoSprite) return webPalGet(CAMEO_PALETTE_ID);
  return webPalGet(UNITTEM_PALETTE_ID);
}

/** Returns an empty list of local game installations in browser-only mode. */
export async function webGameDetectInstalls(): Promise<DetectedGameInstallDto[]> {
  return [];
}

/** Returns a synthetic game status containing all palettes loaded in the browser fallback session. */
export async function webGameGetStatus(): Promise<GameStatusDto> {
  return {
    gameDir: null,
    indexedFilesCount: 0,
    palettes: Array.from(loadedPalettes.values(), (palette) => ({
      palId: palette.palId,
      name: palette.name,
    })),
    mixFiles: [],
  };
}

/** Decodes a `.shp` file from the in-memory browser upload store and registers it as an open document. */
export async function webShpOpenFile(path: string): Promise<ShpInfoDto> {
  const entry = pickedWebFiles.get(path);
  if (!entry) throw new Error(`arquivo SHP "${path}" não encontrado na sessão web`);

  const decoded = decodeShpBinary(entry.bytes);
  const shpId = nextShpId;
  nextShpId += 1;

  const document: WebShpDocument = {
    shpId,
    name: entry.name,
    path: null,
    width: decoded.width,
    height: decoded.height,
    frames: decoded.frames,
  };

  openShpDocuments.set(shpId, document);
  persistShpDocument(document);
  return buildShpInfoDto(document);
}

/** Creates an in-memory SHP document, restoring persisted frames when dimensions and count match. */
export async function webShpCreateNew(
  name: string,
  width: number,
  height: number,
  frameCount: number,
): Promise<ShpInfoDto> {
  if (width <= 0 || height <= 0) throw new Error("dimensões do SHP devem ser maiores que zero");

  const effectiveFrameCount = Math.max(1, Math.floor(frameCount));
  const restoredFrames = tryRestoreMatchingFrames(width, height, effectiveFrameCount);
  const frames =
    restoredFrames ??
    Array.from({ length: effectiveFrameCount }, () => new Uint8Array(width * height));

  const shpId = nextShpId;
  nextShpId += 1;

  const trimmedName = name.trim();
  const document: WebShpDocument = {
    shpId,
    name: trimmedName.length > 0 ? trimmedName : "untitled.shp",
    path: null,
    width,
    height,
    frames,
  };

  openShpDocuments.set(shpId, document);
  persistShpDocument(document);
  return buildShpInfoDto(document);
}

/** Removes an in-memory SHP document from the browser fallback session. */
export async function webShpClose(shpId: number): Promise<void> {
  openShpDocuments.delete(shpId);
}

/** Returns a copy of the full-canvas palette index buffer (`width * height`) for a frame. */
export async function webShpGetFrameIndices(
  shpId: number,
  frameIndex: number,
): Promise<Uint8Array> {
  const document = requireShpDocument(shpId);
  const framePixels = document.frames[frameIndex];
  if (!framePixels) throw new Error(`frame ${frameIndex} fora do intervalo`);
  return new Uint8Array(framePixels);
}

/** Updates a frame's full-canvas palette indices in memory and persists the document. */
export async function webShpUpdateFrameIndices(
  shpId: number,
  frameIndex: number,
  pixels: Uint8Array | number[],
): Promise<void> {
  const document = requireShpDocument(shpId);
  const expectedLength = document.width * document.height;
  if (pixels.length !== expectedLength)
    throw new Error(`buffer de índices possui ${pixels.length} bytes, esperado ${expectedLength}`);
  if (frameIndex < 0 || frameIndex >= document.frames.length)
    throw new Error(`frame ${frameIndex} fora do intervalo`);

  document.frames[frameIndex] =
    pixels instanceof Uint8Array ? new Uint8Array(pixels) : Uint8Array.from(pixels);
  persistShpDocument(document);
}

/** Renders a SHP frame to RGBA8888 using the selected palette and optional faction remap. */
export async function webShpRenderFrame(
  shpId: number,
  frameIndex: number,
  palId: number,
  remapRgb: RgbTuple | null,
): Promise<Uint8Array> {
  const document = requireShpDocument(shpId);
  const framePixels = document.frames[frameIndex];
  if (!framePixels) throw new Error(`frame ${frameIndex} fora do intervalo`);

  const palette = resolvePalette(palId);
  const effectiveColors = buildEffectiveColors(palette.colors, remapRgb);
  const rgba = new Uint8Array(document.width * document.height * 4);

  for (let pixelIndex = 0; pixelIndex < framePixels.length; pixelIndex += 1) {
    const paletteIndex = framePixels[pixelIndex];
    if (paletteIndex === 0) continue;

    const color = effectiveColors[paletteIndex];
    const rgbaOffset = pixelIndex * 4;
    rgba[rgbaOffset] = color[0];
    rgba[rgbaOffset + 1] = color[1];
    rgba[rgbaOffset + 2] = color[2];
    rgba[rgbaOffset + 3] = 255;
  }

  return rgba;
}

/** Applies a structural frame operation and persists the updated SHP document. */
export async function webShpFrameOp(shpId: number, op: ShpFrameOp): Promise<ShpInfoDto> {
  const document = requireShpDocument(shpId);
  const pixelCount = document.width * document.height;

  switch (op.type) {
    case "addEmpty": {
      document.frames.push(new Uint8Array(pixelCount));
      break;
    }
    case "duplicate": {
      const sourceFrame = document.frames[op.index];
      if (!sourceFrame) throw new Error(`frame ${op.index} fora do intervalo`);
      document.frames.splice(op.index + 1, 0, new Uint8Array(sourceFrame));
      break;
    }
    case "delete": {
      if (op.index < 0 || op.index >= document.frames.length)
        throw new Error(`frame ${op.index} fora do intervalo`);
      if (document.frames.length === 1) document.frames[0] = new Uint8Array(pixelCount);
      else document.frames.splice(op.index, 1);
      break;
    }
    case "mirrorHorizontal": {
      const sourceFrame = document.frames[op.index];
      if (!sourceFrame) throw new Error(`frame ${op.index} fora do intervalo`);
      const mirrored = new Uint8Array(pixelCount);
      for (let row = 0; row < document.height; row += 1) {
        const rowOffset = row * document.width;
        for (let column = 0; column < document.width; column += 1) {
          mirrored[rowOffset + (document.width - 1 - column)] = sourceFrame[rowOffset + column];
        }
      }
      document.frames[op.index] = mirrored;
      break;
    }
    case "mirrorVertical": {
      const sourceFrame = document.frames[op.index];
      if (!sourceFrame) throw new Error(`frame ${op.index} fora do intervalo`);
      const mirrored = new Uint8Array(pixelCount);
      for (let row = 0; row < document.height; row += 1) {
        const sourceRowStart = row * document.width;
        const targetRowStart = (document.height - 1 - row) * document.width;
        mirrored.set(
          sourceFrame.subarray(sourceRowStart, sourceRowStart + document.width),
          targetRowStart,
        );
      }
      document.frames[op.index] = mirrored;
      break;
    }
    case "generateAutoShadow": {
      const sourceFrame = document.frames[op.sourceIndex];
      if (!sourceFrame) throw new Error(`frame ${op.sourceIndex} fora do intervalo`);

      const shadowCanvas = generateIsometricShadowCanvas(
        sourceFrame,
        document.width,
        document.height,
      );
      const pairedTarget = resolveShadowFrameIndex(op.sourceIndex, document.frames.length);

      if (hasPairedShadows(document.frames)) {
        if (pairedTarget !== null) document.frames[pairedTarget] = shadowCanvas;
        else document.frames.push(shadowCanvas);
      } else if (pairedTarget !== null && isCanvasFrameEmpty(document.frames[pairedTarget]))
        document.frames[pairedTarget] = shadowCanvas;
      else document.frames.push(shadowCanvas);
      break;
    }
  }

  persistShpDocument(document);
  return buildShpInfoDto(document);
}

/** Returns a default filename when saving from browser-only mode without native dialogs. */
export async function webSaveFileDialog(options?: {
  title?: string;
  filters?: DialogFileFilter[];
  defaultPath?: string;
}): Promise<string | null> {
  return options?.defaultPath ?? "building.shp";
}

/** Serializes the open SHP document to Westwood binary format and triggers a browser download. */
export async function webShpSave(
  shpId: number,
  path: string,
  compression: ShpCompressionMode,
): Promise<void> {
  const document = requireShpDocument(shpId);
  const binaryBytes = serializeShpBinary(document, compression);
  const fileName = extractDownloadFileName(path);

  document.name = fileName;
  document.path = path;
  persistShpDocument(document);

  if (typeof window === "undefined" || typeof window.document === "undefined") return;

  const binaryBlob = new Blob([binaryBytes.buffer as ArrayBuffer], {
    type: "application/octet-stream",
  });
  const objectUrl = URL.createObjectURL(binaryBlob);
  const downloadAnchor = window.document.createElement("a");
  downloadAnchor.href = objectUrl;
  downloadAnchor.download = fileName;
  window.document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
  URL.revokeObjectURL(objectUrl);
}

/** Rejects direct MIX write-back in browser-only development mode. */
export async function webShpSaveToMix(
  _shpId: number,
  _mixId: number,
  _entryId: number,
  _compression: ShpCompressionMode,
): Promise<MixInfoDto> {
  throw new Error(
    "Salvar SHP diretamente em arquivos .mix não é suportado no modo navegador dev; utilize o aplicativo desktop Tauri.",
  );
}

/** Rejects direct MIX write-back for INI files in browser-only development mode. */
export async function webIniSaveToMix(
  _iniId: number,
  _mixId: number,
  _entryId: number,
): Promise<MixInfoDto> {
  throw new Error(
    "Salvar INI diretamente em arquivos .mix não é suportado no modo navegador dev; utilize o aplicativo desktop Tauri.",
  );
}

/** Rejects direct MIX write-back for VXL files in browser-only development mode. */
export async function webVxlSaveToMix(
  _vxlId: number,
  _mixId: number,
  _entryId: number,
): Promise<MixInfoDto> {
  throw new Error(
    "Salvar VXL diretamente em arquivos .mix não é suportado no modo navegador dev; utilize o aplicativo desktop Tauri.",
  );
}

/** Rejects in-place MIX entry replacement in browser-only development mode. */
export async function webMixReplaceEntryContent(
  _targetMixId: number,
  _targetEntryId: number,
  _source: ReplaceMixEntrySourceDto,
): Promise<MixInfoDto> {
  throw new Error(
    "Substituir conteúdo de entradas em arquivos .mix não é suportado no modo navegador dev; utilize o aplicativo desktop Tauri.",
  );
}

/** Rejects in-place host file content replacement in browser-only development mode. */
export async function webFsReplaceFileContent(
  _targetPath: string,
  _source: ReplaceMixEntrySourceDto,
): Promise<string> {
  throw new Error(
    "Substituir conteúdo de arquivos em disco não é suportado no modo navegador dev; utilize o aplicativo desktop Tauri.",
  );
}
