import { invoke } from "@tauri-apps/api/core";
import type {
  DetectedGameInstallDto,
  DialogFileFilter,
  DirectoryListingDto,
  GameStatusDto,
  HvaMatrix3x4,
  IniDiagnosticDto,
  IniInfoDto,
  IniSectionDto,
  MixInfoDto,
  ModBuildReportDto,
  ModIniMode,
  ModManifestDto,
  ModProjectFileDto,
  ModProjectStatusDto,
  ModSyncStatusDto,
  PalBatchExportResultDto,
  PaletteDto,
  PaletteSummaryDto,
  ReplaceMixEntrySourceDto,
  RgbTuple,
  ShpCompressionMode,
  ShpDitherMode,
  ShpFrameOp,
  ShpInfoDto,
  ShpThumbnailResult,
  TmpInfoDto,
  TmpRenderResult,
  VxlEditOp,
  VxlInfoDto,
  VxlSectionMetaDto,
} from "../../types/ipc";

/** Converts a Tauri binary IPC response (`ArrayBuffer` or `number[]`) into a `Uint8Array`. */
function toUint8Array(payload: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (payload instanceof Uint8Array) return payload;
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  return new Uint8Array(payload);
}

/** Returns true when running in Vite dev server outside a Tauri desktop WebView. */
export function isWebFallbackActive(): boolean {
  return import.meta.env.DEV && typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);
}

/** Clears the persisted SHP draft in browser-only development mode. */
export async function clearWebFallbackShp(): Promise<void> {
  if (!isWebFallbackActive()) return;
  const fallback = await import("./webFallback");
  fallback.clearStoredShp();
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
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webOpenFileDialog(options);
  }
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
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webSaveFileDialog(options);
  }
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

/** Atomically inserts or replaces disk files inside a loaded `.mix` archive and returns its updated metadata. */
export async function mixInsertFiles(mixId: number, filePaths: string[]): Promise<MixInfoDto> {
  return invoke<MixInfoDto>("mix_insert_files", { mixId, filePaths });
}

/** Removes selected entries from a loaded `.mix` archive and returns its updated metadata. */
export async function mixDeleteEntries(mixId: number, entryIds: number[]): Promise<MixInfoDto> {
  return invoke<MixInfoDto>("mix_delete_entries", { mixId, entryIds });
}

/** Extracts selected entries of a MIX archive into `destDir` and returns the extracted count. */
export async function mixExtractEntries(
  mixId: number,
  entryIds: number[],
  destDir: string,
): Promise<number> {
  return invoke<number>("mix_extract_entries", { mixId, entryIds, destDir });
}

/** Atomically copies selected entries from one loaded `.mix` archive into another on disk. */
export async function mixCopyEntries(
  sourceMixId: number,
  entryIds: number[],
  targetMixId: number,
): Promise<MixInfoDto> {
  return invoke<MixInfoDto>("mix_copy_entries", { sourceMixId, entryIds, targetMixId });
}

/** Atomically renames a single entry inside a loaded `.mix` archive and returns its updated metadata. */
export async function mixRenameEntry(
  mixId: number,
  entryId: number,
  newName: string,
): Promise<MixInfoDto> {
  return invoke<MixInfoDto>("mix_rename_entry", { mixId, entryId, newName });
}

/** Atomically duplicates selected entries inside a loaded `.mix` archive and returns its updated metadata. */
export async function mixDuplicateEntries(
  mixId: number,
  entryIds: number[],
): Promise<MixInfoDto> {
  return invoke<MixInfoDto>("mix_duplicate_entries", { mixId, entryIds });
}

/** Atomically replaces only the binary payload of an existing MIX entry while keeping its name and ID. */
export async function mixReplaceEntryContent(
  targetMixId: number,
  targetEntryId: number,
  source: ReplaceMixEntrySourceDto,
): Promise<MixInfoDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webMixReplaceEntryContent(targetMixId, targetEntryId, source);
  }
  return invoke<MixInfoDto>("mix_replace_entry_content", {
    targetMixId,
    targetEntryId,
    source,
  });
}

/* ---------------------------- FILESYSTEM IPC ----------------------------- */

