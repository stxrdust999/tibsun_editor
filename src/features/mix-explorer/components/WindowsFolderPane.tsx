import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  CopyPlus,
  CornerDownLeft,
  CornerLeftUp,
  ExternalLink,
  Folder,
  FolderOpen,
  Gamepad2,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Replace,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { type TranslationKey, useTranslation } from "../../../i18n";
import {
  fsCopyFiles,
  fsDeleteFiles,
  fsDuplicateFiles,
  fsListDirectory,
  fsRenameEntry,
  fsReplaceFileContent,
  iniOpenFile,
  mixExtractEntries,
  openDirectoryDialog,
  openFileDialog,
  shpOpenFile,
  tmpOpenFile,
  vxlOpenFile,
} from "../../../services/tauri/commands";
import { useGameStore } from "../../../stores/useGameStore";
import { type ExplorerClipboardPayload, useMixStore } from "../../../stores/useMixStore";
import { usePaletteStore } from "../../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../../stores/useWorkbenchStore";
import type {
  DirectoryListingDto,
  FsEntryDto,
  ReplaceMixEntrySourceDto,
} from "../../../types/ipc";
import {
  type ExplorerSortDirection,
  type ExplorerSortField,
  formatByteSize,
  isFilterChipActive,
  matchesKindFilters,
  MIX_FILTER_CHIPS,
  type MixFilterKind,
} from "../utils/mixHelpers";
import { ExplorerQuickShortcutsBar } from "./ExplorerQuickShortcutsBar";
import { MixEntryIcon } from "./MixEntryIcon";

export type { ExplorerSortDirection, ExplorerSortField };

/** Custom MIME type shared across MIX and Windows panes for internal Drag & Drop. */
export const EXPLORER_DND_MIME = "application/x-tibsun-explorer-item";

/** Single file descriptor carried when dragging from a Windows folder pane into a MIX. */
export interface WindowsDraggedFile {
  name: string;
  path: string;
}

/** Single entry descriptor carried when dragging one or more items from a MIX archive. */
export interface MixDraggedEntry {
  entryId: number;
  name: string;
}

/** Discriminated drag payload exchanged between Windows folder panes and MIX archives. */
export type ExplorerDragPayload =
  | {
      source: "mix";
      mixId: number;
      entries: MixDraggedEntry[];
    }
  | {
      source: "mix";
      mixId: number;
      entryId: number;
      name: string;
    }
  | {
      source: "windows-files";
      files: WindowsDraggedFile[];
    };

/** Normalized drag payload returned by `parseExplorerDragPayload` with batch MIX entries. */
export type NormalizedExplorerDragPayload =
  | {
      source: "mix";
      mixId: number;
      entries: MixDraggedEntry[];
    }
  | {
      source: "windows-files";
      files: WindowsDraggedFile[];
    };

interface ExplorerSortOption {
  id: ExplorerSortField;
  labelKey: TranslationKey;
  ascHintKey: TranslationKey;
  descHintKey: TranslationKey;
}

const EXPLORER_SORT_OPTIONS: ExplorerSortOption[] = [
  {
    id: "name",
    labelKey: "mixExplorer.sort.nameLabel",
    ascHintKey: "mixExplorer.sort.alphaAsc",
    descHintKey: "mixExplorer.sort.alphaDesc",
  },
  {
    id: "size",
    labelKey: "mixExplorer.sort.sizeLabel",
    ascHintKey: "mixExplorer.sort.sizeAsc",
    descHintKey: "mixExplorer.sort.sizeDesc",
  },
  {
    id: "kind",
    labelKey: "mixExplorer.sort.kindLabel",
    ascHintKey: "mixExplorer.sort.alphaAsc",
    descHintKey: "mixExplorer.sort.alphaDesc",
  },
];

interface ExplorerSortControlProps {
  sortField: ExplorerSortField;
  sortDirection: ExplorerSortDirection;
  onToggleSort: (field: ExplorerSortField) => void;
}

/**
 * Compact sort selector aligned to the far right of the Dual Explorer filter row.
 * Clicking the active criterion toggles `asc`/`desc`, showing a directional arrow
 * and a delayed (`2.5s`) shadcn Tooltip explaining the toggle interaction.
 */
