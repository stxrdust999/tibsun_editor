/** RGB triplet with 8-bit channels `[r, g, b]` in the `0..255` range. */
export type RgbTuple = [number, number, number];

/** Asset category inferred from a MIX entry filename extension. */
export type MixEntryKind =
  | "shp"
  | "pal"
  | "ini"
  | "mix"
  | "vxl"
  | "hva"
  | "tmp"
  | "other";

/** Asset or directory category inferred from a filesystem entry. */
export type FsEntryKind = MixEntryKind | "dir";

/** Metadata for a single file or subdirectory returned by `fs_list_directory`. */
export interface FsEntryDto {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  kind: FsEntryKind;
}

/** Directory listing payload returned by `fs_list_directory`. */
export interface DirectoryListingDto {
  currentPath: string;
  parentPath: string | null;
  entries: FsEntryDto[];
}

/** Metadata for a single file entry inside a MIX archive. */
export interface MixEntryDto {
  /** Unsigned 32-bit Westwood hash ID of the entry. */
  id: number;
  /** Zero-padded hexadecimal representation of `id`. */
  idHex: string;
  /** Resolved filename from LMD or known database, or `null` when unresolved. */
  name: string | null;
  offset: number;
  size: number;
  kind: MixEntryKind;
}

/** Loaded MIX archive descriptor returned by `mix_open` and `mix_open_nested`. */
export interface MixInfoDto {
  mixId: number;
  name: string;
  /** Disk path when opened from filesystem, or `null` for in-memory nested archives. */
  path: string | null;
  isEncrypted: boolean;
  hasChecksum: boolean;
  entries: MixEntryDto[];
}

/** Source descriptor for replacing the binary payload of an existing MIX entry in-place. */
export type ReplaceMixEntrySourceDto =
  | { kind: "file"; path: string }
  | { kind: "mixEntry"; sourceMixId: number; sourceEntryId: number };

/** Lightweight palette listing entry returned by `pal_list`. */
export interface PaletteSummaryDto {
  palId: number;
  name: string;
}

/** Full 256-color palette returned by `pal_get`, `pal_load_file`, and `pal_load_from_mix`. */
export interface PaletteDto {
  palId: number;
  name: string;
  /** Exactly 256 RGB triplets; index `0` is transparency and `16..31` is the faction remap range. */
  colors: RgbTuple[];
}

/** Batch palette export summary returned by `pal_export_all`. */
export interface PalBatchExportResultDto {
  exportedCount: number;
  foldersCreated: string[];
  destDir: string;
}

/** Per-frame bounding box and metadata for a loaded SHP sprite. */
export interface ShpFrameMetaDto {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  compression: string;
}

/** Loaded SHP document descriptor returned by SHP open/create/op commands. */
export interface ShpInfoDto {
  shpId: number;
  name: string;
  path: string | null;
  width: number;
  height: number;
  frameCount: number;
  /** True when the second half of frames (`N/2..N-1`) represents paired isometric shadows. */
  hasPairedShadows: boolean;
  frames: ShpFrameMetaDto[];
}

/** Compression strategy supported when saving a SHP file. */
export type ShpCompressionMode = "rle" | "scanline" | "raw";

/** Dithering algorithm used when quantizing imported PNG frames to a 256-color palette. */
export type ShpDitherMode = "none" | "floyd-steinberg" | "ordered";

/** Structural frame operations accepted by `shp_frame_op`. */
export type ShpFrameOp =
  | { type: "addEmpty" }
  | { type: "duplicate"; index: number }
  | { type: "delete"; index: number }
  | { type: "mirrorHorizontal"; index: number }
  | { type: "mirrorVertical"; index: number }
  | { type: "generateAutoShadow"; sourceIndex: number };

