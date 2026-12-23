import { invoke } from "@tauri-apps/api/core";
import type {
  DialogFileFilter,
  MixInfoDto,
  PaletteDto,
  PaletteSummaryDto,
  RgbTuple,
  ShpCompressionMode,
  ShpDitherMode,
  ShpFrameOp,
  ShpInfoDto,
  ShpThumbnailResult,
} from "../../types/ipc";

/** Converts a Tauri binary IPC response (`ArrayBuffer` or `number[]`) into a `Uint8Array`. */
function toUint8Array(payload: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (payload instanceof Uint8Array) return payload;
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  return new Uint8Array(payload);
}

/**
 * Decodes the binary thumbnail format returned by `shp_mix_thumbnail`:
 * 4-byte little-endian `[u16 width, u16 height]` header followed by raw RGBA pixels.
 */
export function decodeThumbnailBuffer(payload: ArrayBuffer | Uint8Array | number[]): ShpThumbnailResult {
  const bytes = toUint8Array(payload);
  if (bytes.byteLength < 4) return { width: 0, height: 0, rgba: new Uint8Array(0) };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(0, true);
  const height = view.getUint16(2, true);
  const rgba = bytes.subarray(4);

  return { width, height, rgba };
}

/** Opens a native single-file or multi-file picker via `tauri-plugin-dialog`. */
export async function openFileDialog(options?: {
  title?: string;
  filters?: DialogFileFilter[];
  multiple?: boolean;
  defaultPath?: string;
}): Promise<string | string[] | null> {
  return invoke<string | string[] | null>("plugin:dialog|open", {
    options: {
      title: options?.title,
      filters: options?.filters,
      multiple: options?.multiple ?? false,
      directory: false,
      defaultPath: options?.defaultPath,
    },
  });
}

/** Opens a native save-file dialog via `tauri-plugin-dialog`. */
export async function saveFileDialog(options?: {
  title?: string;
  filters?: DialogFileFilter[];
  defaultPath?: string;
}): Promise<string | null> {
  return invoke<string | null>("plugin:dialog|save", {
    options: {
      title: options?.title,
      filters: options?.filters,
      defaultPath: options?.defaultPath,
    },
  });
}

/** Opens a native directory picker via `tauri-plugin-dialog`. */
export async function openDirectoryDialog(options?: {
  title?: string;
  defaultPath?: string;
}): Promise<string | null> {
  const result = await invoke<string | string[] | null>("plugin:dialog|open", {
    options: {
      title: options?.title,
      directory: true,
      multiple: false,
      defaultPath: options?.defaultPath,
    },
  });

  if (Array.isArray(result)) return result[0] ?? null;
  return result;
}

/* -------------------------------- MIX IPC -------------------------------- */

/** Opens a `.mix` archive from disk and registers it in backend state. */
export async function mixOpen(path: string): Promise<MixInfoDto> {
  return invoke<MixInfoDto>("mix_open", { path });
}

/** Opens a nested `.mix` archive stored as an entry inside an already loaded MIX. */
export async function mixOpenNested(mixId: number, entryId: number): Promise<MixInfoDto> {
  return invoke<MixInfoDto>("mix_open_nested", { mixId, entryId });
}

/** Releases a loaded MIX archive from backend memory. */
export async function mixClose(mixId: number): Promise<void> {
  await invoke<void>("mix_close", { mixId });
}

/** Extracts a single MIX entry to the given destination file path. */
export async function mixExtractEntry(
  mixId: number,
  entryId: number,
  destPath: string,
): Promise<void> {
  await invoke<void>("mix_extract_entry", { mixId, entryId, destPath });
}

/** Extracts every entry of a MIX archive into `destDir` and returns the extracted count. */
export async function mixExtractAll(mixId: number, destDir: string): Promise<number> {
  return invoke<number>("mix_extract_all", { mixId, destDir });
}

/** Packs all files from `inputDir` into a new `.mix` archive and returns the packed file count. */
export async function mixPack(
  inputDir: string,
  outputPath: string,
  includeLmd: boolean,
  includeChecksum: boolean,
): Promise<number> {
  return invoke<number>("mix_pack", {
    inputDir,
    outputPath,
    includeLmd,
    includeChecksum,
  });
}

/** Reads raw bytes of a MIX entry over binary IPC. */
export async function mixReadEntryBytes(mixId: number, entryId: number): Promise<Uint8Array> {
  const payload = await invoke<ArrayBuffer | number[]>("mix_read_entry_bytes", {
    mixId,
    entryId,
  });
  return toUint8Array(payload);
}

/* ------------------------------ PALETTE IPC ------------------------------ */

/** Lists all palettes currently loaded in backend memory. */
export async function palList(): Promise<PaletteSummaryDto[]> {
  return invoke<PaletteSummaryDto[]>("pal_list");
}