/** Lists subdirectories and files inside a host filesystem path for the Explorer pane. */
export async function fsListDirectory(path: string): Promise<DirectoryListingDto> {
  return invoke<DirectoryListingDto>("fs_list_directory", { path });
}

/** Deletes one or more files from the host filesystem and returns the deleted count. */
export async function fsDeleteFiles(paths: string[]): Promise<number> {
  return invoke<number>("fs_delete_files", { paths });
}

/** Copies host filesystem files into `destDir` and returns the copied file count. */
export async function fsCopyFiles(sourcePaths: string[], destDir: string): Promise<number> {
  return invoke<number>("fs_copy_files", { sourcePaths, destDir });
}

/** Renames a file or directory on the host filesystem and returns its updated absolute path. */
export async function fsRenameEntry(path: string, newName: string): Promise<string> {
  return invoke<string>("fs_rename_entry", { path, newName });
}

/** Duplicates one or more files on the host filesystem and returns the created file paths. */
export async function fsDuplicateFiles(paths: string[]): Promise<string[]> {
  return invoke<string[]>("fs_duplicate_files", { paths });
}

/** Atomically replaces only the binary content of an existing host file while preserving its path and filename. */
export async function fsReplaceFileContent(
  targetPath: string,
  source: ReplaceMixEntrySourceDto,
): Promise<string> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webFsReplaceFileContent(targetPath, source);
  }
  return invoke<string>("fs_replace_file_content", { targetPath, source });
}

/* ------------------------------ PALETTE IPC ------------------------------ */

/** Lists all palettes currently loaded in backend memory. */
export async function palList(): Promise<PaletteSummaryDto[]> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webPalList();
  }
  return invoke<PaletteSummaryDto[]>("pal_list");
}

/** Fetches the full 256-color RGB table for a loaded palette. */
export async function palGet(palId: number): Promise<PaletteDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webPalGet(palId);
  }
  return invoke<PaletteDto>("pal_get", { palId });
}

/** Loads a `.pal` file (Westwood 768B or JASC-PAL) from disk. */
export async function palLoadFile(path: string): Promise<PaletteDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webPalLoadFile(path);
  }
  return invoke<PaletteDto>("pal_load_file", { path });
}

/** Loads a `.pal` entry directly from an open MIX archive. */
export async function palLoadFromMix(mixId: number, entryId: number): Promise<PaletteDto> {
  return invoke<PaletteDto>("pal_load_from_mix", { mixId, entryId });
}

/** Exports all loaded palettes as `.pal` files into `destDir`. */
export async function palExportAll(destDir: string): Promise<PalBatchExportResultDto> {
  return invoke<PalBatchExportResultDto>("pal_export_all", { destDir });
}

/* -------------------------------- SHP IPC -------------------------------- */

/** Opens a standalone `.shp` file from disk. */
export async function shpOpenFile(path: string): Promise<ShpInfoDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpOpenFile(path);
  }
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
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpCreateNew(name, width, height, frameCount);
  }
  return invoke<ShpInfoDto>("shp_create_new", { name, width, height, frameCount });
}

/** Closes and releases an open SHP document from backend memory. */
export async function shpClose(shpId: number): Promise<void> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpClose(shpId);
  }
  await invoke<void>("shp_close", { shpId });
}

/** Renders a SHP frame to raw RGBA bytes (`width * height * 4`) using the chosen palette and optional remap. */
export async function shpRenderFrame(
  shpId: number,
  frameIndex: number,
  palId: number,
  remapRgb: RgbTuple | null,
): Promise<Uint8Array> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpRenderFrame(shpId, frameIndex, palId, remapRgb);
  }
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
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpGetFrameIndices(shpId, frameIndex);
  }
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
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpUpdateFrameIndices(shpId, frameIndex, pixels);
  }
  const serializedPixels = pixels instanceof Uint8Array ? Array.from(pixels) : pixels;
  await invoke<void>("shp_update_frame_indices", {
    shpId,
    frameIndex,
    pixels: serializedPixels,
  });
}

/** Executes a structural frame mutation (add, duplicate, delete, mirror, auto-shadow) on a SHP document. */
export async function shpFrameOp(shpId: number, op: ShpFrameOp): Promise<ShpInfoDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpFrameOp(shpId, op);
  }
  return invoke<ShpInfoDto>("shp_frame_op", { shpId, op });
}