/** Decoded thumbnail payload from `shp_mix_thumbnail` (`[u16 width, u16 height]` header + RGBA). */
export interface ShpThumbnailResult {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** Native file filter descriptor passed to Tauri dialog commands. */
export interface DialogFileFilter {
  name: string;
  extensions: string[];
}

/** Preset faction remap color option for Tiberian Sun palette indices `16..31`. */
export interface RemapPreset {
  id: string;
  label: string;
  rgb: RgbTuple | null;
}

/** Workbench editor tab descriptor. */
export interface TabItem {
  id: string;
  title: string;
  kind: "welcome" | "shp" | "ini" | "vxl" | "tmp" | "dual-explorer" | "mod-project";
  shpId?: number;
  iniId?: number;
  vxlId?: number;
  tmpId?: number;
  /** Palette ID associated with graphical tabs (`shp`, `vxl`, `tmp`). */
  palId?: number;
  mixId?: number;
  entryId?: number;
  dirty: boolean;
}

/** Detected local Tiberian Sun / Firestorm installation returned by `game_detect_installs`. */
export interface DetectedGameInstallDto {
  path: string;
  label: string;
  hasFirestorm: boolean;
  mixCount: number;
}

/** Active game directory and VFS indexing status returned by `game_set_directory` and `game_get_status`. */
export interface GameStatusDto {
  gameDir: string | null;
  indexedFilesCount: number;
  palettes: PaletteSummaryDto[];
  mixFiles: string[];
}

/** Single `[Section]` range metadata parsed from a Tiberian Sun INI document. */
export interface IniSectionDto {
  name: string;
  /** 1-based line number where the `[Section]` header starts. */
  startLine: number;
  /** 1-based inclusive line number where the section ends. */
  endLine: number;
}

/** Loaded INI document descriptor returned by `ini_open_file`, `ini_open_from_mix`, and `vfs_open_asset_as_ini`. */
export interface IniInfoDto {
  iniId: number;
  name: string;
  path: string | null;
  content: string;
  sections: IniSectionDto[];
}

/** Diagnostic severity level emitted by the cross-file INI validator. */
export type IniDiagnosticSeverity = "error" | "warning" | "info";

/** Cross-file INI validation diagnostic returned by `ini_validate`. */
export interface IniDiagnosticDto {
  file: string;
  /** 1-based line number in the INI file. */
  line: number;
  section: string;
  key: string;
  severity: IniDiagnosticSeverity;
  code: string;
  message: string;
}

/** 3×4 affine transformation matrix for a single HVA animation section frame. */
export type HvaMatrix3x4 = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
];

/** Per-section geometry metadata for a loaded VXL 3D voxel model. */
export interface VxlSectionMetaDto {
  index: number;
  name: string;
  cx: number;
  cy: number;
  cz: number;
  scale: number;
  voxelCount: number;
  minBounds: [number, number, number];
  maxBounds: [number, number, number];
  /** Fallback 3×4 affine transform from the VXL section tailer when no `.hva` is loaded. */
  transform: HvaMatrix3x4;
}

/** Loaded VXL document descriptor returned by VXL open/create/import/HVA commands. */
export interface VxlInfoDto {
  vxlId: number;
  name: string;
  path: string | null;
  hasHva: boolean;
  hvaFrameCount: number;
  sections: VxlSectionMetaDto[];
}

/** Single voxel edit mutation accepted by `vxl_edit_voxels`. */
export type VxlEditOp =
  | { type: "set"; x: number; y: number; z: number; color: number }
  | { type: "remove"; x: number; y: number; z: number }
  | { type: "paint"; x: number; y: number; z: number; color: number };

/** Per-subtile isometric terrain metadata for a loaded Tiberian Sun `.tmp` file. */
export interface TmpTileMetaDto {
  index: number;
  x: number;
  y: number;
  height: number;
  terrainType: number;
  rampType: number;
  radarLeft: RgbTuple;
  radarRight: RgbTuple;
  hasExtra: boolean;
  hasZ: boolean;
  hasDamaged: boolean;
}

/** Loaded TMP terrain tile descriptor returned by `tmp_open_file` and `tmp_open_from_mix`. */
export interface TmpInfoDto {
  tmpId: number;
  name: string;
  path: string | null;
  blocksX: number;
  blocksY: number;
  tileWidth: number;
  tileHeight: number;
  tileCount: number;
  tiles: TmpTileMetaDto[];
}