/** Fetches the full 256-color RGB table for a loaded palette. */
export async function palGet(palId: number): Promise<PaletteDto> {
  return invoke<PaletteDto>("pal_get", { palId });
}

/** Loads a `.pal` file (Westwood 768B or JASC-PAL) from disk. */
export async function palLoadFile(path: string): Promise<PaletteDto> {
  return invoke<PaletteDto>("pal_load_file", { path });
}

/** Loads a `.pal` entry directly from an open MIX archive. */
export async function palLoadFromMix(mixId: number, entryId: number): Promise<PaletteDto> {
  return invoke<PaletteDto>("pal_load_from_mix", { mixId, entryId });
}

/* -------------------------------- SHP IPC -------------------------------- */

/** Opens a standalone `.shp` file from disk. */
export async function shpOpenFile(path: string): Promise<ShpInfoDto> {
  return invoke<ShpInfoDto>("shp_open_file", { path });
}

/** Opens a `.shp` entry directly from an open MIX archive. */
export async function shpOpenFromMix(mixId: number, entryId: number): Promise<ShpInfoDto> {
  return invoke<ShpInfoDto>("shp_open_from_mix", { mixId, entryId });
}

/** Creates a blank in-memory SHP document with the requested dimensions and frame count. */
export async function shpCreateNew(
  name: string,
  width: number,
  height: number,
  frameCount: number,
): Promise<ShpInfoDto> {
  return invoke<ShpInfoDto>("shp_create_new", { name, width, height, frameCount });
}

/** Closes and releases an open SHP document from backend memory. */
export async function shpClose(shpId: number): Promise<void> {
  await invoke<void>("shp_close", { shpId });
}

/** Renders a SHP frame to raw RGBA bytes (`width * height * 4`) using the chosen palette and optional remap. */
export async function shpRenderFrame(
  shpId: number,
  frameIndex: number,
  palId: number,
  remapRgb: RgbTuple | null,
): Promise<Uint8Array> {
  const payload = await invoke<ArrayBuffer | number[]>("shp_render_frame", {
    shpId,
    frameIndex,
    palId,
    remapRgb,
  });
  return toUint8Array(payload);
}

/** Fetches the full-canvas palette indices (`width * height`, values `0..255`) for a SHP frame. */
export async function shpGetFrameIndices(
  shpId: number,
  frameIndex: number,
): Promise<Uint8Array> {
  const payload = await invoke<ArrayBuffer | number[]>("shp_get_frame_indices", {
    shpId,
    frameIndex,
  });
  return toUint8Array(payload);
}

/** Commits updated full-canvas palette indices for a SHP frame back to backend state. */
export async function shpUpdateFrameIndices(
  shpId: number,
  frameIndex: number,
  pixels: Uint8Array | number[],
): Promise<void> {
  const serializedPixels = pixels instanceof Uint8Array ? Array.from(pixels) : pixels;
  await invoke<void>("shp_update_frame_indices", {
    shpId,
    frameIndex,
    pixels: serializedPixels,
  });
}

/** Executes a structural frame mutation (add, duplicate, delete, mirror, auto-shadow) on a SHP document. */
export async function shpFrameOp(shpId: number, op: ShpFrameOp): Promise<ShpInfoDto> {
  return invoke<ShpInfoDto>("shp_frame_op", { shpId, op });
}

/** Saves an open SHP document to disk using the specified compression mode. */
export async function shpSave(
  shpId: number,
  path: string,
  compression: ShpCompressionMode,
): Promise<void> {
  await invoke<void>("shp_save", { shpId, path, compression });
}

/** Imports one or more PNG files into a new quantized SHP document using the active palette. */
export async function shpImportPng(
  paths: string[],
  palId: number,
  dither: ShpDitherMode,
  lockRemap: boolean,
): Promise<ShpInfoDto> {
  return invoke<ShpInfoDto>("shp_import_png", { paths, palId, dither, lockRemap });
}

/** Exports every frame of an open SHP document as PNG files into `outDir` and returns the exported count. */
export async function shpExportPng(
  shpId: number,
  palId: number,
  outDir: string,
  remapRgb: RgbTuple | null,
): Promise<number> {
  return invoke<number>("shp_export_png", { shpId, palId, outDir, remapRgb });
}

/** Fetches and decodes the first non-empty frame thumbnail of a SHP entry inside a MIX archive. */
export async function shpMixThumbnail(
  mixId: number,
  entryId: number,
  palId: number,
): Promise<ShpThumbnailResult> {
  const payload = await invoke<ArrayBuffer | number[]>("shp_mix_thumbnail", {
    mixId,
    entryId,
    palId,
  });
  return decodeThumbnailBuffer(payload);
}