/** Saves an open SHP document to disk using the specified compression mode. */
export async function shpSave(
  shpId: number,
  path: string,
  compression: ShpCompressionMode,
): Promise<void> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpSave(shpId, path, compression);
  }
  await invoke<void>("shp_save", { shpId, path, compression });
}

/** Saves an open SHP document back into its origin MIX archive entry and returns updated MIX metadata. */
export async function shpSaveToMix(
  shpId: number,
  mixId: number,
  entryId: number,
  compression: ShpCompressionMode,
): Promise<MixInfoDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webShpSaveToMix(shpId, mixId, entryId, compression);
  }
  return invoke<MixInfoDto>("shp_save_to_mix", { shpId, mixId, entryId, compression });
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

/* ---------------------------- GAME & VFS IPC ----------------------------- */

/** Scans common installation paths for local Tiberian Sun / Firestorm directories. */
export async function gameDetectInstalls(): Promise<DetectedGameInstallDto[]> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webGameDetectInstalls();
  }
  return invoke<DetectedGameInstallDto[]>("game_detect_installs");
}

/** Configures the active game directory, indexes its MIX archives in the VFS, and registers all `.pal` files. */
export async function gameSetDirectory(path: string): Promise<GameStatusDto> {
  return invoke<GameStatusDto>("game_set_directory", { path });
}

/** Returns the current game directory, VFS index count, and registered palettes. */
export async function gameGetStatus(): Promise<GameStatusDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webGameGetStatus();
  }
  return invoke<GameStatusDto>("game_get_status");
}

/** Selects the recommended palette for a SHP sprite based on filename and dimensions, or `null` if unavailable. */
export async function palAutoSelect(
  filename: string,
  width: number,
  height: number,
): Promise<PaletteDto | null> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webPalAutoSelect(filename, width, height);
  }
  return invoke<PaletteDto | null>("pal_auto_select", { filename, width, height });
}

/** Resolves a SHP asset by name from the game VFS or open MIX archives and opens it as a SHP document. */
export async function vfsOpenAssetAsShp(assetName: string): Promise<ShpInfoDto> {
  return invoke<ShpInfoDto>("vfs_open_asset_as_shp", { assetName });
}

/** Resolves an INI asset by name from the game VFS or open MIX archives and opens it as an INI document. */
export async function vfsOpenAssetAsIni(assetName: string): Promise<IniInfoDto> {
  return invoke<IniInfoDto>("vfs_open_asset_as_ini", { assetName });
}

/** Resolves a VXL asset (and matching `.hva` when present) from the game VFS or open MIX archives. */
export async function vfsOpenAssetAsVxl(assetName: string): Promise<VxlInfoDto> {
  return invoke<VxlInfoDto>("vfs_open_asset_as_vxl", { assetName });
}

/* -------------------------------- INI IPC -------------------------------- */

/** Opens a standalone `.ini` file from disk and parses its sections. */
export async function iniOpenFile(path: string): Promise<IniInfoDto> {
  return invoke<IniInfoDto>("ini_open_file", { path });
}

/** Opens an `.ini` entry directly from an open MIX archive. */
export async function iniOpenFromMix(mixId: number, entryId: number): Promise<IniInfoDto> {
  return invoke<IniInfoDto>("ini_open_from_mix", { mixId, entryId });
}

/** Updates an open INI document's text in backend state and returns its refreshed section outline. */
export async function iniUpdateContent(
  iniId: number,
  content: string,
): Promise<IniSectionDto[]> {
  return invoke<IniSectionDto[]>("ini_update_content", { iniId, content });
}

/** Saves an open INI document to disk at the given path. */
export async function iniSave(iniId: number, path: string): Promise<void> {
  await invoke<void>("ini_save", { iniId, path });
}

/** Saves an open INI document back into its origin MIX archive entry and returns updated MIX metadata. */
export async function iniSaveToMix(
  iniId: number,
  mixId: number,
  entryId: number,
): Promise<MixInfoDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webIniSaveToMix(iniId, mixId, entryId);
  }
  return invoke<MixInfoDto>("ini_save_to_mix", { iniId, mixId, entryId });
}

/** Closes and releases an open INI document from backend memory. */
export async function iniClose(iniId: number): Promise<void> {
  await invoke<void>("ini_close", { iniId });
}

