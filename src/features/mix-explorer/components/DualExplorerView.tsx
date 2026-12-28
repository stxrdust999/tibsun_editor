import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  CornerDownLeft,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Star,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useTranslation } from "../../../i18n";
import {
  iniOpenFromMix,
  mixCopyEntries,
  mixDeleteEntries,
  mixDuplicateEntries,
  mixExtractEntries,
  mixExtractEntry,
  mixInsertFiles,
  mixOpenNested,
  mixRenameEntry,
  mixReplaceEntryContent,
  openDirectoryDialog,
  openFileDialog,
  saveFileDialog,
  shpOpenFromMix,
  tmpOpenFromMix,
  vxlOpenFromMix,
} from "../../../services/tauri/commands";
import { useGameStore } from "../../../stores/useGameStore";
import {
  type DualPaneId,
  type ExplorerClipboardPayload,
  type MixBreadcrumbItem,
  useMixStore,
} from "../../../stores/useMixStore";
import { usePaletteStore } from "../../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../../stores/useWorkbenchStore";
import type { MixEntryDto, MixInfoDto, ReplaceMixEntrySourceDto } from "../../../types/ipc";
import {
  type ExplorerSortDirection,
  type ExplorerSortField,
  getEntryDisplayName,
  getSuggestedExtractFilename,
  isFilterChipActive,
  matchesEntryFilter,
  MIX_FILTER_CHIPS,
  type MixFilterKind,
} from "../utils/mixHelpers";
import { evictMixThumbnails } from "../utils/thumbnailCache";
import { ExplorerQuickShortcutsBar } from "./ExplorerQuickShortcutsBar";
import { MixEntryList } from "./MixEntryList";
import {
  endExplorerDrag,
  ExplorerSortControl,
  getActiveExplorerDragPayload,
  getParentDirectoryPath,
  hasExplorerDragPayload,
  type MixDraggedEntry,
  normalizeComparablePath,
  parseExplorerDragPayload,
  type WindowsDraggedFile,
  WindowsFolderPane,
} from "./WindowsFolderPane";

type DualPaneMode = "windows" | "mix";

type PendingMixOverwrite =
  | {
      kind: "windows-files";
      targetArchive: MixInfoDto;
      files: WindowsDraggedFile[];
      conflictingNames: string[];
    }
  | {
      kind: "mix-entries";
      sourceMixId: number;
      targetArchive: MixInfoDto;
      entries: MixDraggedEntry[];
      conflictingNames: string[];
    };

interface PendingMixDelete {
  targetArchive: MixInfoDto;
  entries: MixEntryDto[];
}

interface PendingMixRename {
  targetArchive: MixInfoDto;
  entry: MixEntryDto;
}