export function ExplorerSortControl({
  sortField,
  sortDirection,
  onToggleSort,
}: ExplorerSortControlProps) {
  const { t } = useTranslation();

  return (
    <TooltipProvider delay={2500}>
      <div
        className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-800 bg-zinc-900/90 p-0.5"
        role="group"
        aria-label={t("mixExplorer.sort.groupAria")}
      >
        {EXPLORER_SORT_OPTIONS.map((option) => {
          const isActive = sortField === option.id;
          const label = t(option.labelKey);
          const ascHint = t(option.ascHintKey);
          const descHint = t(option.descHintKey);
          const directionLabel = sortDirection === "asc" ? ascHint : descHint;
          const tooltipText = isActive
            ? t("mixExplorer.sort.activeTooltip", { label, direction: directionLabel })
            : t("mixExplorer.sort.inactiveTooltip", { label, direction: ascHint });

          return (
            <Tooltip key={option.id}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => onToggleSort(option.id)}
                    aria-pressed={isActive}
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                      isActive
                        ? "bg-zinc-700 text-amber-300"
                        : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    <span>{label}</span>
                    {isActive &&
                      (sortDirection === "asc" ? (
                        <ArrowUp className="h-2.5 w-2.5 shrink-0" />
                      ) : (
                        <ArrowDown className="h-2.5 w-2.5 shrink-0" />
                      ))}
                  </button>
                }
              />
              <TooltipContent side="top">{tooltipText}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
}

/** Normalizes a filesystem path into a separator- and case-insensitive key for favorite matching. */
export function normalizeComparablePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (/^[\\/]+$/.test(trimmed)) return "/";
  if (/^[a-zA-Z]:[\\/]*$/.test(trimmed)) return `${trimmed.slice(0, 2).toLowerCase()}/`;
  return trimmed.replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();
}

/** Joins a base directory path and child segment using the directory's native separator. */
export function joinFsPath(directoryPath: string, childName: string): string {
  const separator = directoryPath.includes("\\") ? "\\" : "/";
  const trimmedBase = directoryPath.replace(/[\\/]+$/, "");
  return `${trimmedBase}${separator}${childName}`;
}

/** Extracts the parent directory path from a file or folder path, preserving Windows drive roots. */
export function getParentDirectoryPath(targetPath: string | null): string | null {
  if (!targetPath) return null;
  const trimmed = targetPath.replace(/[\\/]+$/, "");
  const lastSeparatorIndex = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  if (lastSeparatorIndex < 0) return null;

  const parent = trimmed.slice(0, lastSeparatorIndex);
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}\\`;
  return parent.length > 0 ? parent : "/";
}

/** Checks whether a filesystem entry satisfies the active type chips and lowercase search query. */
function matchesFsEntryFilter(
  entry: FsEntryDto,
  activeFilters: readonly MixFilterKind[],
  normalizedQuery: string,
): boolean {
  if (entry.isDir) {
    if (normalizedQuery.length === 0) return true;
    return entry.name.toLowerCase().includes(normalizedQuery);
  }

  const entryKind = entry.kind === "dir" ? "other" : entry.kind;
  if (!matchesKindFilters(entryKind, activeFilters)) return false;

  if (normalizedQuery.length === 0) return true;
  return entry.name.toLowerCase().includes(normalizedQuery);
}

/** Normalizes any in-memory or legacy single-entry MIX payload into the batch `entries` shape. */
function normalizeDragPayload(
  payload: ExplorerDragPayload | null,
): NormalizedExplorerDragPayload | null {
  if (!payload) return null;
  if (payload.source === "windows-files") return payload;
  if ("entries" in payload) return payload;
  return {
    source: "mix",
    mixId: payload.mixId,
    entries: [{ entryId: payload.entryId, name: payload.name }],
  };
}

/** In-memory mirror of the active internal drag payload for WebView2 resilience. */
let activeExplorerDragPayload: ExplorerDragPayload | null = null;

/** Stores the active drag payload in both `DataTransfer` (custom + `text/plain`) and memory. */
export function startExplorerDrag(
  payload: ExplorerDragPayload,
  dataTransfer: DataTransfer,
): void {
  activeExplorerDragPayload = payload;
  const serialized = JSON.stringify(payload);
  dataTransfer.setData(EXPLORER_DND_MIME, serialized);
  dataTransfer.setData("text/plain", serialized);
  dataTransfer.effectAllowed = "copy";
}

/** Clears the in-memory drag payload when an internal drag gesture ends. */
export function endExplorerDrag(): void {
  activeExplorerDragPayload = null;
}

/** Returns the normalized in-memory drag payload currently active, or `null` when idle. */
export function getActiveExplorerDragPayload(): NormalizedExplorerDragPayload | null {
  return normalizeDragPayload(activeExplorerDragPayload);
}

/** Returns true when an internal explorer drag compatible with `expectedSource` is active. */
export function hasExplorerDragPayload(
  dataTransfer: DataTransfer,
  expectedSource?: ExplorerDragPayload["source"],
): boolean {
  if (activeExplorerDragPayload !== null)
    return !expectedSource || activeExplorerDragPayload.source === expectedSource;
  return dataTransfer.types.includes(EXPLORER_DND_MIME);
}

/** Parses and validates an internal Explorer drag payload from `DataTransfer` or memory fallback. */
export function parseExplorerDragPayload(
  dataTransfer: DataTransfer,
): NormalizedExplorerDragPayload | null {
  const rawPayload =
    dataTransfer.getData(EXPLORER_DND_MIME) || dataTransfer.getData("text/plain");
  if (!rawPayload) return normalizeDragPayload(activeExplorerDragPayload);

  try {
    const parsed: unknown = JSON.parse(rawPayload);
    if (typeof parsed !== "object" || parsed === null)
      return normalizeDragPayload(activeExplorerDragPayload);

    const record = parsed as Record<string, unknown>;
    if (record.source === "mix" && typeof record.mixId === "number") {
      if (Array.isArray(record.entries)) {
        const entries: MixDraggedEntry[] = [];
        for (const item of record.entries) {
          if (typeof item !== "object" || item === null) continue;
          const entryRecord = item as Record<string, unknown>;
          if (typeof entryRecord.entryId === "number" && typeof entryRecord.name === "string")
            entries.push({ entryId: entryRecord.entryId, name: entryRecord.name });
        }
        if (entries.length > 0) return { source: "mix", mixId: record.mixId, entries };
      }

      if (typeof record.entryId === "number" && typeof record.name === "string")
        return {
          source: "mix",
          mixId: record.mixId,
          entries: [{ entryId: record.entryId, name: record.name }],
        };
    }

    if (record.source === "windows-files" && Array.isArray(record.files)) {
      const files: WindowsDraggedFile[] = [];
      for (const item of record.files) {
        if (typeof item !== "object" || item === null) continue;
        const fileRecord = item as Record<string, unknown>;
        if (typeof fileRecord.name === "string" && typeof fileRecord.path === "string")
          files.push({ name: fileRecord.name, path: fileRecord.path });
      }
      if (files.length > 0) return { source: "windows-files", files };
    }
  } catch {
    return normalizeDragPayload(activeExplorerDragPayload);
  }

  return normalizeDragPayload(activeExplorerDragPayload);
}

interface PendingFileReplace {
  targetEntry: FsEntryDto;
  source: ReplaceMixEntrySourceDto;
  sourceName: string;
  sourceExt: string;
  targetExt: string;
}

/** Extracts the lowercase file extension (including the leading dot), or `""` when absent. */
function getLowercaseExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === filename.length - 1) return "";
  return filename.slice(dotIndex).toLowerCase();
}

/** Resolves a single-item clipboard payload into a `ReplaceMixEntrySourceDto` and display filename. */
function resolveSingleClipboardSource(
  clipboard: ExplorerClipboardPayload | null,
): { source: ReplaceMixEntrySourceDto; name: string } | null {
  if (!clipboard) return null;
  if (clipboard.source === "windows-files" && clipboard.files.length === 1)
    return {
      source: { kind: "file", path: clipboard.files[0].path },
      name: clipboard.files[0].name,
    };
  if (clipboard.source === "mix" && clipboard.entries.length === 1)
    return {
      source: {
        kind: "mixEntry",
        sourceMixId: clipboard.mixId,
        sourceEntryId: clipboard.entries[0].entryId,
      },
      name: clipboard.entries[0].name,
    };
  return null;
}

/** Reloads any open studio tab bound to the replaced host file path without stealing active focus. */
async function reloadOpenTabsForFilePath(
  targetPath: string,
  onReloaded: (tabTitle: string) => void,
): Promise<void> {
  const normalizedTarget = normalizeComparablePath(targetPath);
  const workbench = useWorkbenchStore.getState();

  const matchingTabs = workbench.tabs.filter((tab) => {
    let documentPath: string | null | undefined;
    if (tab.kind === "shp" && tab.shpId !== undefined)
      documentPath = workbench.shpDocuments[tab.shpId]?.path;
    else if (tab.kind === "ini" && tab.iniId !== undefined)
      documentPath = workbench.iniDocuments[tab.iniId]?.path;
    else if (tab.kind === "vxl" && tab.vxlId !== undefined)
      documentPath = workbench.vxlDocuments[tab.vxlId]?.path;
    else if (tab.kind === "tmp" && tab.tmpId !== undefined)
      documentPath = workbench.tmpDocuments[tab.tmpId]?.path;

    return Boolean(documentPath) && normalizeComparablePath(documentPath!) === normalizedTarget;
  });

  if (matchingTabs.length === 0) return;

  const previousActiveTabId = workbench.activeTabId;

  for (const tab of matchingTabs) {
    try {
      if (tab.kind === "shp") {
        await workbench.closeTab(tab.id);
        const shpInfo = await shpOpenFile(targetPath);
        workbench.openShpTab(shpInfo);
        onReloaded(shpInfo.name);
      } else if (tab.kind === "ini") {
        await workbench.closeTab(tab.id);
        const iniInfo = await iniOpenFile(targetPath);
        workbench.openIniTab(iniInfo);
        onReloaded(iniInfo.name);
      } else if (tab.kind === "vxl") {
        await workbench.closeTab(tab.id);
        const vxlInfo = await vxlOpenFile(targetPath);
        workbench.openVxlTab(vxlInfo);
        onReloaded(vxlInfo.name);
      } else if (tab.kind === "tmp") {
        await workbench.closeTab(tab.id);
        const tmpInfo = await tmpOpenFile(targetPath);
        workbench.openTmpTab(tmpInfo);
        onReloaded(tmpInfo.name);
      }
    } catch {
      // Ignore individual tab reload errors when replaced bytes cannot be parsed by that studio.
    }
  }

  const currentTabs = useWorkbenchStore.getState().tabs;
  if (currentTabs.some((tab) => tab.id === previousActiveTabId))
    useWorkbenchStore.getState().setActiveTab(previousActiveTabId);
}

interface WindowsFolderPaneProps {
  initialPath?: string | null;
  onPathChange?: (path: string) => void;
  onOpenMixInPane?: (mixPath: string) => Promise<void>;
  onSwitchToMixMode?: () => void;
  activeFilters?: readonly MixFilterKind[];
  onToggleFilter?: (chip: MixFilterKind) => void;
  sortField?: ExplorerSortField;
  sortDirection?: ExplorerSortDirection;
  onToggleSort?: (field: ExplorerSortField) => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
  isPinned?: boolean;
  onTogglePin?: () => void;
}

/**
 * Host filesystem folder browser pane styled for the Dual Explorer (XCC workflow).
 * - Lists subdirectories and Tiberian Sun assets via `fs_list_directory` with multi-select type filter chips.
 * - Supports inline editable path navigation with browser-style Back/Forward/Refresh controls.
 * - Supports multi-selection (`Ctrl+Click` / `Shift+Click` / `Ctrl+A`), batch deletion, and bidirectional Drag & Drop.
 */
export function WindowsFolderPane({
  initialPath = null,
  onPathChange,
  onOpenMixInPane,
  onSwitchToMixMode,
  activeFilters: controlledFilters,
  onToggleFilter,
  sortField: controlledSortField,
  sortDirection: controlledSortDirection,
  onToggleSort: controlledToggleSort,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  isPinned = false,
  onTogglePin,
}: WindowsFolderPaneProps) {
  const { t } = useTranslation();
  const gameDir = useGameStore((state) => state.gameDir);
  const openMixFile = useMixStore((state) => state.openMixFile);
  const setDualPreviewAsset = useMixStore((state) => state.setDualPreviewAsset);
  const bumpDualPreviewRevision = useMixStore((state) => state.bumpDualPreviewRevision);
  const explorerClipboard = useMixStore((state) => state.explorerClipboard);
  const setExplorerClipboard = useMixStore((state) => state.setExplorerClipboard);
  const favoriteFolders = useMixStore((state) => state.favoriteFolders);
  const toggleFavoritePath = useMixStore((state) => state.toggleFavoritePath);
  const loadPaletteFile = usePaletteStore((state) => state.loadPaletteFile);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const [currentPath, setCurrentPath] = useState<string | null>(initialPath ?? gameDir);
  const [pathInput, setPathInput] = useState<string>(initialPath ?? gameDir ?? "");
  const [listing, setListing] = useState<DirectoryListingDto | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [localFilters, setLocalFilters] = useState<MixFilterKind[]>([]);
  const [localSortField, setLocalSortField] = useState<ExplorerSortField>("name");
  const [localSortDirection, setLocalSortDirection] = useState<ExplorerSortDirection>("asc");
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [anchorPath, setAnchorPath] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isBusyAction, setIsBusyAction] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingDeleteFiles, setPendingDeleteFiles] = useState<FsEntryDto[] | null>(null);
  const [pendingRenameEntry, setPendingRenameEntry] = useState<FsEntryDto | null>(null);
  const [renameInputValue, setRenameInputValue] = useState("");
  const [renameBackendError, setRenameBackendError] = useState<string | null>(null);
  const [pendingPasteOverwrite, setPendingPasteOverwrite] = useState<{
    files: WindowsDraggedFile[];
    conflictingNames: string[];
  } | null>(null);
  const [pendingReplace, setPendingReplace] = useState<PendingFileReplace | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const focusedPathRef = useRef<string | null>(null);

  const activeFilters =
    controlledFilters !== undefined && onToggleFilter !== undefined
      ? controlledFilters
      : localFilters;
  const sortField =
    controlledSortField !== undefined && controlledToggleSort !== undefined
      ? controlledSortField
      : localSortField;
  const sortDirection =
    controlledSortDirection !== undefined && controlledToggleSort !== undefined
      ? controlledSortDirection
      : localSortDirection;

  const lastLoadedInitialPathRef = useRef<string | null>(null);

  /** Toggles a file-type filter chip locally when uncontrolled, or delegates to the parent store. */
  function handleToggleFilter(chip: MixFilterKind) {
    if (onToggleFilter) {
      onToggleFilter(chip);
      return;
    }
    if (chip === "all") {
      setLocalFilters([]);
      return;
    }
    setLocalFilters((previous) =>
      previous.includes(chip) ? previous.filter((item) => item !== chip) : [...previous, chip],
    );
  }

  /** Loads directory contents from the backend and resets per-folder selection state. */
  const loadDirectory = useCallback(
    async (targetPath: string) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const result = await fsListDirectory(targetPath);
        lastLoadedInitialPathRef.current = result.currentPath;
        setListing(result);
        setCurrentPath(result.currentPath);
        setPathInput(result.currentPath);
        setSelectedPaths([]);
        setAnchorPath(null);
        setSearchQuery("");
        onPathChange?.(result.currentPath);
      } catch (error) {
        const message = String(error);
        setErrorMessage(message);
        addLog(
          "error",
          t("mixExplorer.logs.folderCategory"),
          t("mixExplorer.logs.listFolderFailed", { path: targetPath, error: message }),
        );
      } finally {
        setIsLoading(false);
      }
    },
    [addLog, onPathChange, t],
  );

  /** Loads the initial directory or reacts to external `initialPath` updates. */
  useEffect(() => {
    const startPath = initialPath ?? gameDir;
    if (!startPath || lastLoadedInitialPathRef.current === startPath) return;
    lastLoadedInitialPathRef.current = startPath;
    void loadDirectory(startPath);
  }, [gameDir, initialPath, loadDirectory]);

  /** Switches the sort field or inverts direction when clicking the active sort criterion. */
  function handleToggleSort(field: ExplorerSortField) {
    if (controlledToggleSort) {
      controlledToggleSort(field);
      return;
    }
    if (localSortField === field) {
      setLocalSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setLocalSortField(field);
    setLocalSortDirection("asc");
  }

  const filteredEntries = useMemo(() => {
    if (!listing) return [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const directionFactor = sortDirection === "asc" ? 1 : -1;

    return listing.entries
      .filter((entry) => matchesFsEntryFilter(entry, activeFilters, normalizedQuery))
      .sort((first, second) => {
        if (first.isDir !== second.isDir) return first.isDir ? -1 : 1;

        let comparison = 0;
        if (sortField === "size") comparison = first.size - second.size;
        else if (sortField === "kind")
          comparison = first.kind.localeCompare(second.kind, undefined, { sensitivity: "base" });
        else comparison = first.name.localeCompare(second.name, undefined, { sensitivity: "base" });

        if (comparison === 0)
          comparison = first.name.localeCompare(second.name, undefined, { sensitivity: "base" });
        return comparison * directionFactor;
      });
  }, [activeFilters, listing, searchQuery, sortDirection, sortField]);

  const selectedPathSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const hasPendingPathEdit = pathInput.trim() !== (currentPath ?? "").trim();

  /** Opens a native directory picker to navigate to any host folder. */
  async function handleChooseFolder() {
    const chosenDir = await openDirectoryDialog({
      title: t("mixExplorer.toolbar.openFolderDialogTitle"),
      defaultPath: currentPath ?? gameDir ?? undefined,
    });
    if (!chosenDir) return;
    await loadDirectory(chosenDir);
  }

  /** Opens a `.mix` archive via file picker directly inside this pane when supported. */
  async function handleChooseMixFile() {
    const selectedFiles = await openFileDialog({
      title: t("mixExplorer.header.openMixTitle"),
      multiple: false,
      defaultPath: currentPath ?? gameDir ?? undefined,
      filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
    });
    if (!selectedFiles) return;

    const targetPath = Array.isArray(selectedFiles) ? selectedFiles[0] : selectedFiles;
    if (!targetPath) return;

    if (onOpenMixInPane) await onOpenMixInPane(targetPath);
    else {
      await openMixFile(targetPath);
      onSwitchToMixMode?.();
    }
  }

  /** Navigates to the inline edited path, opening `.mix` archives in-pane or listing directories. */
  async function handleCommitPathInput() {
    const trimmedPath = pathInput.trim();
    if (trimmedPath.length === 0) {
      setPathInput(currentPath ?? "");
      return;
    }

    if (trimmedPath.toLowerCase().endsWith(".mix")) {
      if (onOpenMixInPane) {
        await onOpenMixInPane(trimmedPath);
        return;
      }
      await openMixFile(trimmedPath);
      onSwitchToMixMode?.();
      return;
    }

    await loadDirectory(trimmedPath);
  }

  /** Handles single, `Ctrl+Click`, and `Shift+Click` selection across visible rows. */
  function handleRowClick(entry: FsEntryDto, event: React.MouseEvent<HTMLDivElement>) {
    focusedPathRef.current = entry.path;

    if (event.shiftKey && anchorPath !== null) {
      const anchorIndex = filteredEntries.findIndex((item) => item.path === anchorPath);
      const targetIndex = filteredEntries.findIndex((item) => item.path === entry.path);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        const rangePaths = filteredEntries.slice(start, end + 1).map((item) => item.path);
        setSelectedPaths(rangePaths);
        return;
      }
    }

    if (event.ctrlKey || event.metaKey) {
      setSelectedPaths((previous) =>
        previous.includes(entry.path)
          ? previous.filter((pathItem) => pathItem !== entry.path)
          : [...previous, entry.path],
      );
      setAnchorPath(entry.path);
      return;
    }

    setSelectedPaths([entry.path]);
    setAnchorPath(entry.path);
    if (entry.kind === "shp" || entry.kind === "vxl")
      setDualPreviewAsset({
        source: "file",
        kind: entry.kind,
        path: entry.path,
        name: entry.name,
        size: entry.size,
      });
    else setDualPreviewAsset(null);
  }

  /** Navigates into subdirectories or opens supported Tiberian Sun assets in their studios. */
  async function handleActivateEntry(entry: FsEntryDto) {
    if (entry.isDir) {
      await loadDirectory(entry.path);
      return;
    }

    if (entry.kind === "mix") {
      if (onOpenMixInPane) await onOpenMixInPane(entry.path);
      else await openMixFile(entry.path);
      return;
    }

    if (entry.kind === "pal") {
      await loadPaletteFile(entry.path);
      return;
    }

    if (entry.kind === "shp") {
      setIsBusyAction(true);
      try {
        const shpInfo = await shpOpenFile(entry.path);
        await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
        openShpTab(shpInfo);
        addLog(
          "success",
          "SHP",
          t("mixExplorer.logs.shpOpened", {
            name: shpInfo.name,
            width: shpInfo.width,
            height: shpInfo.height,
            frames: shpInfo.frameCount,
          }),
        );
      } catch (error) {
        addLog(
          "error",
          "SHP",
          t("mixExplorer.logs.openFileFailed", { name: entry.name, error: String(error) }),
        );
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "ini") {
      setIsBusyAction(true);
      try {
        const iniInfo = await iniOpenFile(entry.path);
        openIniTab(iniInfo);
        addLog(
          "success",
          "INI",
          t("mixExplorer.logs.iniOpened", {
            name: iniInfo.name,
            sections: iniInfo.sections.length,
          }),
        );
      } catch (error) {
        addLog(
          "error",
          "INI",
          t("mixExplorer.logs.openFileFailed", { name: entry.name, error: String(error) }),
        );
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "vxl") {
      setIsBusyAction(true);
      try {
        const vxlInfo = await vxlOpenFile(entry.path);
        await applyAutoPalette(vxlInfo.name, 0, 0);
        openVxlTab(vxlInfo);
        const hvaSuffix = vxlInfo.hasHva
          ? t("mixExplorer.logs.vxlHvaSuffix", { frames: vxlInfo.hvaFrameCount })
          : "";
        addLog(
          "success",
          "VXL",
          t("mixExplorer.logs.vxlOpened", {
            name: vxlInfo.name,
            sections: vxlInfo.sections.length,
            hvaSuffix,
          }),
        );
      } catch (error) {
        addLog(
          "error",
          "VXL",
          t("mixExplorer.logs.openFileFailed", { name: entry.name, error: String(error) }),
        );
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "tmp") {
      setIsBusyAction(true);
      try {
        const tmpInfo = await tmpOpenFile(entry.path);
        await applyAutoPalette(tmpInfo.name, tmpInfo.tileWidth, tmpInfo.tileHeight);
        openTmpTab(tmpInfo);
        addLog(
          "success",
          "TMP",
          t("mixExplorer.logs.tmpOpened", {
            name: tmpInfo.name,
            blocksX: tmpInfo.blocksX,
            blocksY: tmpInfo.blocksY,
            tiles: tmpInfo.tileCount,
          }),
        );
      } catch (error) {
        addLog(
          "error",
          "TMP",
          t("mixExplorer.logs.openFileFailed", { name: entry.name, error: String(error) }),
        );
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    addLog(
      "info",
      t("mixExplorer.logs.folderCategory"),
      t("mixExplorer.logs.fileReadyToDrag", { name: entry.name }),
    );
  }

  /** Serializes either the multi-file selection or the single dragged file into the transfer payload. */
  function handleDragStart(entry: FsEntryDto, event: React.DragEvent<HTMLDivElement>) {
    if (entry.isDir) {
      event.preventDefault();
      return;
    }

    const draggedEntries = selectedPathSet.has(entry.path)
      ? filteredEntries.filter((item) => !item.isDir && selectedPathSet.has(item.path))
      : [entry];

    if (draggedEntries.length === 0) return;

    const payload: ExplorerDragPayload = {
      source: "windows-files",
      files: draggedEntries.map((item) => ({ name: item.name, path: item.path })),
    };

    startExplorerDrag(payload, event.dataTransfer);
  }

  /** Highlights the folder viewport when an internal explorer item is dragged over it. */
  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!currentPath) return;
    if (!hasExplorerDragPayload(event.dataTransfer, "mix")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!isDragOver) setIsDragOver(true);
  }

  /** Clears the drop-zone highlight when the cursor leaves the viewport bounds. */
  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  }

  /** Extracts one or more dropped MIX entries directly into the currently browsed host folder. */
  async function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragOver(false);
    if (!currentPath) return;

    const payload = parseExplorerDragPayload(event.dataTransfer);
    endExplorerDrag();
    if (!payload || payload.source !== "mix") return;

    const entryIds = payload.entries.map((item) => item.entryId);
    setIsBusyAction(true);
    try {
      const extractedCount = await mixExtractEntries(payload.mixId, entryIds, currentPath);
      if (payload.entries.length === 1)
        addLog(
          "success",
          "MIX",
          t("mixExplorer.logs.entryExtracted", {
            name: payload.entries[0].name,
            path: currentPath,
          }),
        );
      else
        addLog(
          "success",
          "MIX",
          t("mixExplorer.logs.entriesExtractedBatch", {
            count: extractedCount,
            path: currentPath,
          }),
        );
      await loadDirectory(currentPath);
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.entriesExtractBatchFailed", { error: String(error) }),
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Focuses and selects the filename stem when the rename modal opens. */
  useEffect(() => {
    if (!pendingRenameEntry) return;
    const inputElement = renameInputRef.current;
    if (!inputElement) return;
    inputElement.focus();
    const dotIndex = pendingRenameEntry.isDir ? -1 : pendingRenameEntry.name.lastIndexOf(".");
    if (dotIndex > 0) inputElement.setSelectionRange(0, dotIndex);
    else inputElement.select();
  }, [pendingRenameEntry]);

  const isCurrentFolderFavorited = useMemo(() => {
    if (!currentPath) return false;
    const currentKey = normalizeComparablePath(currentPath);
    return favoriteFolders.some(
      (favorite) => normalizeComparablePath(favorite.path) === currentKey,
    );
  }, [currentPath, favoriteFolders]);

  const selectedEntries = useMemo(
    () => filteredEntries.filter((entry) => selectedPathSet.has(entry.path)),
    [filteredEntries, selectedPathSet],
  );
  const selectedFiles = useMemo(
    () => selectedEntries.filter((entry) => !entry.isDir),
    [selectedEntries],
  );
  const selectedFileCount = selectedFiles.length;

  const singleClipboardSource = useMemo(
    () => resolveSingleClipboardSource(explorerClipboard),
    [explorerClipboard],
  );

  /** Reports whether the current single-item clipboard can replace `targetEntry`'s binary content. */
  function canReplaceTargetFile(targetEntry: FsEntryDto): boolean {
    if (targetEntry.isDir || !singleClipboardSource) return false;
    if (
      singleClipboardSource.source.kind === "file" &&
      normalizeComparablePath(singleClipboardSource.source.path) ===
        normalizeComparablePath(targetEntry.path)
    )
      return false;
    return true;
  }

  /** Atomically replaces a host file's bytes in place, refreshes the listing/preview, and reloads open tabs. */
  async function commitReplaceFileContent(
    targetEntry: FsEntryDto,
    source: ReplaceMixEntrySourceDto,
    sourceName: string,
  ) {
    if (!currentPath) return;
    setIsBusyAction(true);
    try {
      await fsReplaceFileContent(targetEntry.path, source);
      await loadDirectory(currentPath);
      bumpDualPreviewRevision();
      addLog(
        "success",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.fileContentReplaced", {
          targetName: targetEntry.name,
          sourceName,
        }),
      );
      await reloadOpenTabsForFilePath(targetEntry.path, (reloadedName) => {
        addLog(
          "info",
          t("mixExplorer.logs.folderCategory"),
          t("mixExplorer.logs.openTabReloadedFromDisk", { name: reloadedName }),
        );
      });
    } catch (error) {
      addLog(
        "error",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.fileContentReplaceFailed", {
          targetName: targetEntry.name,
          error: String(error),
        }),
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Checks extension parity before replacing a host file's binary content in place. */
  function handleRequestReplaceFileContent(targetEntry: FsEntryDto) {
    if (!canReplaceTargetFile(targetEntry) || !singleClipboardSource) return;

    const sourceExt = getLowercaseExtension(singleClipboardSource.name);
    const targetExt = getLowercaseExtension(targetEntry.name);

    if (sourceExt !== targetExt) {
      setPendingReplace({
        targetEntry,
        source: singleClipboardSource.source,
        sourceName: singleClipboardSource.name,
        sourceExt: sourceExt || t("mixExplorer.modals.replaceNoExt"),
        targetExt: targetExt || t("mixExplorer.modals.replaceNoExt"),
      });
      return;
    }

    void commitReplaceFileContent(
      targetEntry,
      singleClipboardSource.source,
      singleClipboardSource.name,
    );
  }

  /** Stores selected regular host files in the shared Explorer clipboard. */
  function handleCopyFiles(files: FsEntryDto[]) {
    if (!currentPath) return;
    const regularFiles = files.filter((file) => !file.isDir);
    if (regularFiles.length === 0) return;

    setExplorerClipboard({
      source: "windows-files",
      sourceDir: currentPath,
      files: regularFiles.map((file) => ({ name: file.name, path: file.path })),
    });
    addLog(
      "info",
      t("mixExplorer.logs.folderCategory"),
      t("mixExplorer.logs.filesCopiedClipboard", { count: regularFiles.length }),
    );
  }

  /** Duplicates regular host files in place inside the current directory via `fs_duplicate_files`. */
  async function handleDuplicateFiles(files: FsEntryDto[]) {
    if (!currentPath) return;
    const regularFiles = files.filter((file) => !file.isDir);
    if (regularFiles.length === 0) return;

    setIsBusyAction(true);
    try {
      const createdPaths = await fsDuplicateFiles(regularFiles.map((file) => file.path));
      addLog(
        "success",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.filesDuplicated", {
          count: createdPaths.length,
          path: currentPath,
        }),
      );
      await loadDirectory(currentPath);
    } catch (error) {
      addLog(
        "error",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.filesDuplicateFailed", { error: String(error) }),
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Copies host files from the clipboard into the current directory and reloads the listing. */
  async function commitCopyWindowsFiles(files: WindowsDraggedFile[]) {
    if (!currentPath || files.length === 0) return;
    setIsBusyAction(true);
    try {
      const copiedCount = await fsCopyFiles(
        files.map((file) => file.path),
        currentPath,
      );
      addLog(
        "success",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.filesPasted", { count: copiedCount, path: currentPath }),
      );
      await loadDirectory(currentPath);
    } catch (error) {
      addLog(
        "error",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.filesPasteFailed", { error: String(error) }),
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Pastes clipboard items from either Windows folders or an open MIX archive into this directory. */
  async function handlePaste() {
    if (!currentPath || !explorerClipboard) return;

    if (explorerClipboard.source === "windows-files") {
      if (
        normalizeComparablePath(explorerClipboard.sourceDir) ===
        normalizeComparablePath(currentPath)
      ) {
        setIsBusyAction(true);
        try {
          const createdPaths = await fsDuplicateFiles(
            explorerClipboard.files.map((file) => file.path),
          );
          addLog(
            "success",
            t("mixExplorer.logs.folderCategory"),
            t("mixExplorer.logs.filesDuplicated", {
              count: createdPaths.length,
              path: currentPath,
            }),
          );
          await loadDirectory(currentPath);
        } catch (error) {
          addLog(
            "error",
            t("mixExplorer.logs.folderCategory"),
            t("mixExplorer.logs.filesDuplicateFailed", { error: String(error) }),
          );
        } finally {
          setIsBusyAction(false);
        }
        return;
      }

      const existingNames = new Set(
        (listing?.entries ?? []).map((entry) => entry.name.toLowerCase()),
      );
      const conflictingNames = explorerClipboard.files
        .filter((file) => existingNames.has(file.name.toLowerCase()))
        .map((file) => file.name);

      if (conflictingNames.length > 0) {
        setPendingPasteOverwrite({ files: explorerClipboard.files, conflictingNames });
        return;
      }

      await commitCopyWindowsFiles(explorerClipboard.files);
      return;
    }

    const entryIds = explorerClipboard.entries.map((entry) => entry.entryId);
    setIsBusyAction(true);
    try {
      const extractedCount = await mixExtractEntries(
        explorerClipboard.mixId,
        entryIds,
        currentPath,
      );
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.mixEntriesPasted", { count: extractedCount, path: currentPath }),
      );
      await loadDirectory(currentPath);
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.mixEntriesPasteFailed", { error: String(error) }),
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Opens the rename modal pre-filled with the selected file or directory name. */
  function handleOpenRenameModal(entry: FsEntryDto) {
    setPendingRenameEntry(entry);
    setRenameInputValue(entry.name);
    setRenameBackendError(null);
  }

  /** Real-time inline validation for host filesystem rename collisions and invalid separators. */
  const renameValidationError = useMemo(() => {
    if (!pendingRenameEntry) return null;
    const trimmed = renameInputValue.trim();
    if (trimmed.length === 0) return null;
    if (trimmed.includes("/") || trimmed.includes("\\"))
      return t("mixExplorer.modals.renameValidationSeparators");

    const collidingEntry = (listing?.entries ?? []).find(
      (candidate) =>
        candidate.path !== pendingRenameEntry.path &&
        candidate.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (collidingEntry)
      return t("mixExplorer.modals.renameValidationCollision", { name: collidingEntry.name });
    return null;
  }, [listing?.entries, pendingRenameEntry, renameInputValue, t]);

  const activeRenameError = renameValidationError ?? renameBackendError;

  /** Commits the host filesystem rename via `fs_rename_entry` and keeps the modal open on error. */
  async function handleConfirmRename() {
    if (!pendingRenameEntry || !currentPath || isBusyAction) return;
    const trimmedName = renameInputValue.trim();
    if (trimmedName.length === 0 || renameValidationError !== null) return;

    const targetEntry = pendingRenameEntry;
    if (trimmedName === targetEntry.name) {
      setPendingRenameEntry(null);
      setRenameBackendError(null);
      return;
    }

    setIsBusyAction(true);
    setRenameBackendError(null);
    try {
      await fsRenameEntry(targetEntry.path, trimmedName);
      setPendingRenameEntry(null);
      addLog(
        "success",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.diskEntryRenamed", {
          oldName: targetEntry.name,
          newName: trimmedName,
        }),
      );
      await loadDirectory(currentPath);
    } catch (error) {
      const errorText = String(error);
      setRenameBackendError(errorText);
      addLog(
        "error",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.diskEntryRenameFailed", {
          name: targetEntry.name,
          error: errorText,
        }),
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Scrolls the target folder row index into view inside the list container. */
  function scrollRowIntoView(rowIndex: number) {
    const rowElement = listContainerRef.current?.querySelector<HTMLElement>(
      `[data-entry-index="${rowIndex}"]`,
    );
    rowElement?.scrollIntoView({ block: "nearest" });
  }

  /** Computes the visible row step for `PageUp` / `PageDown` navigation. */
  function resolvePageStep(): number {
    const container = listContainerRef.current;
    if (!container) return 12;
    const firstRow = container.querySelector<HTMLElement>("[data-entry-index]");
    const rowHeight = firstRow?.offsetHeight ?? 28;
    return Math.max(1, Math.floor(container.clientHeight / Math.max(1, rowHeight)) - 1);
  }

  /** Handles keyboard navigation and shortcuts on the folder list. */
  function handleListKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const targetTag = (event.target as HTMLElement | null)?.tagName;
    if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") return;

    const isModifier = event.ctrlKey || event.metaKey;
    const lowerKey = event.key.toLowerCase();

    if (
      !isModifier &&
      (event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Home" ||
        event.key === "End" ||
        event.key === "PageDown" ||
        event.key === "PageUp")
    ) {
      if (filteredEntries.length === 0) return;
      event.preventDefault();

      let currentIndex = -1;
      if (focusedPathRef.current !== null)
        currentIndex = filteredEntries.findIndex((item) => item.path === focusedPathRef.current);
      if (currentIndex < 0 && selectedPaths.length > 0) {
        const lastSelectedPath = selectedPaths[selectedPaths.length - 1];
        currentIndex = filteredEntries.findIndex((item) => item.path === lastSelectedPath);
      }

      let nextIndex = 0;
      if (event.key === "ArrowDown")
        nextIndex = currentIndex < 0 ? 0 : Math.min(filteredEntries.length - 1, currentIndex + 1);
      else if (event.key === "ArrowUp")
        nextIndex =
          currentIndex < 0 ? filteredEntries.length - 1 : Math.max(0, currentIndex - 1);
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = filteredEntries.length - 1;
      else if (event.key === "PageDown") {
        const baseIndex = currentIndex < 0 ? 0 : currentIndex;
        nextIndex = Math.min(filteredEntries.length - 1, baseIndex + resolvePageStep());
      } else if (event.key === "PageUp") {
        const baseIndex = currentIndex < 0 ? 0 : currentIndex;
        nextIndex = Math.max(0, baseIndex - resolvePageStep());
      }

      const targetEntry = filteredEntries[nextIndex];
      if (!targetEntry) return;
      focusedPathRef.current = targetEntry.path;

      if (event.shiftKey && anchorPath !== null) {
        const anchorIndex = filteredEntries.findIndex((item) => item.path === anchorPath);
        if (anchorIndex >= 0) {
          const start = Math.min(anchorIndex, nextIndex);
          const end = Math.max(anchorIndex, nextIndex);
          setSelectedPaths(filteredEntries.slice(start, end + 1).map((item) => item.path));
          scrollRowIntoView(nextIndex);
          return;
        }
      }

      setSelectedPaths([targetEntry.path]);
      setAnchorPath(targetEntry.path);
      if (!targetEntry.isDir && (targetEntry.kind === "shp" || targetEntry.kind === "vxl"))
        setDualPreviewAsset({
          source: "file",
          kind: targetEntry.kind,
          path: targetEntry.path,
          name: targetEntry.name,
          size: targetEntry.size,
        });
      else setDualPreviewAsset(null);
      scrollRowIntoView(nextIndex);
      return;
    }

    if (!isModifier && event.key === "Enter") {
      if (selectedEntries.length !== 1) return;
      event.preventDefault();
      void handleActivateEntry(selectedEntries[0]);
      return;
    }

    if (!isModifier && event.key === "Backspace") {
      if (!listing?.parentPath) return;
      event.preventDefault();
      void loadDirectory(listing.parentPath);
      return;
    }

    if (isModifier && lowerKey === "a") {
      event.preventDefault();
      const allFilePaths = filteredEntries
        .filter((entry) => !entry.isDir)
        .map((entry) => entry.path);
      setSelectedPaths(allFilePaths);
      setAnchorPath(allFilePaths[0] ?? null);
      return;
    }

    if (isModifier && lowerKey === "c") {
      if (selectedFiles.length === 0) return;
      event.preventDefault();
      handleCopyFiles(selectedFiles);
      return;
    }

    if (isModifier && event.shiftKey && lowerKey === "v") {
      if (selectedEntries.length !== 1) return;
      const targetEntry = selectedEntries[0];
      if (!canReplaceTargetFile(targetEntry)) return;
      event.preventDefault();
      handleRequestReplaceFileContent(targetEntry);
      return;
    }

    if (isModifier && lowerKey === "v") {
      if (!explorerClipboard) return;
      event.preventDefault();
      void handlePaste();
      return;
    }

    if (isModifier && lowerKey === "d") {
      if (selectedFiles.length === 0) return;
      event.preventDefault();
      void handleDuplicateFiles(selectedFiles);
      return;
    }

    if (event.key === "F2") {
      if (selectedEntries.length !== 1) return;
      event.preventDefault();
      handleOpenRenameModal(selectedEntries[0]);
      return;
    }

    if (event.key === "Delete") {
      if (selectedFiles.length === 0) return;
      event.preventDefault();
      setPendingDeleteFiles(selectedFiles);
    }
  }

  /** Permanently deletes the confirmed host files via `fs_delete_files` and refreshes the folder. */
  async function handleConfirmDeleteFiles() {
    if (!pendingDeleteFiles || !currentPath) return;
    const filesToDelete = pendingDeleteFiles;
    setPendingDeleteFiles(null);
    setIsBusyAction(true);
    try {
      const deletedCount = await fsDeleteFiles(filesToDelete.map((file) => file.path));
      addLog(
        "success",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.diskFilesDeleted", { count: deletedCount, path: currentPath }),
      );
      await loadDirectory(currentPath);
    } catch (error) {
      addLog(
        "error",
        t("mixExplorer.logs.folderCategory"),
        t("mixExplorer.logs.diskFilesDeleteFailed", { error: String(error) }),
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex h-full flex-col bg-zinc-950 text-zinc-200 transition-colors ${
        isDragOver ? "ring-2 ring-inset ring-amber-500/80" : ""
      }`}
    >
      {/* toolbar - section */}
      <div className="space-y-1.5 border-b border-zinc-800 px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={handleChooseFolder}
            disabled={isLoading || isBusyAction}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>{t("mixExplorer.toolbar.openFolderButton")}</span>
          </button>

          {gameDir && (
            <button
              type="button"
              onClick={() => loadDirectory(gameDir)}
              disabled={isLoading || isBusyAction}
              title={t("mixExplorer.gameDir.goToFolderTitle", { path: gameDir })}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-amber-300 disabled:opacity-50"
            >
              <Gamepad2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>{t("mixExplorer.gameDir.shortLabel")}</span>
            </button>
          )}

          {(onOpenMixInPane || onSwitchToMixMode) && (
            <button
              type="button"
              onClick={handleChooseMixFile}
              disabled={isLoading || isBusyAction}
              title={t("mixExplorer.toolbar.openMixInPaneTitle")}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-amber-300 disabled:opacity-50"
            >
              <Archive className="h-3.5 w-3.5 text-sky-400" />
              <span>{t("mixExplorer.empty.openMixButton")}</span>
            </button>
          )}

          {/* custom quick shortcuts - component */}
          <ExplorerQuickShortcutsBar
            onSelectFolder={(folderPath) => void loadDirectory(folderPath)}
            onSelectMix={(mixPath) => {
              if (onOpenMixInPane) void onOpenMixInPane(mixPath);
            }}
            disabled={isLoading || isBusyAction}
          />
        </div>

        {/* editable path bar & browser navigation - field */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack || isLoading || isBusyAction}
            title={t("common.back")}
            aria-label={t("common.back")}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward || isLoading || isBusyAction}
            title={t("mixExplorer.toolbar.forward")}
            aria-label={t("mixExplorer.toolbar.forward")}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (currentPath) void loadDirectory(currentPath);
            }}
            disabled={!currentPath || isLoading || isBusyAction}
            title={t("mixExplorer.toolbar.refreshFolder")}
            aria-label={t("mixExplorer.toolbar.refreshFolder")}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </button>

          <div className="relative flex flex-1 items-center">
            <input
              type="text"
              value={pathInput}
              onChange={(event) => setPathInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                  void handleCommitPathInput();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setPathInput(currentPath ?? "");
                  event.currentTarget.blur();
                }
              }}
              onBlur={() => setPathInput(currentPath ?? "")}
              placeholder={t("mixExplorer.toolbar.pathPlaceholder")}
              title={currentPath ?? t("mixExplorer.toolbar.folderOrMixPathAria")}
              aria-label={t("mixExplorer.toolbar.folderOrMixPathAria")}
              className="w-full rounded border border-zinc-800/80 bg-zinc-900/60 py-1 pr-7 pl-2 font-mono text-[10px] text-zinc-300 placeholder-zinc-600 focus:border-amber-500 focus:bg-zinc-900 focus:text-zinc-100 focus:outline-none"
            />
            {hasPendingPathEdit && (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void handleCommitPathInput()}
                title={t("mixExplorer.toolbar.navigateToPathTitle")}
                aria-label={t("mixExplorer.toolbar.confirmPathAria")}
                className="absolute top-1/2 right-1 -translate-y-1/2 rounded bg-amber-500/20 p-0.5 text-amber-300 hover:bg-amber-500 hover:text-zinc-950"
              >
                <CornerDownLeft className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* favorite folder toggle - action */}
          <button
            type="button"
            onClick={() => {
              if (currentPath) toggleFavoritePath(currentPath, "folder");
            }}
            disabled={!currentPath}
            title={
              isCurrentFolderFavorited
                ? t("mixExplorer.favorites.removeFolderFromFavorites")
                : t("mixExplorer.favorites.addFolderToFavorites")
            }
            aria-label={
              isCurrentFolderFavorited
                ? t("mixExplorer.favorites.removeFolderFromFavorites")
                : t("mixExplorer.favorites.addFolderToFavorites")
            }
            aria-pressed={isCurrentFolderFavorited}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <Star
              className={`h-3.5 w-3.5 ${
                isCurrentFolderFavorited ? "fill-amber-400 text-amber-400" : ""
              }`}
            />
          </button>

          {/* pin pane toggle - action */}
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              aria-pressed={isPinned}
              title={
                isPinned
                  ? t("mixExplorer.toolbar.unpinPane")
                  : t("mixExplorer.toolbar.pinPane")
              }
              aria-label={
                isPinned
                  ? t("mixExplorer.toolbar.unpinPane")
                  : t("mixExplorer.toolbar.pinPane")
              }
              className={`rounded p-1 transition-colors ${
                isPinned
                  ? "bg-amber-500/20 text-amber-400 hover:bg-amber-500/30"
                  : "border-0 bg-transparent text-zinc-400 hover:bg-zinc-800/80 hover:text-amber-300"
              }`}
            >
              {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>

        {/* search & filter chips - section */}
        {listing && (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t("mixExplorer.toolbar.filterFolderPlaceholder")}
                className="w-full rounded border border-zinc-800 bg-zinc-900 py-1 pr-7 pl-7 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("mixExplorer.toolbar.clearSearchAria")}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              {/* type filter chips - section */}
              <div className="flex flex-wrap items-center gap-1">
                {MIX_FILTER_CHIPS.map((chip) => {
                  const isActive = isFilterChipActive(activeFilters, chip.id);
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => handleToggleFilter(chip.id)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                        isActive
                          ? "bg-amber-500 text-zinc-950"
                          : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      {chip.id === "all" ? t("common.all") : chip.label}
                    </button>
                  );
                })}
              </div>

              {/* sort selector - component */}
              <ExplorerSortControl
                sortField={sortField}
                sortDirection={sortDirection}
                onToggleSort={handleToggleSort}
              />
            </div>
          </>
        )}
      </div>

      {/* directory entries viewport - section */}
      {!currentPath ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="rounded-full border border-zinc-800 bg-zinc-900 p-3">
            <FolderOpen className="h-6 w-6 text-zinc-500" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-zinc-300">
              {t("mixExplorer.windowsPane.noFolderTitle")}
            </p>
            <p className="text-[11px] text-zinc-500">
              {t("mixExplorer.windowsPane.noFolderDescription")}
            </p>
          </div>
          <button
            type="button"
            onClick={handleChooseFolder}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>{t("mixExplorer.toolbar.openFolderButton")}</span>
          </button>
        </div>
      ) : errorMessage ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
          <p className="text-xs font-medium text-red-400">
            {t("mixExplorer.windowsPane.readErrorTitle")}
          </p>
          <p className="max-w-xs text-[11px] text-zinc-500">{errorMessage}</p>
        </div>
      ) : (
        <div
          ref={listContainerRef}
          tabIndex={0}
          onKeyDown={handleListKeyDown}
          className="flex-1 overflow-y-auto focus:outline-none"
          role="listbox"
          aria-multiselectable="true"
          aria-label={t("mixExplorer.windowsPane.folderContentsAria")}
        >
          <ContextMenu>
            <ContextMenuTrigger className="flex min-h-full flex-col">
              <div className="divide-y divide-zinc-800/60">
                {/* parent directory row - action */}
                {listing?.parentPath && (
                  <button
                    type="button"
                    onClick={() => loadDirectory(listing.parentPath as string)}
                    onDoubleClick={() => loadDirectory(listing.parentPath as string)}
                    title={t("mixExplorer.entryList.backToParent", { name: listing.parentPath })}
                    className="flex w-full cursor-pointer items-center gap-2 bg-zinc-900/70 px-2.5 py-1.5 text-left text-xs text-sky-300 transition-colors hover:bg-zinc-800/80 hover:text-amber-300"
                  >
                    <CornerLeftUp className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="font-mono font-semibold text-zinc-200">..</span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">
                      {t("mixExplorer.windowsPane.parentFolder")}
                    </span>
                  </button>
                )}

                {isLoading && !listing ? (
                  <div className="flex items-center justify-center gap-2 p-6 text-xs text-zinc-500">
                    <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                    <span>{t("mixExplorer.windowsPane.loadingFolder")}</span>
                  </div>
                ) : filteredEntries.length === 0 ? (
                  <div className="flex items-center justify-center p-6 text-center text-xs text-zinc-500">
                    {t("mixExplorer.windowsPane.emptyFolder")}
                  </div>
                ) : (
                  filteredEntries.map((entry, entryIndex) => {
                    const isSelected = selectedPathSet.has(entry.path);
                    const canReplaceEntry = canReplaceTargetFile(entry);
                    return (
                      <ContextMenu key={entry.path}>
                        <ContextMenuTrigger onContextMenu={(event) => event.stopPropagation()}>
                          <div
                            role="option"
                            aria-selected={isSelected}
                            data-entry-index={entryIndex}
                            draggable={!entry.isDir}
                            onDragStart={(event) => handleDragStart(entry, event)}
                            onDragEnd={endExplorerDrag}
                            onClick={(event) => handleRowClick(entry, event)}
                            onDoubleClick={() => handleActivateEntry(entry)}
                            onContextMenu={() => {
                              focusedPathRef.current = entry.path;
                              if (!selectedPathSet.has(entry.path)) {
                                setSelectedPaths([entry.path]);
                                setAnchorPath(entry.path);
                              }
                            }}
                            title={
                              entry.isDir
                                ? t("mixExplorer.windowsPane.dirTooltip", { name: entry.name })
                                : t("mixExplorer.windowsPane.fileTooltip", {
                                    name: entry.name,
                                    size: formatByteSize(entry.size),
                                  })
                            }
                            className={`flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs select-none transition-colors ${
                              isSelected
                                ? "bg-amber-500/15 text-amber-100"
                                : entry.isDir
                                  ? "text-zinc-200 hover:bg-zinc-800/70"
                                  : "text-zinc-300 hover:bg-zinc-800/70"
                            }`}
                          >
                            {entry.isDir ? (
                              <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />
                            ) : (
                              <MixEntryIcon kind={entry.kind === "dir" ? "other" : entry.kind} />
                            )}

                            <span className="min-w-0 flex-1 truncate font-medium">
                              {entry.name}
                            </span>

                            {entry.isDir ? (
                              <span className="shrink-0 font-mono text-[9px] text-zinc-500 uppercase">
                                DIR
                              </span>
                            ) : (
                              <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                                {formatByteSize(entry.size)}
                              </span>
                            )}
                          </div>
                        </ContextMenuTrigger>

                        <ContextMenuContent>
                          {!entry.isDir && isSelected && selectedFiles.length > 1 ? (
                            <>
                              <ContextMenuItem onClick={() => handleCopyFiles(selectedFiles)}>
                                <Copy className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("common.copy")}</span>
                                <Kbd className="ml-auto">Ctrl+C</Kbd>
                              </ContextMenuItem>
                              <ContextMenuItem
                                disabled={!explorerClipboard}
                                onClick={() => void handlePaste()}
                              >
                                <ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("common.paste")}</span>
                                <Kbd className="ml-auto">Ctrl+V</Kbd>
                              </ContextMenuItem>
                              <ContextMenuItem
                                onClick={() => void handleDuplicateFiles(selectedFiles)}
                              >
                                <CopyPlus className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("mixExplorer.entryList.makeCopy")}</span>
                                <Kbd className="ml-auto">Ctrl+D</Kbd>
                              </ContextMenuItem>
                              <ContextMenuItem
                                variant="destructive"
                                onClick={() => setPendingDeleteFiles(selectedFiles)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>
                                  {t("mixExplorer.windowsPane.deleteFilesMenu", {
                                    count: selectedFiles.length,
                                  })}
                                </span>
                                <Kbd className="ml-auto">Del</Kbd>
                              </ContextMenuItem>
                              <ContextMenuSeparator />
                              <ContextMenuItem
                                onClick={() =>
                                  void navigator.clipboard.writeText(
                                    selectedFiles.map((file) => file.name).join("\n"),
                                  )
                                }
                              >
                                <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("mixExplorer.entryList.copyNames")}</span>
                              </ContextMenuItem>
                              <ContextMenuItem
                                onClick={() =>
                                  void navigator.clipboard.writeText(
                                    selectedFiles.map((file) => file.path).join("\n"),
                                  )
                                }
                              >
                                <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("mixExplorer.windowsPane.copyPaths")}</span>
                              </ContextMenuItem>
                            </>
                          ) : (
                            <>
                              <ContextMenuItem onClick={() => handleActivateEntry(entry)}>
                                <ExternalLink className="h-3.5 w-3.5 text-amber-400" />
                                <span>
                                  {entry.isDir
                                    ? t("mixExplorer.windowsPane.openFolder")
                                    : entry.kind === "mix"
                                      ? t("mixExplorer.empty.openMixButton")
                                      : entry.kind === "pal"
                                        ? t("mixExplorer.windowsPane.activatePalette")
                                        : t("common.open")}
                                </span>
                              </ContextMenuItem>
                              <ContextMenuSeparator />
                              {!entry.isDir && (
                                <ContextMenuItem onClick={() => handleCopyFiles([entry])}>
                                  <Copy className="h-3.5 w-3.5 text-zinc-400" />
                                  <span>{t("common.copy")}</span>
                                  <Kbd className="ml-auto">Ctrl+C</Kbd>
                                </ContextMenuItem>
                              )}
                              <ContextMenuItem
                                disabled={!explorerClipboard}
                                onClick={() => void handlePaste()}
                              >
                                <ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("common.paste")}</span>
                                <Kbd className="ml-auto">Ctrl+V</Kbd>
                              </ContextMenuItem>
                              {!entry.isDir && (
                                <ContextMenuItem
                                  disabled={!canReplaceEntry}
                                  title={
                                    canReplaceEntry && singleClipboardSource
                                      ? t("mixExplorer.entryList.replaceContentWithSource", {
                                          sourceName: singleClipboardSource.name,
                                        })
                                      : undefined
                                  }
                                  onClick={() => handleRequestReplaceFileContent(entry)}
                                >
                                  <Replace className="h-3.5 w-3.5 text-amber-400" />
                                  <span>{t("mixExplorer.entryList.replaceContentWithCopied")}</span>
                                  <Kbd className="ml-auto">Ctrl+Shift+V</Kbd>
                                </ContextMenuItem>
                              )}
                              {!entry.isDir && (
                                <ContextMenuItem
                                  onClick={() => void handleDuplicateFiles([entry])}
                                >
                                  <CopyPlus className="h-3.5 w-3.5 text-zinc-400" />
                                  <span>{t("mixExplorer.entryList.makeCopy")}</span>
                                  <Kbd className="ml-auto">Ctrl+D</Kbd>
                                </ContextMenuItem>
                              )}
                              <ContextMenuItem onClick={() => handleOpenRenameModal(entry)}>
                                <Pencil className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("mixExplorer.entryList.renameEllipsis")}</span>
                                <Kbd className="ml-auto">F2</Kbd>
                              </ContextMenuItem>
                              {!entry.isDir && (
                                <ContextMenuItem
                                  variant="destructive"
                                  onClick={() => setPendingDeleteFiles([entry])}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>{t("mixExplorer.windowsPane.deleteFileMenu")}</span>
                                  <Kbd className="ml-auto">Del</Kbd>
                                </ContextMenuItem>
                              )}
                              <ContextMenuSeparator />
                              <ContextMenuItem
                                onClick={() => void navigator.clipboard.writeText(entry.name)}
                              >
                                <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("mixExplorer.entryList.copyName")}</span>
                              </ContextMenuItem>
                              <ContextMenuItem
                                onClick={() => void navigator.clipboard.writeText(entry.path)}
                              >
                                <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
                                <span>{t("mixExplorer.windowsPane.copyPath")}</span>
                              </ContextMenuItem>
                            </>
                          )}
                        </ContextMenuContent>
                      </ContextMenu>
                    );
                  })
                )}
              </div>
            </ContextMenuTrigger>

            <ContextMenuContent>
              <ContextMenuItem disabled={!explorerClipboard} onClick={() => void handlePaste()}>
                <ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" />
                <span>{t("common.paste")}</span>
                <Kbd className="ml-auto">Ctrl+V</Kbd>
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </div>
      )}

      {/* footer status - section */}
      {listing && (
        <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-[10px] text-zinc-500">
          <span>
            {t("mixExplorer.status.folderItemsCount", { count: filteredEntries.length })}
            {selectedFileCount > 0
              ? t("mixExplorer.status.selectedFilesSuffix", { count: selectedFileCount })
              : ""}
          </span>
          {isDragOver && (
            <span className="font-semibold text-amber-400">
              {t("mixExplorer.status.dropToExtractHere")}
            </span>
          )}
        </div>
      )}

      {/* delete host files confirmation modal - component */}
      {pendingDeleteFiles && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="windows-pane-delete-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
              <h2
                id="windows-pane-delete-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.modals.deleteDiskTitle", { count: pendingDeleteFiles.length })}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>{t("mixExplorer.modals.deleteDiskDescription")}</p>
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-red-300">
                {pendingDeleteFiles.map((file) => (
                  <li key={file.path} className="truncate">
                    {file.name}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={() => setPendingDeleteFiles(null)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteFiles()}
                className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
              >
                {t("mixExplorer.actions.delete")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* rename host entry modal - component */}
      {pendingRenameEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="windows-pane-rename-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <Pencil className="h-4 w-4 shrink-0 text-amber-400" />
              <h2
                id="windows-pane-rename-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {pendingRenameEntry.isDir
                  ? t("mixExplorer.modals.renameFolderTitle")
                  : t("mixExplorer.modals.renameFileTitle")}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <label htmlFor="windows-pane-rename-input" className="block text-[11px] text-zinc-400">
                {t("mixExplorer.modals.renameNewNameFor")}{" "}
                <span className="font-mono text-zinc-200">{pendingRenameEntry.name}</span>:
              </label>
              <input
                ref={renameInputRef}
                id="windows-pane-rename-input"
                type="text"
                value={renameInputValue}
                onChange={(event) => {
                  setRenameInputValue(event.target.value);
                  setRenameBackendError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleConfirmRename();
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setPendingRenameEntry(null);
                    setRenameBackendError(null);
                  }
                }}
                className={`w-full rounded border bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:outline-none ${
                  activeRenameError
                    ? "border-red-500 focus:border-red-400"
                    : "border-zinc-700 focus:border-amber-500"
                }`}
              />
              {activeRenameError && (
                <p className="flex items-start gap-1.5 text-[11px] text-red-400" role="alert">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{activeRenameError}</span>
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  setPendingRenameEntry(null);
                  setRenameBackendError(null);
                }}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRename()}
                disabled={
                  renameInputValue.trim().length === 0 ||
                  renameValidationError !== null ||
                  isBusyAction
                }
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {t("common.rename")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* overwrite host files on paste confirmation modal - component */}
      {pendingPasteOverwrite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="windows-pane-overwrite-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <h2
                id="windows-pane-overwrite-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.modals.overwriteDiskTitle")}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>{t("mixExplorer.modals.overwriteDiskDescription")}</p>
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-amber-300">
                {pendingPasteOverwrite.conflictingNames.map((name) => (
                  <li key={name} className="truncate">
                    {name}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={() => setPendingPasteOverwrite(null)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const filesToCopy = pendingPasteOverwrite.files;
                  setPendingPasteOverwrite(null);
                  void commitCopyWindowsFiles(filesToCopy);
                }}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                {t("mixExplorer.actions.overwrite")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* replace in-place extension mismatch confirmation modal - component */}
      {pendingReplace && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="windows-pane-replace-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <h2
                id="windows-pane-replace-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.modals.replaceMismatchTitle")}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>
                {t("mixExplorer.modals.replaceFileMismatchDescription", {
                  sourceName: pendingReplace.sourceName,
                  sourceExt: pendingReplace.sourceExt,
                  targetName: pendingReplace.targetEntry.name,
                  targetExt: pendingReplace.targetExt,
                })}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={() => setPendingReplace(null)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingReplace;
                  setPendingReplace(null);
                  void commitReplaceFileContent(
                    pending.targetEntry,
                    pending.source,
                    pending.sourceName,
                  );
                }}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                {t("mixExplorer.actions.replace")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