/** Runs cross-file INI validation (including VFS asset checks and Frame Budget) for an open INI document. */
export async function iniValidate(iniId: number): Promise<IniDiagnosticDto[]> {
  return invoke<IniDiagnosticDto[]>("ini_validate", { iniId });
}

/* ------------------------------ VXL / HVA IPC ---------------------------- */

/** Opens a standalone `.vxl` file from disk and auto-loads a sibling `.hva` animation if present. */
export async function vxlOpenFile(path: string): Promise<VxlInfoDto> {
  return invoke<VxlInfoDto>("vxl_open_file", { path });
}

/** Opens a `.vxl` entry directly from an open MIX archive and auto-loads its `.hva` if available. */
export async function vxlOpenFromMix(mixId: number, entryId: number): Promise<VxlInfoDto> {
  return invoke<VxlInfoDto>("vxl_open_from_mix", { mixId, entryId });
}

/** Creates a blank in-memory VXL model with the requested grid dimensions and palette. */
export async function vxlCreateNew(
  name: string,
  cx: number,
  cy: number,
  cz: number,
  palId: number,
): Promise<VxlInfoDto> {
  return invoke<VxlInfoDto>("vxl_create_new", { name, cx, cy, cz, palId });
}

/** Closes and releases an open VXL document from backend memory. */
export async function vxlClose(vxlId: number): Promise<void> {
  await invoke<void>("vxl_close", { vxlId });
}

/**
 * Fetches packed voxel tuples for a VXL section over binary IPC:
 * 5 bytes per voxel `[x, y, z, color, normal]`.
 */
export async function vxlGetSectionVoxels(
  vxlId: number,
  sectionIndex: number,
): Promise<Uint8Array> {
  const payload = await invoke<ArrayBuffer | number[]>("vxl_get_section_voxels", {
    vxlId,
    sectionIndex,
  });
  return toUint8Array(payload);
}

/** Fetches the `3×4` transformation matrices for all sections at a specific HVA animation frame. */
export async function vxlGetHvaFrame(
  vxlId: number,
  frameIndex: number,
): Promise<HvaMatrix3x4[]> {
  return invoke<HvaMatrix3x4[]>("vxl_get_hva_frame", { vxlId, frameIndex });
}

/** Applies a batch of voxel add/remove/paint operations and optionally recalculates TS surface normals. */
export async function vxlEditVoxels(
  vxlId: number,
  sectionIndex: number,
  ops: VxlEditOp[],
  autoNormals: boolean,
): Promise<VxlSectionMetaDto> {
  return invoke<VxlSectionMetaDto>("vxl_edit_voxels", {
    vxlId,
    sectionIndex,
    ops,
    autoNormals,
  });
}

/** Recalculates the 36 Tiberian Sun surface normal indices for every voxel in the target section. */
export async function vxlRecalculateNormals(
  vxlId: number,
  sectionIndex: number,
): Promise<VxlSectionMetaDto> {
  return invoke<VxlSectionMetaDto>("vxl_recalculate_normals", { vxlId, sectionIndex });
}

/** Saves an open VXL document to disk at the given path. */
export async function vxlSave(vxlId: number, path: string): Promise<void> {
  await invoke<void>("vxl_save", { vxlId, path });
}

/** Saves an open VXL document back into its origin MIX archive entry and returns updated MIX metadata. */
export async function vxlSaveToMix(
  vxlId: number,
  mixId: number,
  entryId: number,
): Promise<MixInfoDto> {
  if (isWebFallbackActive()) {
    const fallback = await import("./webFallback");
    return fallback.webVxlSaveToMix(vxlId, mixId, entryId);
  }
  return invoke<MixInfoDto>("vxl_save_to_mix", { vxlId, mixId, entryId });
}

/** Imports an external MagicaVoxel `.vox` or Wavefront `.obj` file into a new quantized VXL document. */
export async function vxlImportExternal(
  path: string,
  palId: number,
  maxDim: number,
): Promise<VxlInfoDto> {
  return invoke<VxlInfoDto>("vxl_import_external", { path, palId, maxDim });
}

/** Loads an external `.hva` animation file and attaches it to an already open VXL document. */
export async function vxlLoadHvaFile(vxlId: number, path: string): Promise<VxlInfoDto> {
  return invoke<VxlInfoDto>("vxl_load_hva_file", { vxlId, path });
}