/** Decoded RGBA composite payload returned by `tmp_render`. */
export interface TmpRenderResult {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** Activity Bar navigation section identifier. */
export type ActivitySection = "explorer" | "cameo";

/** Severity level for bottom panel log entries. */
export type WorkbenchLogLevel = "info" | "success" | "warning" | "error";

/** Structured log entry displayed in the workbench bottom panel. */
export interface WorkbenchLogEntry {
  id: string;
  timestamp: string;
  level: WorkbenchLogLevel;
  source: string;
  message: string;
}

/** Strategy used when applying project INI files against base game definitions. */
export type ModIniMode = "merge" | "override";

/** Compression codec used when compiling PNG sprite sheets to `.shp` during mod builds. */
export type ModSpriteCompression = "rle" | "scanline" | "raw";

/** Dithering algorithm used when quantizing compiled sprites to a 256-color palette. */
export type ModSpriteDither = "none" | "floyd";

/** Single `[[sprites]]` compilation rule declared in `tibsun.mod.toml`. */
export interface SpriteCompileRuleDto {
  source: string;
  output: string;
  palette: string | null;
  compression: ModSpriteCompression;
  dither: ModSpriteDither;
  columns: number;
  rows: number;
}

/** Full editable representation of a `tibsun.mod.toml` project manifest. */
export interface ModManifestDto {
  name: string;
  version: string;
  author: string;
  description: string;
  gameDir: string | null;
  assetsDir: string;
  iniDir: string;
  buildDir: string;
  backupDir: string;
  targetMix: string | null;
  iniMode: ModIniMode;
  deployLooseIni: boolean;
  includeLmd: boolean;
  checksum: boolean;
  defaultPalette: string;
  validateBeforePack: boolean;
  sprites: SpriteCompileRuleDto[];
}

/** Per-file INI merge statistics produced during a mod project build. */
export interface ModIniMergeSummaryDto {
  fileName: string;
  mode: ModIniMode;
  sectionsAdded: number;
  sectionsUpdated: number;
  keysSet: number;
  keysRemoved: number;
  listItemsAppended: number;
}

/** Complete report returned by `mod_project_build` and auto-build events. */
export interface ModBuildReportDto {
  success: boolean;
  durationMs: number;
  compiledSprites: string[];
  skippedSprites: string[];
  packedFiles: string[];
  looseFiles: string[];
  iniMerges: ModIniMergeSummaryDto[];
  diagnostics: IniDiagnosticDto[];
  outputMixPath: string | null;
  stageDir: string;
  builtAt: string;
}

/** Single deploy or rollback record stored in the mod sync history. */
export interface ModSyncHistoryEntryDto {
  timestamp: string;
  action: "sync" | "deactivate";
  gameDir: string;
  filesCount: number;
  message: string;
}

/** Active synchronization and backup protection state for a mod project. */
export interface ModSyncStatusDto {
  active: boolean;
  gameDir: string | null;
  lastSyncedAt: string | null;
  deployedFiles: string[];
  backedUpFiles: string[];
  history: ModSyncHistoryEntryDto[];
}

/** Full runtime snapshot of the currently open mod project returned by backend commands. */
export interface ModProjectStatusDto {
  projectDir: string;
  manifestPath: string;
  manifest: ModManifestDto;
  syncStatus: ModSyncStatusDto;
  lastBuild: ModBuildReportDto | null;
  watchEnabled: boolean;
  hotSyncEnabled: boolean;
}

/** Project file descriptor returned by `mod_project_list_files`. */
export interface ModProjectFileDto {
  relativePath: string;
  fullPath: string;
  name: string;
  category: "ini" | "asset";
  kind: MixEntryKind;
  size: number;
}

/** Payload emitted by the backend `"mod-project:fs-changed"` Tauri event. */
export interface ModProjectFsChangedPayload {
  paths: string[];
}

/** Payload emitted by the backend `"mod-project:auto-build"` Tauri event. */
export interface ModProjectAutoBuildPayload {
  buildReport: ModBuildReportDto | null;
  syncStatus: ModSyncStatusDto | null;
  error: string | null;
}