interface PendingMixReplace {
  targetArchive: MixInfoDto;
  targetEntry: MixEntryDto;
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

/** Reloads any open studio tab bound to the replaced MIX entry without stealing active focus. */
async function reloadOpenTabsForMixEntry(
  targetMixId: number,
  targetEntryId: number,
  onReloaded: (tabTitle: string) => void,
): Promise<void> {
  const workbench = useWorkbenchStore.getState();
  const matchingTabs = workbench.tabs.filter(
    (tab) => tab.mixId === targetMixId && tab.entryId === targetEntryId,
  );
  if (matchingTabs.length === 0) return;

  const previousActiveTabId = workbench.activeTabId;
  const sourceMeta = { mixId: targetMixId, entryId: targetEntryId };

  for (const tab of matchingTabs) {
    try {
      if (tab.kind === "shp") {
        await workbench.closeTab(tab.id);
        const shpInfo = await shpOpenFromMix(targetMixId, targetEntryId);
        workbench.openShpTab(shpInfo, sourceMeta);
        onReloaded(shpInfo.name);
      } else if (tab.kind === "ini") {
        await workbench.closeTab(tab.id);
        const iniInfo = await iniOpenFromMix(targetMixId, targetEntryId);
        workbench.openIniTab(iniInfo, sourceMeta);
        onReloaded(iniInfo.name);
      } else if (tab.kind === "vxl") {
        await workbench.closeTab(tab.id);
        const vxlInfo = await vxlOpenFromMix(targetMixId, targetEntryId);
        workbench.openVxlTab(vxlInfo, sourceMeta);
        onReloaded(vxlInfo.name);
      } else if (tab.kind === "tmp") {
        await workbench.closeTab(tab.id);
        const tmpInfo = await tmpOpenFromMix(targetMixId, targetEntryId);
        workbench.openTmpTab(tmpInfo, sourceMeta);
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

type PaneHistoryEntry =
  | {
      mode: "windows";
      windowsPath: string;
    }
  | {
      mode: "mix";
      stack: MixBreadcrumbItem[];
      originFolderPath: string | null;
    };

interface PaneHistoryState {
  entries: PaneHistoryEntry[];
  index: number;
}

/** Compares two browser-history entries to avoid pushing consecutive identical locations. */
function areHistoryEntriesEqual(first: PaneHistoryEntry, second: PaneHistoryEntry): boolean {
  if (first.mode !== second.mode) return false;
  if (first.mode === "windows" && second.mode === "windows")
    return first.windowsPath.toLowerCase() === second.windowsPath.toLowerCase();
  if (first.mode === "mix" && second.mode === "mix") {
    if (first.stack.length !== second.stack.length) return false;
    return first.stack.every((item, index) => item.mixId === second.stack[index]?.mixId);
  }
  return false;
}

interface DualMixPaneProps {
  localStack: MixBreadcrumbItem[];
  originFolderPath: string | null;
  activeFilters: readonly MixFilterKind[];
  onToggleFilter: (chip: MixFilterKind) => void;
  sortField: ExplorerSortField;
  sortDirection: ExplorerSortDirection;
  onToggleSort: (field: ExplorerSortField) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
  onChangeStack: (updater: (stack: MixBreadcrumbItem[]) => MixBreadcrumbItem[]) => void;
  onSelectRootMix: (mixId: number) => void;
  onOpenMixPath: (mixPath: string) => Promise<void>;
  onNavigateToWindowsFolder: (folderPath: string) => void;
  onRequestOverwrite: (pending: PendingMixOverwrite) => void;
  onRequestDeleteEntries: (pending: PendingMixDelete) => void;
  onRequestRenameEntry: (pending: PendingMixRename) => void;
  onRequestReplaceEntryContent: (pending: PendingMixReplace) => void;
  onCommitInsert: (targetArchive: MixInfoDto, files: WindowsDraggedFile[]) => Promise<void>;
  onCommitCopyFromMix: (
    sourceMixId: number,
    entries: MixDraggedEntry[],
    targetArchive: MixInfoDto,
  ) => Promise<void>;
  onCommitDuplicateEntries: (targetArchive: MixInfoDto, entryIds: number[]) => Promise<void>;
  onCommitReplaceEntryContent: (
    targetArchive: MixInfoDto,
    targetEntry: MixEntryDto,
    source: ReplaceMixEntrySourceDto,
    sourceName: string,
  ) => Promise<void>;
  isMutatingArchive: boolean;
}

/**
 * Independent MIX browser pane inside the Dual Explorer tab.
 * - Shares toolbar parity with `WindowsFolderPane` (folder picker, TS game dir, MIX picker, inline path bar + history buttons).
 * - Maintains its own nested MIX navigation stack separate from the sidebar and supports `..` back to host folders.
 * - Supports multi-selection (`Ctrl+Click`, `Shift+Click`, `Ctrl+A`), batch extract/delete, and bidirectional Drag & Drop.
 */
function DualMixPane({
  localStack,
  originFolderPath,
  activeFilters,
  onToggleFilter,
  sortField,
  sortDirection,
  onToggleSort,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  isPinned,
  onTogglePin,
  onChangeStack,
  onSelectRootMix,
  onOpenMixPath,
  onNavigateToWindowsFolder,
  onRequestOverwrite,
  onRequestDeleteEntries,
  onRequestRenameEntry,
  onRequestReplaceEntryContent,
  onCommitInsert,
  onCommitCopyFromMix,
  onCommitDuplicateEntries,
  onCommitReplaceEntryContent,
  isMutatingArchive,
}: DualMixPaneProps) {
  const { t } = useTranslation();
  const gameDir = useGameStore((state) => state.gameDir);
  const archives = useMixStore((state) => state.archives);
  const rootMixIds = useMixStore((state) => state.rootMixIds);
  const refreshMixFromDto = useMixStore((state) => state.refreshMixFromDto);
  const closeMix = useMixStore((state) => state.closeMix);
  const selectEntry = useMixStore((state) => state.selectEntry);
  const setDualPreviewAsset = useMixStore((state) => state.setDualPreviewAsset);
  const explorerClipboard = useMixStore((state) => state.explorerClipboard);
  const setExplorerClipboard = useMixStore((state) => state.setExplorerClipboard);
  const favoriteFolders = useMixStore((state) => state.favoriteFolders);
  const toggleFavoritePath = useMixStore((state) => state.toggleFavoritePath);

  const loadPaletteFromMix = usePaletteStore((state) => state.loadPaletteFromMix);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const [selectedEntryIds, setSelectedEntryIds] = useState<number[]>([]);
  const [anchorEntryId, setAnchorEntryId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isBusyAction, setIsBusyAction] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const activeStackItem = localStack.length > 0 ? localStack[localStack.length - 1] : null;
  const activeArchive = activeStackItem ? archives[activeStackItem.mixId] ?? null : null;
  const activeRootMixId = localStack.length > 0 ? localStack[0].mixId : null;
  const rootArchive = activeRootMixId !== null ? archives[activeRootMixId] ?? null : null;

  const displayPath = useMemo(() => {
    if (!activeArchive) return "";
    if (localStack.length <= 1) return activeArchive.path ?? activeArchive.name;
    const rootLabel = rootArchive?.path ?? localStack[0].name;
    const nestedTrail = localStack
      .slice(1)
      .map((item) => item.name)
      .join(" › ");
    return `${rootLabel} › ${nestedTrail}`;
  }, [activeArchive, localStack, rootArchive]);

  const [pathInput, setPathInput] = useState(displayPath);

  useEffect(() => {
    setPathInput(displayPath);
  }, [displayPath]);

  /** Resets search and selection when switching the active archive in this pane. */
  useEffect(() => {
    setSearchQuery("");
    setSelectedEntryIds([]);
    setAnchorEntryId(null);
  }, [activeArchive?.mixId]);

  /** Prunes stale selected IDs when entries are removed from the active archive. */
  useEffect(() => {
    if (!activeArchive) return;
    const validIds = new Set(activeArchive.entries.map((entry) => entry.id));
    setSelectedEntryIds((previous) => {
      const next = previous.filter((id) => validIds.has(id));
      return next.length === previous.length ? previous : next;
    });
  }, [activeArchive]);

  const filteredEntries = useMemo(() => {
    if (!activeArchive) return [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const directionFactor = sortDirection === "asc" ? 1 : -1;

    return activeArchive.entries
      .filter((entry) => matchesEntryFilter(entry, activeFilters, normalizedQuery))
      .sort((first, second) => {
        if (sortField === "name" && (first.kind === "mix") !== (second.kind === "mix"))
          return first.kind === "mix" ? -1 : 1;

        const firstName = getEntryDisplayName(first);
        const secondName = getEntryDisplayName(second);

        let comparison = 0;
        if (sortField === "size") comparison = first.size - second.size;
        else if (sortField === "kind")
          comparison = first.kind.localeCompare(second.kind, undefined, { sensitivity: "base" });
        else comparison = firstName.localeCompare(secondName, undefined, { sensitivity: "base" });

        if (comparison === 0)
          comparison = firstName.localeCompare(secondName, undefined, { sensitivity: "base" });
        return comparison * directionFactor;
      });
  }, [activeArchive, activeFilters, searchQuery, sortDirection, sortField]);

  const selectedEntryIdSet = useMemo(() => new Set(selectedEntryIds), [selectedEntryIds]);

  const parentNavigationLabel =
    localStack.length > 1 ? localStack[localStack.length - 2].name : originFolderPath;
  const hasPendingPathEdit = pathInput.trim() !== displayPath.trim();
  const isCurrentMixFavorited = useMemo(() => {
    const archivePath = activeArchive?.path;
    if (!archivePath) return false;
    const targetKey = normalizeComparablePath(archivePath);
    return favoriteFolders.some(
      (favorite) => normalizeComparablePath(favorite.path) === targetKey,
    );
  }, [activeArchive?.path, favoriteFolders]);

  /** Prompts for a host Windows folder and switches this pane to folder browsing mode. */
  async function handleChooseFolder() {
    const chosenDir = await openDirectoryDialog({
      title: t("mixExplorer.toolbar.openFolderDialogTitle"),
      defaultPath: originFolderPath ?? gameDir ?? undefined,
    });
    if (!chosenDir) return;
    onNavigateToWindowsFolder(chosenDir);
  }

  /** Opens a `.mix` archive via file dialog and focuses it in this pane. */
  async function handleOpenMixDialog() {
    const selectedPaths = await openFileDialog({
      title: t("mixExplorer.header.openMixTitle"),
      multiple: false,
      defaultPath: originFolderPath ?? gameDir ?? undefined,
      filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
    });
    if (!selectedPaths) return;

    const targetPath = Array.isArray(selectedPaths) ? selectedPaths[0] : selectedPaths;
    if (!targetPath) return;

    await onOpenMixPath(targetPath);
  }

  /** Reloads the active root MIX archive from disk to reflect external modifications. */
  async function handleRefreshArchive() {
    if (!activeArchive) return;
    evictMixThumbnails(activeArchive.mixId);
    if (!rootArchive?.path) return;

    setIsBusyAction(true);
    try {
      const targetPath = rootArchive.path;
      await closeMix(rootArchive.mixId);
      await onOpenMixPath(targetPath);
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Navigates to the inline edited path, opening a `.mix` or switching to a Windows folder. */
  async function handleCommitPathInput() {
    const trimmedPath = pathInput.trim();
    if (trimmedPath.length === 0 || trimmedPath === displayPath.trim()) {
      setPathInput(displayPath);
      return;
    }

    if (trimmedPath.toLowerCase().endsWith(".mix")) {
      await onOpenMixPath(trimmedPath);
      return;
    }

    onNavigateToWindowsFolder(trimmedPath);
  }

  /** Navigates one level up inside nested MIXs or returns to the originating Windows folder. */
  function handleNavigateUp() {
    if (localStack.length > 1) {
      onChangeStack((stack) => stack.slice(0, stack.length - 1));
      return;
    }
    if (originFolderPath) onNavigateToWindowsFolder(originFolderPath);
  }

  /** Opens an entry in its studio, activates a palette, or enters a nested MIX locally. */
  async function handleActivateEntry(entry: MixEntryDto) {
    if (!activeArchive) return;

    if (entry.kind === "mix") {
      setIsBusyAction(true);
      try {
        const nestedArchive = await mixOpenNested(activeArchive.mixId, entry.id);
        refreshMixFromDto(nestedArchive);
        onChangeStack((stack) => [
          ...stack,
          { mixId: nestedArchive.mixId, name: nestedArchive.name },
        ]);
        addLog(
          "info",
          "MIX",
          t("mixExplorer.logs.nestedOpened", {
            archiveName: nestedArchive.name,
            count: nestedArchive.entries.length,
          }),
        );
      } catch (error) {
        addLog("error", "MIX", t("mixExplorer.logs.nestedOpenFailed", { error: String(error) }));
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "pal") {
      await loadPaletteFromMix(activeArchive.mixId, entry.id);
      return;
    }

    if (entry.kind === "shp") {
      setIsBusyAction(true);
      try {
        const shpInfo = await shpOpenFromMix(activeArchive.mixId, entry.id);
        await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
        openShpTab(shpInfo, { mixId: activeArchive.mixId, entryId: entry.id });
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
        addLog("error", "SHP", t("mixExplorer.logs.shpOpenFromMixFailed", { error: String(error) }));
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "ini") {
      setIsBusyAction(true);
      try {
        const iniInfo = await iniOpenFromMix(activeArchive.mixId, entry.id);
        openIniTab(iniInfo, { mixId: activeArchive.mixId, entryId: entry.id });
        addLog(
          "success",
          "INI",
          t("mixExplorer.logs.iniOpened", {
            name: iniInfo.name,
            sections: iniInfo.sections.length,
          }),
        );
      } catch (error) {
        addLog("error", "INI", t("mixExplorer.logs.iniOpenFromMixFailed", { error: String(error) }));
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "vxl") {
      setIsBusyAction(true);
      try {
        const vxlInfo = await vxlOpenFromMix(activeArchive.mixId, entry.id);
        await applyAutoPalette(vxlInfo.name, 0, 0);
        openVxlTab(vxlInfo, { mixId: activeArchive.mixId, entryId: entry.id });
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
        addLog("error", "VXL", t("mixExplorer.logs.vxlOpenFromMixFailed", { error: String(error) }));
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "tmp") {
      setIsBusyAction(true);
      try {
        const tmpInfo = await tmpOpenFromMix(activeArchive.mixId, entry.id);
        await applyAutoPalette(tmpInfo.name, tmpInfo.tileWidth, tmpInfo.tileHeight);
        openTmpTab(tmpInfo, { mixId: activeArchive.mixId, entryId: entry.id });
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
        addLog("error", "TMP", t("mixExplorer.logs.tmpOpenFromMixFailed", { error: String(error) }));
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    addLog(
      "info",
      "MIX",
      t("mixExplorer.logs.entryAvailableForExtract", {
        name: getEntryDisplayName(entry),
        kind: entry.kind.toUpperCase(),
      }),
    );
  }

  /** Handles single, `Ctrl+Click`, and `Shift+Click` selection across visible MIX entries. */
  function handleRowClick(entry: MixEntryDto, event: React.MouseEvent<HTMLDivElement>) {
    if (event.shiftKey && anchorEntryId !== null) {
      const anchorIndex = filteredEntries.findIndex((item) => item.id === anchorEntryId);
      const targetIndex = filteredEntries.findIndex((item) => item.id === entry.id);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        setSelectedEntryIds(filteredEntries.slice(start, end + 1).map((item) => item.id));
        return;
      }
    }

    if (event.ctrlKey || event.metaKey) {
      setSelectedEntryIds((previous) =>
        previous.includes(entry.id)
          ? previous.filter((id) => id !== entry.id)
          : [...previous, entry.id],
      );
      setAnchorEntryId(entry.id);
      return;
    }

    setSelectedEntryIds([entry.id]);
    setAnchorEntryId(entry.id);
    if (activeArchive && (entry.kind === "shp" || entry.kind === "vxl"))
      setDualPreviewAsset({
        source: "mix",
        kind: entry.kind,
        mixId: activeArchive.mixId,
        entryId: entry.id,
        name: getEntryDisplayName(entry),
        size: entry.size,
      });
    else setDualPreviewAsset(null);
  }

  /** Preserves multi-selection on right-click or selects the right-clicked entry alone. */
  function handleContextMenuEntry(entry: MixEntryDto) {
    if (selectedEntryIdSet.has(entry.id)) return;
    setSelectedEntryIds([entry.id]);
    setAnchorEntryId(entry.id);
  }

  /** Selects every visible entry in the active MIX archive (`Ctrl+A`). */
  function handleSelectAll() {
    const allIds = filteredEntries.map((entry) => entry.id);
    setSelectedEntryIds(allIds);
    setAnchorEntryId(allIds[0] ?? null);
  }

  /** Updates selection, anchor, store focus, and live preview during keyboard navigation. */
  function handleNavigateSelection(entry: MixEntryDto, extendRange: boolean) {
    if (!activeArchive) return;

    if (extendRange && anchorEntryId !== null) {
      const anchorIndex = filteredEntries.findIndex((item) => item.id === anchorEntryId);
      const targetIndex = filteredEntries.findIndex((item) => item.id === entry.id);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        setSelectedEntryIds(filteredEntries.slice(start, end + 1).map((item) => item.id));
        selectEntry(activeArchive.mixId, entry.id);
        return;
      }
    }

    setSelectedEntryIds([entry.id]);
    setAnchorEntryId(entry.id);
    selectEntry(activeArchive.mixId, entry.id);
    if (entry.kind === "shp" || entry.kind === "vxl")
      setDualPreviewAsset({
        source: "mix",
        kind: entry.kind,
        mixId: activeArchive.mixId,
        entryId: entry.id,
        name: getEntryDisplayName(entry),
        size: entry.size,
      });
    else setDualPreviewAsset(null);
  }

  const singleClipboardSource = useMemo(
    () => resolveSingleClipboardSource(explorerClipboard),
    [explorerClipboard],
  );

  /** Validates editability and extension parity before replacing a MIX entry's content in place. */
  function handleReplaceEntryContent(entry: MixEntryDto) {
    if (!activeArchive || !singleClipboardSource) return;
    if (activeArchive.path === null) {
      addLog(
        "warning",
        "MIX",
        t("mixExplorer.logs.nestedReplaceBlocked", { archiveName: activeArchive.name }),
      );
      return;
    }

    const sourceExt = getLowercaseExtension(singleClipboardSource.name);
    const targetExt = getLowercaseExtension(getEntryDisplayName(entry));

    if (sourceExt !== targetExt) {
      onRequestReplaceEntryContent({
        targetArchive: activeArchive,
        targetEntry: entry,
        source: singleClipboardSource.source,
        sourceName: singleClipboardSource.name,
        sourceExt: sourceExt || t("mixExplorer.modals.replaceNoExt"),
        targetExt: targetExt || t("mixExplorer.modals.replaceNoExt"),
      });
      return;
    }

    void onCommitReplaceEntryContent(
      activeArchive,
      entry,
      singleClipboardSource.source,
      singleClipboardSource.name,
    );
  }

  /** Prompts for a destination file path and extracts a single MIX entry to disk. */
  async function handleExtractEntry(entry: MixEntryDto) {
    if (!activeArchive) return;

    const suggestedFilename = getSuggestedExtractFilename(entry);
    const destinationPath = await saveFileDialog({
      title: t("mixExplorer.dialogs.extractSingleTitle", { filename: suggestedFilename }),
      defaultPath: suggestedFilename,
    });
    if (!destinationPath) return;

    setIsBusyAction(true);
    try {
      await mixExtractEntry(activeArchive.mixId, entry.id, destinationPath);
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.entryExtracted", {
          name: getEntryDisplayName(entry),
          path: destinationPath,
        }),
      );
    } catch (error) {
      addLog("error", "MIX", t("mixExplorer.logs.entryExtractFailed", { error: String(error) }));
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Prompts for a destination folder and extracts multiple selected MIX entries in one batch. */
  async function handleExtractEntries(entriesToExtract: MixEntryDto[]) {
    if (!activeArchive || entriesToExtract.length === 0) return;

    const destinationDir = await openDirectoryDialog({
      title: t("mixExplorer.dialogs.extractBatchTitle", {
        count: entriesToExtract.length,
        archiveName: activeArchive.name,
      }),
      defaultPath: originFolderPath ?? gameDir ?? undefined,
    });
    if (!destinationDir) return;

    setIsBusyAction(true);
    try {
      const extractedCount = await mixExtractEntries(
        activeArchive.mixId,
        entriesToExtract.map((entry) => entry.id),
        destinationDir,
      );
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.entriesExtracted", {
          count: extractedCount,
          archiveName: activeArchive.name,
          path: destinationDir,
        }),
      );
    } catch (error) {
      addLog("error", "MIX", t("mixExplorer.logs.entriesExtractFailed", { error: String(error) }));
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Validates editability and opens the delete confirmation modal for the selected MIX entries. */
  function handleRequestDeleteEntries(entriesToDelete: MixEntryDto[]) {
    if (!activeArchive || entriesToDelete.length === 0) return;
    if (activeArchive.path === null) {
      addLog(
        "warning",
        "MIX",
        t("mixExplorer.logs.nestedDeleteBlocked", { archiveName: activeArchive.name }),
      );
      return;
    }
    onRequestDeleteEntries({ targetArchive: activeArchive, entries: entriesToDelete });
  }

  /** Stores selected MIX entries in the shared Explorer clipboard for cross-pane paste. */
  function handleCopyEntries(entriesToCopy: MixEntryDto[]) {
    if (!activeArchive || entriesToCopy.length === 0) return;
    setExplorerClipboard({
      source: "mix",
      mixId: activeArchive.mixId,
      entries: entriesToCopy.map((entry) => ({
        entryId: entry.id,
        name: getSuggestedExtractFilename(entry),
      })),
    });
    addLog(
      "info",
      "MIX",
      t("mixExplorer.logs.entriesCopiedClipboard", {
        count: entriesToCopy.length,
        archiveName: activeArchive.name,
      }),
    );
  }

  /** Pastes Windows files or MIX entries from the shared clipboard into the active MIX archive. */
  async function handlePaste() {
    if (!activeArchive || !explorerClipboard) return;
    if (activeArchive.path === null) {
      addLog(
        "warning",
        "MIX",
        t("mixExplorer.logs.nestedInsertBlocked", { archiveName: activeArchive.name }),
      );
      return;
    }

    if (explorerClipboard.source === "windows-files") {
      const existingNames = new Set(
        activeArchive.entries
          .map((entry) => entry.name?.toLowerCase())
          .filter((name): name is string => Boolean(name)),
      );
      const conflictingNames = explorerClipboard.files
        .filter((file) => existingNames.has(file.name.toLowerCase()))
        .map((file) => file.name);

      if (conflictingNames.length > 0) {
        onRequestOverwrite({
          kind: "windows-files",
          targetArchive: activeArchive,
          files: explorerClipboard.files,
          conflictingNames,
        });
        return;
      }

      await onCommitInsert(activeArchive, explorerClipboard.files);
      return;
    }

    if (explorerClipboard.mixId === activeArchive.mixId) {
      await onCommitDuplicateEntries(
        activeArchive,
        explorerClipboard.entries.map((entry) => entry.entryId),
      );
      return;
    }

    const existingIds = new Set(activeArchive.entries.map((entry) => entry.id));
    const existingNames = new Set(
      activeArchive.entries
        .map((entry) => entry.name?.toLowerCase())
        .filter((name): name is string => Boolean(name)),
    );
    const conflictingNames = explorerClipboard.entries
      .filter(
        (entry) =>
          existingIds.has(entry.entryId) || existingNames.has(entry.name.toLowerCase()),
      )
      .map((entry) => entry.name);

    if (conflictingNames.length > 0) {
      onRequestOverwrite({
        kind: "mix-entries",
        sourceMixId: explorerClipboard.mixId,
        targetArchive: activeArchive,
        entries: explorerClipboard.entries,
        conflictingNames,
      });
      return;
    }

    await onCommitCopyFromMix(explorerClipboard.mixId, explorerClipboard.entries, activeArchive);
  }

  /** Duplicates the selected entries inside the active MIX archive on disk. */
  async function handleDuplicateEntries(entriesToDuplicate: MixEntryDto[]) {
    if (!activeArchive || entriesToDuplicate.length === 0) return;
    if (activeArchive.path === null) {
      addLog(
        "warning",
        "MIX",
        t("mixExplorer.logs.nestedDuplicateBlocked", { archiveName: activeArchive.name }),
      );
      return;
    }
    await onCommitDuplicateEntries(
      activeArchive,
      entriesToDuplicate.map((entry) => entry.id),
    );
  }

  /** Opens the rename modal for a single entry inside an editable MIX archive on disk. */
  function handleRequestRenameEntry(entry: MixEntryDto) {
    if (!activeArchive) return;
    if (activeArchive.path === null) {
      addLog(
        "warning",
        "MIX",
        t("mixExplorer.logs.nestedRenameBlocked", { archiveName: activeArchive.name }),
      );
      return;
    }
    onRequestRenameEntry({ targetArchive: activeArchive, entry });
  }

  /** Highlights the MIX pane when Windows files or entries from another MIX are dragged over it. */
  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!activeArchive) return;
    const isWindowsDrag = hasExplorerDragPayload(event.dataTransfer, "windows-files");
    const isMixDrag = hasExplorerDragPayload(event.dataTransfer, "mix");
    if (!isWindowsDrag && !isMixDrag) return;

    if (isMixDrag) {
      const activePayload = getActiveExplorerDragPayload();
      if (activePayload?.source === "mix" && activePayload.mixId === activeArchive.mixId) return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!isDragOver) setIsDragOver(true);
  }

  /** Clears the drop highlight when leaving the MIX pane bounds. */
  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  }

  /** Handles Windows files or entries from another MIX dropped onto this pane, checking for overwrite conflicts first. */
  async function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragOver(false);
    if (!activeArchive) return;

    const payload = parseExplorerDragPayload(event.dataTransfer);
    endExplorerDrag();
    if (!payload) return;

    if (payload.source === "windows-files") {
      if (activeArchive.path === null) {
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.nestedInsertBlocked", { archiveName: activeArchive.name }),
        );
        return;
      }

      const existingNames = new Set(
        activeArchive.entries
          .map((entry) => entry.name?.toLowerCase())
          .filter((name): name is string => Boolean(name)),
      );
      const conflictingNames = payload.files
        .filter((file) => existingNames.has(file.name.toLowerCase()))
        .map((file) => file.name);

      if (conflictingNames.length > 0) {
        onRequestOverwrite({
          kind: "windows-files",
          targetArchive: activeArchive,
          files: payload.files,
          conflictingNames,
        });
        return;
      }

      await onCommitInsert(activeArchive, payload.files);
      return;
    }

    if (payload.source === "mix") {
      if (payload.mixId === activeArchive.mixId) return;

      if (activeArchive.path === null) {
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.nestedInsertBlocked", { archiveName: activeArchive.name }),
        );
        return;
      }

      /** Checks both raw Westwood IDs (covering anonymous entries) and lowercase names for conflicts. */
      const existingIds = new Set(activeArchive.entries.map((entry) => entry.id));
      const existingNames = new Set(
        activeArchive.entries
          .map((entry) => entry.name?.toLowerCase())
          .filter((name): name is string => Boolean(name)),
      );
      const conflictingNames = payload.entries
        .filter(
          (entry) =>
            existingIds.has(entry.entryId) || existingNames.has(entry.name.toLowerCase()),
        )
        .map((entry) => entry.name);

      if (conflictingNames.length > 0) {
        onRequestOverwrite({
          kind: "mix-entries",
          sourceMixId: payload.mixId,
          targetArchive: activeArchive,
          entries: payload.entries,
          conflictingNames,
        });
        return;
      }

      await onCommitCopyFromMix(payload.mixId, payload.entries, activeArchive);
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
      {/* mix toolbar - section */}
      <div className="space-y-1.5 border-b border-zinc-800 px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={handleChooseFolder}
            disabled={isBusyAction || isMutatingArchive}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>{t("mixExplorer.toolbar.openFolderButton")}</span>
          </button>

          {gameDir && (
            <button
              type="button"
              onClick={() => onNavigateToWindowsFolder(gameDir)}
              disabled={isBusyAction || isMutatingArchive}
              title={t("mixExplorer.gameDir.goToFolderTitle", { path: gameDir })}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-amber-300 disabled:opacity-50"
            >
              <Gamepad2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>{t("mixExplorer.gameDir.shortLabel")}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenMixDialog}
            disabled={isBusyAction || isMutatingArchive}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-amber-300 disabled:opacity-50"
          >
            <Archive className="h-3.5 w-3.5 text-sky-400" />
            <span>{t("mixExplorer.empty.openMixButton")}</span>
          </button>

          {/* custom quick shortcuts - component */}
          <ExplorerQuickShortcutsBar
            onSelectFolder={onNavigateToWindowsFolder}
            onSelectMix={onOpenMixPath}
            disabled={isBusyAction || isMutatingArchive}
          />
        </div>

        {/* editable path bar & browser navigation - field */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack || isBusyAction || isMutatingArchive}
            title={t("common.back")}
            aria-label={t("common.back")}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward || isBusyAction || isMutatingArchive}
            title={t("mixExplorer.toolbar.forward")}
            aria-label={t("mixExplorer.toolbar.forward")}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleRefreshArchive()}
            disabled={!activeArchive || isBusyAction || isMutatingArchive}
            title={t("mixExplorer.toolbar.refreshMix")}
            aria-label={t("mixExplorer.toolbar.refreshMix")}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isBusyAction ? "animate-spin" : ""}`} />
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
                  setPathInput(displayPath);
                  event.currentTarget.blur();
                }
              }}
              onBlur={() => setPathInput(displayPath)}
              placeholder={t("mixExplorer.toolbar.pathPlaceholder")}
              title={displayPath || t("mixExplorer.toolbar.mixOrFolderPathAria")}
              aria-label={t("mixExplorer.toolbar.mixOrFolderPathAria")}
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

          {/* favorite mix toggle - action */}
          <button
            type="button"
            onClick={() => {
              if (activeArchive?.path) toggleFavoritePath(activeArchive.path, "mix");
            }}
            disabled={!activeArchive?.path}
            title={
              !activeArchive?.path
                ? t("mixExplorer.favorites.mixDiskOnlyHint")
                : isCurrentMixFavorited
                  ? t("mixExplorer.favorites.removeMixFromFavorites")
                  : t("mixExplorer.favorites.addMixToFavorites")
            }
            aria-label={
              isCurrentMixFavorited
                ? t("mixExplorer.favorites.removeMixFromFavorites")
                : t("mixExplorer.favorites.addMixToFavorites")
            }
            aria-pressed={isCurrentMixFavorited}
            className="border-0 bg-transparent p-1 text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-amber-300 disabled:pointer-events-none disabled:opacity-30"
          >
            <Star
              className={`h-3.5 w-3.5 ${
                isCurrentMixFavorited ? "fill-amber-400 text-amber-400" : ""
              }`}
            />
          </button>

          {/* pin pane toggle - action */}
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
        </div>

        {/* quick open mix switcher - field */}
        {rootMixIds.length > 0 && (
          <select
            value={activeRootMixId ?? ""}
            onChange={(event) => {
              const parsedId = Number(event.target.value);
              if (!Number.isNaN(parsedId)) onSelectRootMix(parsedId);
            }}
            aria-label={t("mixExplorer.openArchives.selectOpenMixAria")}
            className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
          >
            {activeRootMixId === null && (
              <option value="">{t("mixExplorer.openArchives.selectOpenMixPlaceholder")}</option>
            )}
            {rootMixIds.map((mixId) => {
              const archive = archives[mixId];
              if (!archive) return null;
              return (
                <option key={mixId} value={mixId}>
                  {archive.name} ({archive.entries.length})
                </option>
              );
            })}
          </select>
        )}

        {/* nested breadcrumb trail - component */}
        {localStack.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 text-[10px] text-zinc-400">
            {localStack.map((segment, index) => (
              <span key={`${segment.mixId}-${index}`} className="inline-flex items-center gap-1">
                {index > 0 && <span className="text-zinc-600">›</span>}
                <button
                  type="button"
                  onClick={() => onChangeStack((stack) => stack.slice(0, index + 1))}
                  className={
                    index === localStack.length - 1
                      ? "font-semibold text-amber-300"
                      : "hover:text-zinc-200"
                  }
                >
                  {segment.name}
                </button>
              </span>
            ))}
          </div>
        )}

        {/* search & filter chips - section */}
        {activeArchive && (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t("mixExplorer.toolbar.filterMixPlaceholder")}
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
                      onClick={() => onToggleFilter(chip.id)}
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
                onToggleSort={onToggleSort}
              />
            </div>
          </>
        )}
      </div>

      {/* entries viewport - section */}
      {!activeArchive ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="rounded-full border border-zinc-800 bg-zinc-900 p-3">
            <Archive className="h-6 w-6 text-zinc-500" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-zinc-300">
              {t("mixExplorer.empty.noMixSelectedTitle")}
            </p>
            <p className="max-w-xs text-[11px] text-zinc-500">
              {t("mixExplorer.empty.noMixSelectedDescription")}
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenMixDialog}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            <Archive className="h-3.5 w-3.5" />
            <span>{t("mixExplorer.empty.openMixButton")}</span>
          </button>
        </div>
      ) : (
        <MixEntryList
          mixId={activeArchive.mixId}
          entries={filteredEntries}
          selectedEntryIds={selectedEntryIdSet}
          parentArchiveName={parentNavigationLabel}
          canDeleteEntries={activeArchive.path !== null}
          canPaste={explorerClipboard !== null && activeArchive.path !== null}
          canReplaceInPlace={activeArchive.path !== null && singleClipboardSource !== null}
          replaceSourceName={singleClipboardSource?.name ?? null}
          onNavigateUp={handleNavigateUp}
          onRowClick={handleRowClick}
          onNavigateSelection={handleNavigateSelection}
          onContextMenuEntry={handleContextMenuEntry}
          onSelectAll={handleSelectAll}
          onActivateEntry={handleActivateEntry}
          onExtractEntry={handleExtractEntry}
          onExtractEntries={(batch) => void handleExtractEntries(batch)}
          onDeleteEntries={handleRequestDeleteEntries}
          onCopyEntries={handleCopyEntries}
          onPaste={() => void handlePaste()}
          onReplaceEntryContent={handleReplaceEntryContent}
          onDuplicateEntries={(batch) => void handleDuplicateEntries(batch)}
          onRenameEntry={handleRequestRenameEntry}
        />
      )}

      {/* footer status - section */}
      {activeArchive && (
        <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-[10px] text-zinc-500">
          <span className="flex items-center gap-1.5">
            {(isBusyAction || isMutatingArchive) && (
              <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
            )}
            <span>
              {t("mixExplorer.status.entriesCount", {
                filtered: filteredEntries.length,
                total: activeArchive.entries.length,
              })}
              {selectedEntryIds.length > 0
                ? t("mixExplorer.status.selectedCountSuffix", {
                    count: selectedEntryIds.length,
                  })
                : ""}
            </span>
          </span>
          {isDragOver && (
            <span className="font-semibold text-amber-400">
              {activeArchive.path === null
                ? t("mixExplorer.status.nestedReadOnly")
                : t("mixExplorer.status.dropToInsert", { archiveName: activeArchive.name })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface ExplorerPaneContainerProps {
  paneId: DualPaneId;
  title: string;
  initialMode: DualPaneMode;
  initialWindowsPath: string | null;
  onRequestOverwrite: (pending: PendingMixOverwrite) => void;
  onRequestDeleteEntries: (pending: PendingMixDelete) => void;
  onRequestRenameEntry: (pending: PendingMixRename) => void;
  onRequestReplaceEntryContent: (pending: PendingMixReplace) => void;
  onCommitInsert: (targetArchive: MixInfoDto, files: WindowsDraggedFile[]) => Promise<void>;
  onCommitCopyFromMix: (
    sourceMixId: number,
    entries: MixDraggedEntry[],
    targetArchive: MixInfoDto,
  ) => Promise<void>;
  onCommitDuplicateEntries: (targetArchive: MixInfoDto, entryIds: number[]) => Promise<void>;
  onCommitReplaceEntryContent: (
    targetArchive: MixInfoDto,
    targetEntry: MixEntryDto,
    source: ReplaceMixEntrySourceDto,
    sourceName: string,
  ) => Promise<void>;
  isMutatingArchive: boolean;
}

/**
 * Single side of the Dual Explorer with focus tracking, per-pane browser history (Back/Forward + mouse buttons),
 * sidebar MIX/folder assignment sync, and seamless switching between Windows Folder and MIX Archive modes.
 */
function ExplorerPaneContainer({
  paneId,
  title,
  initialMode,
  initialWindowsPath,
  onRequestOverwrite,
  onRequestDeleteEntries,
  onRequestRenameEntry,
  onRequestReplaceEntryContent,
  onCommitInsert,
  onCommitCopyFromMix,
  onCommitDuplicateEntries,
  onCommitReplaceEntryContent,
  isMutatingArchive,
}: ExplorerPaneContainerProps) {
  const { t } = useTranslation();
  const archives = useMixStore((state) => state.archives);
  const openMixFile = useMixStore((state) => state.openMixFile);
  const focusedDualPane = useMixStore((state) => state.focusedDualPane);
  const setFocusedDualPane = useMixStore((state) => state.setFocusedDualPane);
  const assignMixToPane = useMixStore((state) => state.assignMixToPane);
  const paneAssignment = useMixStore((state) => state.dualPaneAssignments[paneId]);
  const paneFolderAssignment = useMixStore((state) => state.dualPaneFolderAssignments[paneId]);
  const isPinned = useMixStore((state) => state.pinnedDualPanes[paneId]);
  const toggleDualPanePin = useMixStore((state) => state.toggleDualPanePin);
  const activeFilters = useMixStore((state) => state.dualPaneFilters[paneId]);
  const toggleDualPaneFilter = useMixStore((state) => state.toggleDualPaneFilter);
  const paneSort = useMixStore((state) => state.dualPaneSorts[paneId]);
  const toggleDualPaneSort = useMixStore((state) => state.toggleDualPaneSort);

  const [mode, setMode] = useState<DualPaneMode>(initialMode);
  const [windowsPath, setWindowsPath] = useState<string | null>(initialWindowsPath);
  const [localStack, setLocalStack] = useState<MixBreadcrumbItem[]>(() => {
    if (initialMode !== "mix") return [];
    const { rootMixIds, archives: initialArchives } = useMixStore.getState();
    const firstRootId = rootMixIds[0];
    if (firstRootId === undefined) return [];
    const firstArchive = initialArchives[firstRootId];
    return firstArchive ? [{ mixId: firstArchive.mixId, name: firstArchive.name }] : [];
  });
  const [originFolderPath, setOriginFolderPath] = useState<string | null>(() => {
    if (initialMode !== "mix") return null;
    const { rootMixIds, archives: initialArchives } = useMixStore.getState();
    const firstRootId = rootMixIds[0];
    const firstArchive = firstRootId !== undefined ? initialArchives[firstRootId] : null;
    return getParentDirectoryPath(firstArchive?.path ?? null);
  });

  const [history, setHistory] = useState<PaneHistoryState>(() => {
    if (initialMode === "windows" && initialWindowsPath)
      return {
        entries: [{ mode: "windows", windowsPath: initialWindowsPath }],
        index: 0,
      };
    if (initialMode === "mix") {
      const { rootMixIds, archives: initialArchives } = useMixStore.getState();
      const firstRootId = rootMixIds[0];
      const firstArchive = firstRootId !== undefined ? initialArchives[firstRootId] : null;
      if (firstArchive)
        return {
          entries: [
            {
              mode: "mix",
              stack: [{ mixId: firstArchive.mixId, name: firstArchive.name }],
              originFolderPath: getParentDirectoryPath(firstArchive.path),
            },
          ],
          index: 0,
        };
    }
    return { entries: [], index: -1 };
  });

  const lastProcessedSeqRef = useRef<number>(0);
  const pendingRestoredWindowsPathRef = useRef<string | null>(null);
  const isFocused = focusedDualPane === paneId;

  /** Appends a new location to the pane's browser history, discarding forward entries and consecutive duplicates. */
  const pushHistory = useCallback((entry: PaneHistoryEntry) => {
    setHistory((previous) => {
      const current = previous.index >= 0 ? previous.entries[previous.index] : undefined;
      if (current && areHistoryEntriesEqual(current, entry)) return previous;
      const truncated = previous.entries.slice(0, previous.index + 1);
      return {
        entries: [...truncated, entry],
        index: truncated.length,
      };
    });
  }, []);

  /** Restores a history snapshot without recording it as a new navigation step. */
  const applyHistoryEntry = useCallback(
    (entry: PaneHistoryEntry) => {
      if (entry.mode === "windows") {
        pendingRestoredWindowsPathRef.current = entry.windowsPath.toLowerCase();
        setWindowsPath(entry.windowsPath);
        setMode("windows");
        return;
      }

      const rootId = entry.stack[0]?.mixId;
      if (rootId === undefined || !useMixStore.getState().archives[rootId]) return;
      pendingRestoredWindowsPathRef.current = null;
      setLocalStack(entry.stack);
      setOriginFolderPath(entry.originFolderPath);
      setMode("mix");
    },
    [],
  );

  const canGoBack = history.index > 0;
  const canGoForward = history.index >= 0 && history.index < history.entries.length - 1;

  /** Steps one entry backward in this pane's navigation history. */
  const handleGoBack = useCallback(() => {
    if (history.index <= 0) return;
    const nextIndex = history.index - 1;
    const targetEntry = history.entries[nextIndex];
    if (!targetEntry) return;
    setHistory((previous) => ({ ...previous, index: nextIndex }));
    applyHistoryEntry(targetEntry);
  }, [applyHistoryEntry, history.entries, history.index]);

  /** Steps one entry forward in this pane's navigation history. */
  const handleGoForward = useCallback(() => {
    if (history.index < 0 || history.index >= history.entries.length - 1) return;
    const nextIndex = history.index + 1;
    const targetEntry = history.entries[nextIndex];
    if (!targetEntry) return;
    setHistory((previous) => ({ ...previous, index: nextIndex }));
    applyHistoryEntry(targetEntry);
  }, [applyHistoryEntry, history.entries, history.index]);

  /** Applies sidebar MIX or folder assignments to this pane based on the highest monotonic sequence. */
  useEffect(() => {
    const mixSeq = paneAssignment?.seq ?? 0;
    const folderSeq = paneFolderAssignment?.seq ?? 0;
    const latestSeq = Math.max(mixSeq, folderSeq);
    if (latestSeq <= lastProcessedSeqRef.current) return;

    if (folderSeq > mixSeq && paneFolderAssignment) {
      lastProcessedSeqRef.current = folderSeq;
      setWindowsPath(paneFolderAssignment.path);
      setMode("windows");
      pushHistory({ mode: "windows", windowsPath: paneFolderAssignment.path });
      return;
    }

    if (paneAssignment) {
      const assignedArchive = archives[paneAssignment.mixId];
      if (!assignedArchive) return;

      lastProcessedSeqRef.current = mixSeq;
      const nextStack = [{ mixId: assignedArchive.mixId, name: assignedArchive.name }];
      const nextOrigin = getParentDirectoryPath(assignedArchive.path);
      setMode("mix");
      setLocalStack(nextStack);
      setOriginFolderPath(nextOrigin);
      pushHistory({ mode: "mix", stack: nextStack, originFolderPath: nextOrigin });
    }
  }, [archives, paneAssignment, paneFolderAssignment, pushHistory]);

  /** Clears the local MIX stack when its root archive has been closed elsewhere. */
  useEffect(() => {
    const currentRootId = localStack[0]?.mixId;
    if (currentRootId !== undefined && !archives[currentRootId]) {
      setLocalStack([]);
      setOriginFolderPath(null);
    }
  }, [archives, localStack]);

  /** Updates the local nested MIX stack and records the new depth in browser history. */
  const handleChangeStack = useCallback(
    (updater: (stack: MixBreadcrumbItem[]) => MixBreadcrumbItem[]) => {
      setLocalStack((previous) => {
        const nextStack = updater(previous);
        if (nextStack.length > 0)
          pushHistory({ mode: "mix", stack: nextStack, originFolderPath });
        return nextStack;
      });
    },
    [originFolderPath, pushHistory],
  );

  /** Records host folder navigations in browser history unless triggered by Back/Forward restoration. */
  const handleWindowsPathChange = useCallback(
    (nextPath: string) => {
      setWindowsPath(nextPath);
      if (pendingRestoredWindowsPathRef.current === nextPath.toLowerCase()) {
        pendingRestoredWindowsPathRef.current = null;
        return;
      }
      pendingRestoredWindowsPathRef.current = null;
      pushHistory({ mode: "windows", windowsPath: nextPath });
    },
    [pushHistory],
  );

  /** Opens a `.mix` archive from disk directly inside this pane and records its host folder. */
  const handleOpenMixInPane = useCallback(
    async (mixPath: string) => {
      const opened = await openMixFile(mixPath);
      if (!opened) return;
      const nextStack = [{ mixId: opened.mixId, name: opened.name }];
      const nextOrigin = getParentDirectoryPath(opened.path ?? mixPath) ?? windowsPath;
      setLocalStack(nextStack);
      setOriginFolderPath(nextOrigin);
      setMode("mix");
      assignMixToPane(paneId, opened.mixId);
      pushHistory({ mode: "mix", stack: nextStack, originFolderPath: nextOrigin });
    },
    [assignMixToPane, openMixFile, paneId, pushHistory, windowsPath],
  );

  /** Switches this pane to an already-open root MIX archive from the dropdown selector. */
  const handleSelectRootMix = useCallback(
    (mixId: number) => {
      const archive = archives[mixId];
      if (!archive) return;
      const nextStack = [{ mixId: archive.mixId, name: archive.name }];
      const nextOrigin = getParentDirectoryPath(archive.path);
      setLocalStack(nextStack);
      setOriginFolderPath(nextOrigin);
      assignMixToPane(paneId, archive.mixId);
      pushHistory({ mode: "mix", stack: nextStack, originFolderPath: nextOrigin });
    },
    [archives, assignMixToPane, paneId, pushHistory],
  );

  /** Switches this pane to Windows folder mode at the target host directory. */
  const handleNavigateToWindowsFolder = useCallback(
    (folderPath: string) => {
      setWindowsPath(folderPath);
      setMode("windows");
      pushHistory({ mode: "windows", windowsPath: folderPath });
    },
    [pushHistory],
  );

  /** Switches pane mode explicitly via the header toggle and pushes the active target to history. */
  function handleSwitchMode(nextMode: DualPaneMode) {
    setMode(nextMode);
    if (nextMode === "windows" && windowsPath)
      pushHistory({ mode: "windows", windowsPath });
    else if (nextMode === "mix" && localStack.length > 0)
      pushHistory({ mode: "mix", stack: localStack, originFolderPath });
  }

  /** Marks this pane as the focused Dual Explorer target for sidebar MIX selections. */
  function handleFocusPane() {
    if (!isFocused) setFocusedDualPane(paneId);
  }

  /** Prevents WebView2 default browser navigation when pressing side mouse buttons over this pane. */
  function handleMouseDown(event: React.MouseEvent<HTMLDivElement>) {
    if (event.button === 3 || event.button === 4) event.preventDefault();
  }

  /** Maps side mouse buttons (`3` = Back, `4` = Forward) to this pane's independent navigation history. */
  function handleMouseUp(event: React.MouseEvent<HTMLDivElement>) {
    if (event.button === 3) {
      event.preventDefault();
      handleGoBack();
    } else if (event.button === 4) {
      event.preventDefault();
      handleGoForward();
    }
  }

  return (
    <div
      onMouseDownCapture={handleFocusPane}
      onFocusCapture={handleFocusPane}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      className={`flex h-full flex-col border-t-2 bg-zinc-950 transition-colors ${
        isFocused ? "border-amber-400" : "border-transparent"
      }`}
    >
      {/* pane mode header - section */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-zinc-800 px-2.5 py-1.5 transition-colors ${
          isFocused ? "bg-zinc-900/90" : "bg-zinc-900/40"
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span
            className={`text-[10px] font-semibold tracking-wider uppercase ${
              isFocused ? "text-amber-200" : "text-zinc-400"
            }`}
          >
            {title}
          </span>
          {isFocused && (
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-amber-300 uppercase">
              {t("mixExplorer.dualTarget.focusedBadge")}
            </span>
          )}
        </div>
        <div
          className="inline-flex rounded border border-zinc-800 bg-zinc-950 p-0.5"
          role="group"
          aria-label={t("mixExplorer.dualTarget.paneModeAria", { title })}
        >
          <button
            type="button"
            onClick={() => handleSwitchMode("windows")}
            aria-pressed={mode === "windows"}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
              mode === "windows"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <HardDrive className="h-3 w-3" />
            <span>{t("mixExplorer.dualTarget.windowsFolderMode")}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode("mix")}
            aria-pressed={mode === "mix"}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
              mode === "mix"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Archive className="h-3 w-3" />
            <span>{t("mixExplorer.dualTarget.mixArchiveMode")}</span>
          </button>
        </div>
      </div>

      {/* active pane body - section */}
      <div className="min-h-0 flex-1">
        {mode === "windows" ? (
          <WindowsFolderPane
            initialPath={windowsPath}
            onPathChange={handleWindowsPathChange}
            onOpenMixInPane={handleOpenMixInPane}
            onSwitchToMixMode={() => handleSwitchMode("mix")}
            activeFilters={activeFilters}
            onToggleFilter={(chip) => toggleDualPaneFilter(paneId, chip)}
            sortField={paneSort.field}
            sortDirection={paneSort.direction}
            onToggleSort={(field) => toggleDualPaneSort(paneId, field)}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            isPinned={isPinned}
            onTogglePin={() => toggleDualPanePin(paneId)}
          />
        ) : (
          <DualMixPane
            localStack={localStack}
            originFolderPath={originFolderPath}
            activeFilters={activeFilters}
            onToggleFilter={(chip) => toggleDualPaneFilter(paneId, chip)}
            sortField={paneSort.field}
            sortDirection={paneSort.direction}
            onToggleSort={(field) => toggleDualPaneSort(paneId, field)}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            isPinned={isPinned}
            onTogglePin={() => toggleDualPanePin(paneId)}
            onChangeStack={handleChangeStack}
            onSelectRootMix={handleSelectRootMix}
            onOpenMixPath={handleOpenMixInPane}
            onNavigateToWindowsFolder={handleNavigateToWindowsFolder}
            onRequestOverwrite={onRequestOverwrite}
            onRequestDeleteEntries={onRequestDeleteEntries}
            onRequestRenameEntry={onRequestRenameEntry}
            onRequestReplaceEntryContent={onRequestReplaceEntryContent}
            onCommitInsert={onCommitInsert}
            onCommitCopyFromMix={onCommitCopyFromMix}
            onCommitDuplicateEntries={onCommitDuplicateEntries}
            onCommitReplaceEntryContent={onCommitReplaceEntryContent}
            isMutatingArchive={isMutatingArchive}
          />
        )}
      </div>
    </div>
  );
}

/**
 * XCC Mixer-style dual-pane explorer tab rendered in the central workbench area.
 * - Splits into two resizable panes (`50%` / `50%`), each independently switching between
 *   a host Windows folder and an open `.mix` archive with per-pane Back/Forward history.
 * - Supports bidirectional batch Drag & Drop, multi-select deletion with confirmation,
 *   and persisted filter/sort preferences per pane.
 */
export function DualExplorerView() {
  const { t } = useTranslation();
  const gameDir = useGameStore((state) => state.gameDir);
  const refreshMixFromDto = useMixStore((state) => state.refreshMixFromDto);
  const bumpDualPreviewRevision = useMixStore((state) => state.bumpDualPreviewRevision);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const [pendingOverwrite, setPendingOverwrite] = useState<PendingMixOverwrite | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingMixDelete | null>(null);
  const [pendingRename, setPendingRename] = useState<PendingMixRename | null>(null);
  const [pendingReplace, setPendingReplace] = useState<PendingMixReplace | null>(null);
  const [renameInputValue, setRenameInputValue] = useState("");
  const [renameBackendError, setRenameBackendError] = useState<string | null>(null);
  const [isMutatingArchive, setIsMutatingArchive] = useState(false);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  /** Focuses and selects the filename stem when the MIX entry rename modal opens. */
  useEffect(() => {
    if (!pendingRename) return;
    const inputElement = renameInputRef.current;
    if (!inputElement) return;
    inputElement.focus();
    const initialName = getSuggestedExtractFilename(pendingRename.entry);
    const dotIndex = initialName.lastIndexOf(".");
    if (dotIndex > 0) inputElement.setSelectionRange(0, dotIndex);
    else inputElement.select();
  }, [pendingRename]);

  /** Opens the MIX entry rename modal pre-filled with the current or suggested filename. */
  function handleRequestRenameEntry(pending: PendingMixRename) {
    setPendingRename(pending);
    setRenameInputValue(getSuggestedExtractFilename(pending.entry));
    setRenameBackendError(null);
  }

  /** Real-time inline validation for MIX entry rename collisions, reserved names, and separators. */
  const renameValidationError = useMemo(() => {
    if (!pendingRename) return null;
    const trimmed = renameInputValue.trim();
    if (trimmed.length === 0) return null;
    if (trimmed.includes("/") || trimmed.includes("\\"))
      return t("mixExplorer.modals.renameValidationSeparators");
    if (trimmed.toLowerCase() === "local mix database.dat")
      return t("mixExplorer.modals.renameValidationReservedLmd");

    const collidingEntry = pendingRename.targetArchive.entries.find(
      (candidate) =>
        candidate.id !== pendingRename.entry.id &&
        candidate.name !== null &&
        candidate.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (collidingEntry)
      return t("mixExplorer.modals.renameValidationCollision", {
        name: collidingEntry.name ?? trimmed,
      });
    return null;
  }, [pendingRename, renameInputValue, t]);

  const activeRenameError = renameValidationError ?? renameBackendError;

  /** Executes atomic `mix_insert_files` and refreshes the shared MIX store state. */
  async function handleCommitInsert(targetArchive: MixInfoDto, files: WindowsDraggedFile[]) {
    setIsMutatingArchive(true);
    try {
      const updatedArchive = await mixInsertFiles(
        targetArchive.mixId,
        files.map((file) => file.path),
      );
      evictMixThumbnails(targetArchive.mixId);
      refreshMixFromDto(updatedArchive);
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.insertedFiles", {
          count: files.length,
          archiveName: updatedArchive.name,
          total: updatedArchive.entries.length,
        }),
      );
      if (targetArchive.isEncrypted) {
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.reencryptedWarning", { archiveName: updatedArchive.name }),
        );
      }
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.insertFailed", {
          archiveName: targetArchive.name,
          error: String(error),
        }),
      );
    } finally {
      setIsMutatingArchive(false);
    }
  }

  /** Executes atomic `mix_copy_entries` and refreshes the shared MIX store state. */
  async function handleCommitCopyFromMix(
    sourceMixId: number,
    entries: MixDraggedEntry[],
    targetArchive: MixInfoDto,
  ) {
    setIsMutatingArchive(true);
    try {
      const updatedArchive = await mixCopyEntries(
        sourceMixId,
        entries.map((entry) => entry.entryId),
        targetArchive.mixId,
      );
      evictMixThumbnails(targetArchive.mixId);
      refreshMixFromDto(updatedArchive);
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.entriesCopiedToMix", {
          count: entries.length,
          archiveName: updatedArchive.name,
          total: updatedArchive.entries.length,
        }),
      );
      if (targetArchive.isEncrypted)
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.reencryptedWarning", { archiveName: updatedArchive.name }),
        );
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.entriesCopyToMixFailed", {
          archiveName: targetArchive.name,
          error: String(error),
        }),
      );
    } finally {
      setIsMutatingArchive(false);
    }
  }

  /** Executes atomic `mix_delete_entries` and refreshes the shared MIX store state. */
  async function handleCommitDelete(targetArchive: MixInfoDto, entries: MixEntryDto[]) {
    setIsMutatingArchive(true);
    try {
      const updatedArchive = await mixDeleteEntries(
        targetArchive.mixId,
        entries.map((entry) => entry.id),
      );
      evictMixThumbnails(targetArchive.mixId);
      refreshMixFromDto(updatedArchive);
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.entriesDeleted", {
          count: entries.length,
          archiveName: updatedArchive.name,
          remaining: updatedArchive.entries.length,
        }),
      );
      if (targetArchive.isEncrypted) {
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.reencryptedWarning", { archiveName: updatedArchive.name }),
        );
      }
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.entriesDeleteFailed", {
          archiveName: targetArchive.name,
          error: String(error),
        }),
      );
    } finally {
      setIsMutatingArchive(false);
    }
  }

  /** Executes atomic `mix_duplicate_entries` and refreshes the shared MIX store state. */
  async function handleCommitDuplicateEntries(targetArchive: MixInfoDto, entryIds: number[]) {
    if (entryIds.length === 0) return;
    setIsMutatingArchive(true);
    try {
      const updatedArchive = await mixDuplicateEntries(targetArchive.mixId, entryIds);
      evictMixThumbnails(targetArchive.mixId);
      refreshMixFromDto(updatedArchive);
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.entriesDuplicated", {
          count: entryIds.length,
          archiveName: updatedArchive.name,
          total: updatedArchive.entries.length,
        }),
      );
      if (targetArchive.isEncrypted)
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.reencryptedWarning", { archiveName: updatedArchive.name }),
        );
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.entriesDuplicateFailed", {
          archiveName: targetArchive.name,
          error: String(error),
        }),
      );
    } finally {
      setIsMutatingArchive(false);
    }
  }

  /** Executes atomic `mix_rename_entry`, keeping the modal open with inline error on failure. */
  async function handleCommitRenameEntry(
    targetArchive: MixInfoDto,
    entry: MixEntryDto,
    newName: string,
  ) {
    const trimmedName = newName.trim();
    if (trimmedName.length === 0 || renameValidationError !== null || isMutatingArchive) return;

    if (trimmedName === getEntryDisplayName(entry)) {
      setPendingRename(null);
      setRenameBackendError(null);
      return;
    }

    setIsMutatingArchive(true);
    setRenameBackendError(null);
    try {
      const updatedArchive = await mixRenameEntry(targetArchive.mixId, entry.id, trimmedName);
      setPendingRename(null);
      evictMixThumbnails(targetArchive.mixId);
      refreshMixFromDto(updatedArchive);
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.entryRenamed", {
          oldName: getEntryDisplayName(entry),
          newName: trimmedName,
          archiveName: updatedArchive.name,
        }),
      );
      if (targetArchive.isEncrypted)
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.reencryptedWarning", { archiveName: updatedArchive.name }),
        );
    } catch (error) {
      const errorText = String(error);
      setRenameBackendError(errorText);
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.entryRenameFailed", {
          archiveName: targetArchive.name,
          error: errorText,
        }),
      );
    } finally {
      setIsMutatingArchive(false);
    }
  }

  /** Executes atomic `mix_replace_entry_content`, refreshes caches/preview, and reloads open tabs. */
  async function handleCommitReplaceEntryContent(
    targetArchive: MixInfoDto,
    targetEntry: MixEntryDto,
    source: ReplaceMixEntrySourceDto,
    sourceName: string,
  ) {
    const targetName = getEntryDisplayName(targetEntry);
    setIsMutatingArchive(true);
    try {
      const updatedArchive = await mixReplaceEntryContent(
        targetArchive.mixId,
        targetEntry.id,
        source,
      );
      evictMixThumbnails(targetArchive.mixId);
      refreshMixFromDto(updatedArchive);
      bumpDualPreviewRevision();
      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.entryContentReplaced", {
          targetName,
          sourceName,
          archiveName: updatedArchive.name,
        }),
      );
      if (targetArchive.isEncrypted)
        addLog(
          "warning",
          "MIX",
          t("mixExplorer.logs.reencryptedWarning", { archiveName: updatedArchive.name }),
        );
      await reloadOpenTabsForMixEntry(targetArchive.mixId, targetEntry.id, (reloadedName) => {
        addLog("info", "MIX", t("mixExplorer.logs.openTabReloaded", { name: reloadedName }));
      });
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("mixExplorer.logs.entryContentReplaceFailed", {
          targetName,
          archiveName: targetArchive.name,
          error: String(error),
        }),
      );
    } finally {
      setIsMutatingArchive(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950">
      <ResizablePanelGroup orientation="horizontal">
        {/* left pane - section */}
        <ResizablePanel defaultSize="50%" minSize="25%">
          <ExplorerPaneContainer
            paneId="left"
            title={t("mixExplorer.dualTarget.leftPane")}
            initialMode="windows"
            initialWindowsPath={gameDir}
            onRequestOverwrite={setPendingOverwrite}
            onRequestDeleteEntries={setPendingDelete}
            onRequestRenameEntry={handleRequestRenameEntry}
            onRequestReplaceEntryContent={setPendingReplace}
            onCommitInsert={handleCommitInsert}
            onCommitCopyFromMix={handleCommitCopyFromMix}
            onCommitDuplicateEntries={handleCommitDuplicateEntries}
            onCommitReplaceEntryContent={handleCommitReplaceEntryContent}
            isMutatingArchive={isMutatingArchive}
          />
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* right pane - section */}
        <ResizablePanel defaultSize="50%" minSize="25%">
          <ExplorerPaneContainer
            paneId="right"
            title={t("mixExplorer.dualTarget.rightPane")}
            initialMode="mix"
            initialWindowsPath={gameDir}
            onRequestOverwrite={setPendingOverwrite}
            onRequestDeleteEntries={setPendingDelete}
            onRequestRenameEntry={handleRequestRenameEntry}
            onRequestReplaceEntryContent={setPendingReplace}
            onCommitInsert={handleCommitInsert}
            onCommitCopyFromMix={handleCommitCopyFromMix}
            onCommitDuplicateEntries={handleCommitDuplicateEntries}
            onCommitReplaceEntryContent={handleCommitReplaceEntryContent}
            isMutatingArchive={isMutatingArchive}
          />
        </ResizablePanel>
      </ResizablePanelGroup>

      {/* overwrite confirmation modal - component */}
      {pendingOverwrite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dual-explorer-overwrite-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <h2
                id="dual-explorer-overwrite-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.modals.overwriteMixTitle", {
                  archiveName: pendingOverwrite.targetArchive.name,
                })}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>{t("mixExplorer.modals.overwriteMixDescription")}</p>
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-amber-300">
                {pendingOverwrite.conflictingNames.map((name) => (
                  <li key={name} className="truncate">
                    {name}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={() => setPendingOverwrite(null)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingOverwrite;
                  setPendingOverwrite(null);
                  if (pending.kind === "windows-files")
                    void handleCommitInsert(pending.targetArchive, pending.files);
                  else
                    void handleCommitCopyFromMix(
                      pending.sourceMixId,
                      pending.entries,
                      pending.targetArchive,
                    );
                }}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                {t("mixExplorer.actions.overwrite")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* delete mix entries confirmation modal - component */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dual-explorer-delete-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
              <h2
                id="dual-explorer-delete-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.modals.deleteMixTitle", {
                  count: pendingDelete.entries.length,
                  archiveName: pendingDelete.targetArchive.name,
                })}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>{t("mixExplorer.modals.deleteMixDescription")}</p>
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-red-300">
                {pendingDelete.entries.map((entry) => (
                  <li key={entry.id} className="truncate">
                    {getEntryDisplayName(entry)}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingDelete;
                  setPendingDelete(null);
                  void handleCommitDelete(pending.targetArchive, pending.entries);
                }}
                className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
              >
                {t("mixExplorer.actions.delete")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* rename mix entry modal - component */}
      {pendingRename && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dual-explorer-rename-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <Pencil className="h-4 w-4 shrink-0 text-amber-400" />
              <h2
                id="dual-explorer-rename-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.modals.renameMixTitle", {
                  archiveName: pendingRename.targetArchive.name,
                })}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <label
                htmlFor="dual-explorer-rename-input"
                className="block text-[11px] text-zinc-400"
              >
                {t("mixExplorer.modals.renameNewNameFor")}{" "}
                <span className="font-mono text-zinc-200">
                  {getEntryDisplayName(pendingRename.entry)}
                </span>
                :
              </label>
              <input
                ref={renameInputRef}
                id="dual-explorer-rename-input"
                type="text"
                value={renameInputValue}
                onChange={(event) => {
                  setRenameInputValue(event.target.value);
                  setRenameBackendError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleCommitRenameEntry(
                      pendingRename.targetArchive,
                      pendingRename.entry,
                      renameInputValue,
                    );
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setPendingRename(null);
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
                  setPendingRename(null);
                  setRenameBackendError(null);
                }}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={
                  renameInputValue.trim().length === 0 ||
                  renameValidationError !== null ||
                  isMutatingArchive
                }
                onClick={() =>
                  void handleCommitRenameEntry(
                    pendingRename.targetArchive,
                    pendingRename.entry,
                    renameInputValue,
                  )
                }
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {t("common.rename")}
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
          aria-labelledby="dual-explorer-replace-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <h2
                id="dual-explorer-replace-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.modals.replaceMismatchTitle")}
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>
                {t("mixExplorer.modals.replaceMismatchDescription", {
                  sourceName: pendingReplace.sourceName,
                  sourceExt: pendingReplace.sourceExt,
                  targetName: getEntryDisplayName(pendingReplace.targetEntry),
                  targetExt: pendingReplace.targetExt,
                  archiveName: pendingReplace.targetArchive.name,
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
                  void handleCommitReplaceEntryContent(
                    pending.targetArchive,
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