/* -------------------------------- TMP IPC -------------------------------- */

/** Opens a standalone Tiberian Sun isometric `.tmp` terrain file from disk. */
export async function tmpOpenFile(path: string): Promise<TmpInfoDto> {
  return invoke<TmpInfoDto>("tmp_open_file", { path });
}

/** Opens a `.tmp` terrain entry directly from an open MIX archive. */
export async function tmpOpenFromMix(mixId: number, entryId: number): Promise<TmpInfoDto> {
  return invoke<TmpInfoDto>("tmp_open_from_mix", { mixId, entryId });
}

/** Closes and releases an open TMP document from backend memory. */
export async function tmpClose(tmpId: number): Promise<void> {
  await invoke<void>("tmp_close", { tmpId });
}

/**
 * Renders a TMP isometric composite over binary IPC:
 * 4-byte little-endian `[u16 width, u16 height]` header followed by raw RGBA pixels.
 */
export async function tmpRender(
  tmpId: number,
  palId: number,
  includeExtra: boolean,
  showZ: boolean,
): Promise<TmpRenderResult> {
  const payload = await invoke<ArrayBuffer | number[]>("tmp_render", {
    tmpId,
    palId,
    includeExtra,
    showZ,
  });
  return decodeThumbnailBuffer(payload);
}

/* ---------------------------- MOD PROJECT IPC ---------------------------- */

/** Creates a new mod project scaffold with `tibsun.mod.toml` and opens it in backend state. */
export async function modProjectInit(
  projectDir: string,
  name: string,
  gameDir: string | null,
  targetMix: string | null,
  iniMode: ModIniMode,
): Promise<ModProjectStatusDto> {
  return invoke<ModProjectStatusDto>("mod_project_init", {
    projectDir,
    name,
    gameDir,
    targetMix,
    iniMode,
  });
}

/** Opens an existing mod project directory containing `tibsun.mod.toml`. */
export async function modProjectOpen(projectDir: string): Promise<ModProjectStatusDto> {
  return invoke<ModProjectStatusDto>("mod_project_open", { projectDir });
}

/** Closes the active mod project and stops any running file watcher. */
export async function modProjectClose(): Promise<void> {
  await invoke<void>("mod_project_close", {});
}

/** Fetches the current open mod project status, or `null` when no project is loaded. */
export async function modProjectGetStatus(): Promise<ModProjectStatusDto | null> {
  if (isWebFallbackActive()) return null;
  return invoke<ModProjectStatusDto | null>("mod_project_get_status", {});
}

/** Persists an updated `tibsun.mod.toml` manifest and returns the refreshed project status. */
export async function modProjectSaveManifest(
  manifest: ModManifestDto,
): Promise<ModProjectStatusDto> {
  return invoke<ModProjectStatusDto>("mod_project_save_manifest", { manifest });
}

/** Executes an incremental or forced mod project build and returns the build report. */
export async function modProjectBuild(forceRebuild: boolean): Promise<ModBuildReportDto> {
  return invoke<ModBuildReportDto>("mod_project_build", { forceRebuild });
}

/** Synchronizes built mod artifacts into the target Tiberian Sun game directory with backup protection. */
export async function modProjectSync(
  gameDirOverride: string | null,
): Promise<ModSyncStatusDto> {
  return invoke<ModSyncStatusDto>("mod_project_sync", { gameDirOverride });
}

/** Rolls back deployed mod artifacts and restores any backed-up game files. */
export async function modProjectDeactivate(): Promise<ModSyncStatusDto> {
  return invoke<ModSyncStatusDto>("mod_project_deactivate", {});
}

/** Enables or disables the project file watcher and automatic hot-sync pipeline. */
export async function modProjectSetWatch(
  enabled: boolean,
  hotSync: boolean,
): Promise<ModProjectStatusDto> {
  return invoke<ModProjectStatusDto>("mod_project_set_watch", { enabled, hotSync });
}

/** Lists all INI and asset files belonging to the currently open mod project. */
export async function modProjectListFiles(): Promise<ModProjectFileDto[]> {
  return invoke<ModProjectFileDto[]>("mod_project_list_files", {});
}
