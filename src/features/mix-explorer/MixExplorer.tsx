import {
  AlertTriangle,
  Archive,
  ChevronDown,
  ChevronRight,
  Columns2,
  Download,
  ExternalLink,
  Folder,
  FolderDown,
  FolderOpen,
  Gamepad2,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  PackagePlus,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  iniOpenFromMix,
  mixDeleteEntries,
  mixExtractAll,
  mixExtractEntries,
  mixExtractEntry,
  mixInsertFiles,
  openDirectoryDialog,
  openFileDialog,
  saveFileDialog,
  shpOpenFromMix,
  tmpOpenFromMix,
  vxlOpenFromMix,
} from "../../services/tauri/commands";
import { useGameStore } from "../../stores/useGameStore";
import { type FavoriteFolderItem, useMixStore } from "../../stores/useMixStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { MixEntryDto, MixInfoDto } from "../../types/ipc";
import { DualAssetPreviewPane } from "./components/DualAssetPreviewPane";
import { MixEntryList } from "./components/MixEntryList";
import { MixPackModal } from "./components/MixPackModal";
import { MixThumbnailGrid } from "./components/MixThumbnailGrid";
import {
  endExplorerDrag,
  hasExplorerDragPayload,
  joinFsPath,
  parseExplorerDragPayload,
  type WindowsDraggedFile,
} from "./components/WindowsFolderPane";
import {
  formatByteSize,
  formatEntryHexId,
  getEntryDisplayName,
  getSuggestedExtractFilename,
  isFilterChipActive,
  matchesEntryFilter,
  MIX_FILTER_CHIPS,
} from "./utils/mixHelpers";
import { evictMixThumbnails } from "./utils/thumbnailCache";

type ExplorerViewMode = "list" | "grid";

interface PendingMixOverwrite {
  targetArchive: MixInfoDto;
  files: WindowsDraggedFile[];
  conflictingNames: string[];
}

interface PendingMixDelete {
  targetArchive: MixInfoDto;
  entries: MixEntryDto[];
}

/** Extracts the trailing folder name from a filesystem path for compact display. */
function getFolderDisplayName(folderPath: string): string {
  const segments = folderPath.split(/[\\/]/).filter((segment) => segment.length > 0);
  return segments[segments.length - 1] ?? folderPath;
}

/**
 * Unified MIX Explorer panel replacing XCC Mixer and XCC MIX Editor.
 * - Exposes the Tiberian Sun game directory `.mix` files open by default at the top.
 * - Opens multiple root `.mix` archives, navigates nested `.mix` files, and packs directories.
 * - Filters entries by name/hex ID and asset kind, toggling between dense list and SHP thumbnail grid.
 * - Accepts dropped files from Windows folder panes with overwrite conflict confirmation.
 */
export function MixExplorer() {
  const gameDir = useGameStore((state) => state.gameDir);
  const mixFiles = useGameStore((state) => state.mixFiles);
  const setGameDirectory = useGameStore((state) => state.setGameDirectory);

  const archives = useMixStore((state) => state.archives);
  const rootMixIds = useMixStore((state) => state.rootMixIds);
  const navigationStack = useMixStore((state) => state.navigationStack);
  const selectedEntry = useMixStore((state) => state.selectedEntry);
  const isLoadingMix = useMixStore((state) => state.isLoading);
  const focusedDualPane = useMixStore((state) => state.focusedDualPane);
  const dualPaneAssignments = useMixStore((state) => state.dualPaneAssignments);
  const dualPreviewAsset = useMixStore((state) => state.dualPreviewAsset);
  const favoriteFolders = useMixStore((state) => state.favoriteFolders);
  const sidebarFilters = useMixStore((state) => state.sidebarFilters);
  const toggleSidebarFilter = useMixStore((state) => state.toggleSidebarFilter);
  const openMixFile = useMixStore((state) => state.openMixFile);
  const openNestedMix = useMixStore((state) => state.openNestedMix);
  const navigateToStackIndex = useMixStore((state) => state.navigateToStackIndex);
  const focusRootMix = useMixStore((state) => state.focusRootMix);
  const assignMixToFocusedPane = useMixStore((state) => state.assignMixToFocusedPane);
  const assignFolderToFocusedPane = useMixStore((state) => state.assignFolderToFocusedPane);
  const addFavoritePath = useMixStore((state) => state.addFavoritePath);
  const removeFavoritePath = useMixStore((state) => state.removeFavoritePath);
  const addQuickShortcut = useMixStore((state) => state.addQuickShortcut);
  const selectEntry = useMixStore((state) => state.selectEntry);
  const refreshMixFromDto = useMixStore((state) => state.refreshMixFromDto);
  const closeMix = useMixStore((state) => state.closeMix);

  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const loadPaletteFromMix = usePaletteStore((state) => state.loadPaletteFromMix);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const tabs = useWorkbenchStore((state) => state.tabs);
  const activeTabId = useWorkbenchStore((state) => state.activeTabId);
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const openDualExplorerTab = useWorkbenchStore((state) => state.openDualExplorerTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );
  const isDualExplorerActive = activeTab?.kind === "dual-explorer";

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedEntryIds, setSelectedEntryIds] = useState<number[]>([]);
  const [anchorEntryId, setAnchorEntryId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<ExplorerViewMode>("list");
  const [isPackModalOpen, setIsPackModalOpen] = useState(false);
  const [isFavoritesExpanded, setIsFavoritesExpanded] = useState(true);
  const [isGameDirExpanded, setIsGameDirExpanded] = useState(true);
  const [isRootsExpanded, setIsRootsExpanded] = useState(true);
  const [isBusyAction, setIsBusyAction] = useState(false);
  const [isDragOverArchive, setIsDragOverArchive] = useState(false);
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingMixOverwrite | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingMixDelete | null>(null);
  const [dualSidebarTab, setDualSidebarTab] = useState<"mix" | "preview">("mix");

  /** Switches the Dual Explorer sidebar to Preview when a previewable asset is selected. */
  useEffect(() => {
    if (dualPreviewAsset) setDualSidebarTab("preview");
    else setDualSidebarTab("mix");
  }, [dualPreviewAsset]);

  const activeStackItem =
    navigationStack.length > 0 ? navigationStack[navigationStack.length - 1] : null;
  const activeArchive = activeStackItem ? archives[activeStackItem.mixId] ?? null : null;
  const activeRootMixId = navigationStack.length > 0 ? navigationStack[0].mixId : null;
  const parentArchiveName =
    navigationStack.length > 1 ? navigationStack[navigationStack.length - 2].name : null;
  const nestedPathLabel =
    navigationStack.length > 1
      ? navigationStack
          .slice(1)
          .map((segment) => segment.name)
          .join(" › ")
      : null;

  /** Resets search text and multi-selection whenever the user navigates to a different MIX archive. */
  useEffect(() => {
    setSearchQuery("");
    setSelectedEntryIds([]);
    setAnchorEntryId(null);
  }, [activeArchive?.mixId]);

  /** Prunes stale selected entry IDs after deletions in the active archive. */
  useEffect(() => {
    if (!activeArchive) return;
    const validIds = new Set(activeArchive.entries.map((entry) => entry.id));
    setSelectedEntryIds((previous) => {
      const next = previous.filter((id) => validIds.has(id));
      return next.length === previous.length ? previous : next;
    });
  }, [activeArchive]);

  const openRootPathSet = useMemo(() => {
    const paths = new Set<string>();
    for (const mixId of rootMixIds) {
      const archivePath = archives[mixId]?.path;
      if (archivePath) paths.add(archivePath.toLowerCase());
    }
    return paths;
  }, [archives, rootMixIds]);

  /** Filters active archive entries and pins nested `.mix` containers at the top like folders. */
  const filteredEntries = useMemo(() => {
    if (!activeArchive) return [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return activeArchive.entries
      .filter((entry) => matchesEntryFilter(entry, sidebarFilters, normalizedQuery))
      .sort((first, second) => {
        const firstRank = first.kind === "mix" ? 0 : 1;
        const secondRank = second.kind === "mix" ? 0 : 1;
        return firstRank - secondRank;
      });
  }, [activeArchive, sidebarFilters, searchQuery]);

  const selectedEntryIdSet = useMemo(() => new Set(selectedEntryIds), [selectedEntryIds]);

  const selectedEntries = useMemo(
    () => filteredEntries.filter((entry) => selectedEntryIdSet.has(entry.id)),
    [filteredEntries, selectedEntryIdSet],
  );

  const activeSelectedEntry = useMemo(() => {
    if (!activeArchive) return null;
    if (selectedEntries.length === 1) return selectedEntries[0];
    if (selectedEntries.length > 1) return null;
    if (!selectedEntry || selectedEntry.mixId !== activeArchive.mixId) return null;
    return activeArchive.entries.find((entry) => entry.id === selectedEntry.entryId) ?? null;
  }, [activeArchive, selectedEntries, selectedEntry]);

  /** Prompts for the local Tiberian Sun installation folder and indexes its MIX archives. */
  async function handleConfigureGameDir() {
    const selectedDir = await openDirectoryDialog({
      title: "Selecionar pasta de instalação do Tiberian Sun",
    });
    if (!selectedDir) return;
    await setGameDirectory(selectedDir);
  }

  /** Opens one or more `.mix` archives via the native file dialog. */
  async function handleOpenMixDialog() {
    const selectedPaths = await openFileDialog({
      title: "Abrir arquivo .mix",
      multiple: true,
      filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
    });
    if (!selectedPaths) return;

    const pathList = Array.isArray(selectedPaths) ? selectedPaths : [selectedPaths];
    for (const filePath of pathList) {
      const opened = await openMixFile(filePath);
      if (opened && isDualExplorerActive) assignMixToFocusedPane(opened.mixId);
    }
  }

  /** Opens a game-directory `.mix` archive and routes it to the focused Dual Explorer pane when active. */
  async function handleOpenGameDirMix(fullPath: string) {
    const opened = await openMixFile(fullPath);
    if (opened && isDualExplorerActive) assignMixToFocusedPane(opened.mixId);
  }

  /** Prompts for a host directory and adds it to the persisted Favorites drawer. */
  async function handleAddFavoriteFolder(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const chosenDirectory = await openDirectoryDialog({
      title: "Adicionar pasta aos favoritos",
    });
    if (!chosenDirectory) return;
    addFavoritePath(chosenDirectory, "folder");
  }

  /** Opens a favorite `.mix` archive or routes a favorite folder into the focused Dual Explorer pane. */
  async function handleActivateFavorite(item: FavoriteFolderItem) {
    if (item.kind === "mix") {
      const opened = await openMixFile(item.path);
      if (opened && isDualExplorerActive) assignMixToFocusedPane(opened.mixId);
      return;
    }

    if (!isDualExplorerActive) openDualExplorerTab();
    assignFolderToFocusedPane(item.path);
  }

  /** Focuses a root archive in the sidebar or assigns it to the active Dual Explorer pane. */
  function handleSelectRootMix(mixId: number) {
    if (isDualExplorerActive) {
      assignMixToFocusedPane(mixId);
      return;
    }
    focusRootMix(mixId);
  }

  /** Closes a root archive and purges its cached thumbnails from memory. */
  async function handleCloseRootMix(mixId: number) {
    evictMixThumbnails(mixId);
    await closeMix(mixId);
  }

  /** Navigates one level up in the nested MIX stack. */
  function handleNavigateUp() {
    if (navigationStack.length > 1) navigateToStackIndex(navigationStack.length - 2);
  }

  /** Atomically inserts dropped Windows files into the target root MIX archive. */
  async function commitInsertFiles(targetArchive: MixInfoDto, files: WindowsDraggedFile[]) {
    setIsBusyAction(true);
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
        `${files.length} arquivo(s) inserido(s) em "${updatedArchive.name}" (${updatedArchive.entries.length} entradas).`,
      );
      if (targetArchive.isEncrypted) {
        addLog(
          "warning",
          "MIX",
          `O arquivo "${updatedArchive.name}" era criptografado e foi regravado sem criptografia (compatível com Tiberian Sun).`,
        );
      }
    } catch (error) {
      addLog("error", "MIX", `Falha ao inserir arquivos em "${targetArchive.name}": ${String(error)}`);
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Highlights the active MIX viewport when Windows files are dragged over it. */
  function handleArchiveDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!activeArchive) return;
    if (!hasExplorerDragPayload(event.dataTransfer, "windows-files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!isDragOverArchive) setIsDragOverArchive(true);
  }

  /** Clears the drop-zone highlight when leaving the active MIX viewport. */
  function handleArchiveDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragOverArchive(false);
  }

  /** Validates dropped Windows files against the active MIX and prompts on name collisions. */
  async function handleArchiveDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragOverArchive(false);
    if (!activeArchive) return;

    const payload = parseExplorerDragPayload(event.dataTransfer);
    endExplorerDrag();
    if (!payload || payload.source !== "windows-files") return;

    if (activeArchive.path === null) {
      addLog(
        "warning",
        "MIX",
        `Não é possível inserir arquivos diretamente no MIX aninhado "${activeArchive.name}". Extraia-o e reempacote para editar.`,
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
      setPendingOverwrite({
        targetArchive: activeArchive,
        files: payload.files,
        conflictingNames,
      });
      return;
    }

    await commitInsertFiles(activeArchive, payload.files);
  }

  /** Opens SHP/INI/VXL/TMP entries in their studios, activates PAL entries, or enters nested MIX archives. */
  async function handleActivateEntry(entry: MixEntryDto) {
    if (!activeArchive) return;

    if (entry.kind === "shp") {
      setIsBusyAction(true);
      try {
        const shpInfo = await shpOpenFromMix(activeArchive.mixId, entry.id);
        await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
        openShpTab(shpInfo, { mixId: activeArchive.mixId, entryId: entry.id });
        addLog(
          "success",
          "SHP",
          `Sprite "${shpInfo.name}" aberto (${shpInfo.width}×${shpInfo.height}, ${shpInfo.frameCount} frame(s)).`,
        );
      } catch (error) {
        addLog("error", "SHP", `Falha ao abrir SHP do MIX: ${String(error)}`);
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
          `Configuração "${iniInfo.name}" aberta (${iniInfo.sections.length} seções).`,
        );
      } catch (error) {
        addLog("error", "INI", `Falha ao abrir INI do MIX: ${String(error)}`);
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
        addLog(
          "success",
          "VXL",
          `Modelo "${vxlInfo.name}" aberto (${vxlInfo.sections.length} seção(ões)${vxlInfo.hasHva ? `, HVA ${vxlInfo.hvaFrameCount} frame(s)` : ""}).`,
        );
      } catch (error) {
        addLog("error", "VXL", `Falha ao abrir VXL do MIX: ${String(error)}`);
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
          `Terreno "${tmpInfo.name}" aberto (${tmpInfo.blocksX}×${tmpInfo.blocksY}, ${tmpInfo.tileCount} sub-tile(s)).`,
        );
      } catch (error) {
        addLog("error", "TMP", `Falha ao abrir TMP do MIX: ${String(error)}`);
      } finally {
        setIsBusyAction(false);
      }
      return;
    }

    if (entry.kind === "pal") {
      await loadPaletteFromMix(activeArchive.mixId, entry.id);
      return;
    }

    if (entry.kind === "mix") {
      await openNestedMix(activeArchive.mixId, entry.id);
      return;
    }

    addLog(
      "info",
      "MIX",
      `Entrada "${getEntryDisplayName(entry)}" (${entry.kind.toUpperCase()}) disponível para extração.`,
    );
  }

  /** Prompts for a destination file path and extracts a single MIX entry to disk. */
  async function handleExtractEntry(entry: MixEntryDto) {
    if (!activeArchive) return;

    const suggestedFilename = getSuggestedExtractFilename(entry);
    const destinationPath = await saveFileDialog({
      title: `Extrair ${suggestedFilename}`,
      defaultPath: suggestedFilename,
    });
    if (!destinationPath) return;

    setIsBusyAction(true);
    try {
      await mixExtractEntry(activeArchive.mixId, entry.id, destinationPath);
      addLog(
        "success",
        "MIX",
        `Entrada "${getEntryDisplayName(entry)}" extraída para "${destinationPath}".`,
      );
    } catch (error) {
      addLog("error", "MIX", `Falha ao extrair entrada: ${String(error)}`);
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Handles single, `Ctrl+Click`, and `Shift+Click` selection across visible MIX entries. */
  function handleRowClick(entry: MixEntryDto, event: React.MouseEvent<HTMLDivElement>) {
    if (!activeArchive) return;

    if (event.shiftKey && anchorEntryId !== null) {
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

    if (event.ctrlKey || event.metaKey) {
      setSelectedEntryIds((previous) =>
        previous.includes(entry.id)
          ? previous.filter((id) => id !== entry.id)
          : [...previous, entry.id],
      );
      setAnchorEntryId(entry.id);
      selectEntry(activeArchive.mixId, entry.id);
      return;
    }

    setSelectedEntryIds([entry.id]);
    setAnchorEntryId(entry.id);
    selectEntry(activeArchive.mixId, entry.id);
  }

  /** Preserves multi-selection on right-click or selects the right-clicked entry alone. */
  function handleContextMenuEntry(entry: MixEntryDto) {
    if (!activeArchive || selectedEntryIdSet.has(entry.id)) return;
    setSelectedEntryIds([entry.id]);
    setAnchorEntryId(entry.id);
    selectEntry(activeArchive.mixId, entry.id);
  }

  /** Selects every visible entry in the active MIX archive (`Ctrl+A`). */
  function handleSelectAll() {
    const allIds = filteredEntries.map((entry) => entry.id);
    setSelectedEntryIds(allIds);
    setAnchorEntryId(allIds[0] ?? null);
  }

  /** Prompts for a destination directory and extracts multiple selected MIX entries in one batch. */
  async function handleExtractEntries(entriesToExtract: MixEntryDto[]) {
    if (!activeArchive || entriesToExtract.length === 0) return;

    const destinationDir = await openDirectoryDialog({
      title: `Extrair ${entriesToExtract.length} arquivo(s) de ${activeArchive.name}`,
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
        `${extractedCount} arquivo(s) extraído(s) de "${activeArchive.name}" para "${destinationDir}".`,
      );
    } catch (error) {
      addLog("error", "MIX", `Falha ao extrair arquivos: ${String(error)}`);
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Opens the delete confirmation modal for selected entries in a writable root MIX archive. */
  function handleRequestDeleteEntries(entriesToDelete: MixEntryDto[]) {
    if (!activeArchive || entriesToDelete.length === 0) return;
    if (activeArchive.path === null) {
      addLog(
        "warning",
        "MIX",
        `Não é possível excluir entradas diretamente do MIX aninhado "${activeArchive.name}". Extraia-o e reempacote para editar.`,
      );
      return;
    }
    setPendingDelete({ targetArchive: activeArchive, entries: entriesToDelete });
  }

  /** Atomically removes confirmed entries from the target root MIX archive and refreshes state. */
  async function commitDeleteEntries(targetArchive: MixInfoDto, entries: MixEntryDto[]) {
    setIsBusyAction(true);
    try {
      const updatedArchive = await mixDeleteEntries(
        targetArchive.mixId,
        entries.map((entry) => entry.id),
      );
      evictMixThumbnails(targetArchive.mixId);
      refreshMixFromDto(updatedArchive);
      setSelectedEntryIds([]);
      setAnchorEntryId(null);
      addLog(
        "success",
        "MIX",
        `${entries.length} entrada(s) removida(s) de "${updatedArchive.name}" (${updatedArchive.entries.length} entradas restantes).`,
      );
      if (targetArchive.isEncrypted) {
        addLog(
          "warning",
          "MIX",
          `O arquivo "${updatedArchive.name}" era criptografado e foi regravado sem criptografia (compatível com Tiberian Sun).`,
        );
      }
    } catch (error) {
      addLog(
        "error",
        "MIX",
        `Falha ao excluir entradas de "${targetArchive.name}": ${String(error)}`,
      );
    } finally {
      setIsBusyAction(false);
    }
  }

  /** Prompts for a destination directory and extracts every entry of the target MIX archive. */
  async function handleExtractAll(mixId: number, archiveName: string) {
    const destinationDir = await openDirectoryDialog({
      title: `Extrair tudo de ${archiveName}`,
    });
    if (!destinationDir) return;

    setIsBusyAction(true);
    try {
      const extractedCount = await mixExtractAll(mixId, destinationDir);
      addLog(
        "success",
        "MIX",
        `${extractedCount} arquivo(s) extraído(s) de "${archiveName}" para "${destinationDir}".`,
      );
    } catch (error) {
      addLog("error", "MIX", `Falha ao extrair "${archiveName}": ${String(error)}`);
    } finally {
      setIsBusyAction(false);
    }
  }

  const canOpenSelectedEntry =
    activeSelectedEntry !== null &&
    (activeSelectedEntry.kind === "shp" ||
      activeSelectedEntry.kind === "ini" ||
      activeSelectedEntry.kind === "vxl" ||
      activeSelectedEntry.kind === "tmp" ||
      activeSelectedEntry.kind === "pal" ||
      activeSelectedEntry.kind === "mix");

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-200">
      {/* header actions - section */}
      <div className="flex items-center justify-between gap-1.5 border-b border-zinc-800 px-2.5 py-2">
        <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
          MIX Explorer
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={openDualExplorerTab}
            title="Abrir Dual Explorer (XCC)"
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] font-medium transition-colors ${
              isDualExplorerActive
                ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-amber-300"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5 text-amber-400" />
            <span>Dual</span>
          </button>
          <button
            type="button"
            onClick={handleOpenMixDialog}
            disabled={isLoadingMix || isBusyAction}
            title="Abrir arquivo .mix"
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>Abrir</span>
          </button>
          <button
            type="button"
            onClick={() => setIsPackModalOpen(true)}
            disabled={isBusyAction}
            title="Empacotar pasta em um novo arquivo .mix"
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            <PackagePlus className="h-3.5 w-3.5 text-sky-400" />
            <span>Pack</span>
          </button>
        </div>
      </div>

      {/* dual explorer sidebar tabs - section */}
      {isDualExplorerActive && (
        <div className="flex border-b border-zinc-800 bg-zinc-900/50">
          <button
            type="button"
            onClick={() => setDualSidebarTab("mix")}
            className={`flex-1 border-b-2 px-2 py-1.5 text-[11px] font-medium transition-colors ${
              dualSidebarTab === "mix"
                ? "border-amber-400 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            MIX / Pasta
          </button>
          <button
            type="button"
            onClick={() => setDualSidebarTab("preview")}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-1.5 text-[11px] font-medium transition-colors ${
              dualSidebarTab === "preview"
                ? "border-amber-400 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span>Preview</span>
            {dualPreviewAsset && (
              <span
                aria-label="Preview disponível"
                className="h-1.5 w-1.5 rounded-full bg-amber-400"
              />
            )}
          </button>
        </div>
      )}

      {isDualExplorerActive && dualSidebarTab === "preview" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          {dualPreviewAsset ? (
            <DualAssetPreviewPane asset={dualPreviewAsset} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-xs font-medium text-zinc-300">Nenhum asset selecionado</p>
              <p className="text-[11px] text-zinc-500">
                Selecione um arquivo .shp ou .vxl no Dual Explorer para visualizar o preview.
              </p>
            </div>
          )}
        </div>
      ) : (
      <>
      {/* favorites drawer - section */}
      <div className="border-b border-zinc-800 bg-zinc-900/30">
        <div className="flex items-center justify-between gap-1 px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setIsFavoritesExpanded((expanded) => !expanded)}
            className="flex min-w-0 flex-1 items-center gap-1 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase hover:text-zinc-200"
          >
            {isFavoritesExpanded ? (
              <ChevronDown className="h-3 w-3 shrink-0" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0" />
            )}
            <Star className="h-3 w-3 shrink-0 text-amber-400" />
            <span className="truncate">Favoritos</span>
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">
              ({favoriteFolders.length})
            </span>
          </button>
          <button
            type="button"
            onClick={(event) => void handleAddFavoriteFolder(event)}
            title="Adicionar pasta aos favoritos"
            aria-label="Adicionar pasta aos favoritos"
            className="inline-flex shrink-0 items-center justify-center rounded p-0.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-amber-300"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>

        {isFavoritesExpanded && (
          <div className={`overflow-y-auto pb-1 ${isDualExplorerActive ? "max-h-48" : "max-h-36"}`}>
            {favoriteFolders.length === 0 ? (
              <p className="px-2.5 py-1.5 text-[11px] text-zinc-500">
                Clique na estrela do caminho para favoritar pastas ou .mix.
              </p>
            ) : (
              favoriteFolders.map((item) => (
                <ContextMenu key={item.id}>
                  <ContextMenuTrigger>
                    <button
                      type="button"
                      onClick={() => void handleActivateFavorite(item)}
                      title={item.path}
                      className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-xs text-zinc-300 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                    >
                      {item.kind === "mix" ? (
                        <Archive className="h-3.5 w-3.5 shrink-0 text-sky-400/80" />
                      ) : (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                    </button>
                  </ContextMenuTrigger>

                  <ContextMenuContent>
                    <ContextMenuItem onClick={() => void handleActivateFavorite(item)}>
                      <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
                      <span>Abrir no painel focado</span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() =>
                        addQuickShortcut({
                          path: item.path,
                          label: item.label,
                          kind: item.kind,
                        })
                      }
                    >
                      <Zap className="h-3.5 w-3.5 text-amber-400" />
                      <span>Adicionar aos atalhos rápidos</span>
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      onClick={() => removeFavoritePath(item.path)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remover dos favoritos</span>
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))
            )}
          </div>
        )}
      </div>

      {/* game directory mix list - section */}
      <div className="border-b border-zinc-800 bg-zinc-900/30">
        <button
          type="button"
          onClick={() => setIsGameDirExpanded((expanded) => !expanded)}
          className="flex w-full items-center justify-between gap-1.5 px-2.5 py-1.5 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase hover:text-zinc-200"
        >
          <span className="flex min-w-0 items-center gap-1">
            {isGameDirExpanded ? (
              <ChevronDown className="h-3 w-3 shrink-0" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0" />
            )}
            <Gamepad2 className="h-3 w-3 shrink-0 text-emerald-400" />
            <span className="truncate">
              Pasta do Jogo{gameDir ? ` (${getFolderDisplayName(gameDir)})` : ""}
            </span>
          </span>
          {gameDir && (
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">{mixFiles.length}</span>
          )}
        </button>

        {isGameDirExpanded && (
          <div className={`overflow-y-auto pb-1 ${isDualExplorerActive ? "max-h-56" : "max-h-36"}`}>
            {!gameDir ? (
              <div className="px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={handleConfigureGameDir}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:border-amber-500/60 hover:text-amber-300"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                  <span>Configurar pasta do TS</span>
                </button>
              </div>
            ) : mixFiles.length === 0 ? (
              <p className="px-2.5 py-1.5 text-[11px] text-zinc-500">
                Nenhum arquivo .mix encontrado na pasta.
              </p>
            ) : (
              mixFiles.map((mixName) => {
                const fullPath = joinFsPath(gameDir, mixName);
                const isAlreadyOpen = openRootPathSet.has(fullPath.toLowerCase());
                return (
                  <button
                    key={mixName}
                    type="button"
                    onClick={() => void handleOpenGameDirMix(fullPath)}
                    title={fullPath}
                    className={`flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-xs transition-colors ${
                      isAlreadyOpen
                        ? "bg-amber-500/10 text-amber-200 hover:bg-amber-500/15"
                        : "text-zinc-300 hover:bg-zinc-800/70 hover:text-zinc-100"
                    }`}
                  >
                    <Archive
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isAlreadyOpen ? "text-amber-400" : "text-sky-400/80"
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">{mixName}</span>
                    {isAlreadyOpen && (
                      <span className="shrink-0 font-mono text-[9px] text-amber-400/90">
                        ABERTO
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* open mix roots - section */}
      {rootMixIds.length > 0 && (
        <div className="border-b border-zinc-800 bg-zinc-900/40">
          <button
            type="button"
            onClick={() => setIsRootsExpanded((expanded) => !expanded)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase hover:text-zinc-200"
          >
            <span className="flex items-center gap-1">
              {isRootsExpanded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              <span>Arquivos Abertos ({rootMixIds.length})</span>
            </span>
          </button>

          {isRootsExpanded && (
            <div className={`overflow-y-auto pb-1 ${isDualExplorerActive ? "max-h-56" : "max-h-36"}`}>
              {rootMixIds.map((mixId) => {
                const archive = archives[mixId];
                if (!archive) return null;
                const isAssignedLeft = dualPaneAssignments.left?.mixId === mixId;
                const isAssignedRight = dualPaneAssignments.right?.mixId === mixId;
                const isRootActive = isDualExplorerActive
                  ? isAssignedLeft || isAssignedRight
                  : activeRootMixId === mixId;

                return (
                  <ContextMenu key={mixId}>
                    <ContextMenuTrigger>
                      <div
                        onClick={() => handleSelectRootMix(mixId)}
                        className={`group cursor-pointer px-2.5 py-1 text-xs transition-colors ${
                          isRootActive
                            ? "bg-zinc-800/90 text-zinc-100"
                            : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <Archive
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isRootActive ? "text-amber-400" : "text-sky-400/80"
                            }`}
                          />
                          <span
                            className="min-w-0 flex-1 truncate font-medium"
                            title={archive.path ?? archive.name}
                          >
                            {archive.name}
                          </span>

                          {/* archive flags - component */}
                          <div className="flex shrink-0 items-center gap-1">
                            {isDualExplorerActive && isAssignedLeft && (
                              <span
                                title="Exibido no Painel Esquerdo do Dual Explorer"
                                className="rounded bg-sky-500/20 px-1 py-0.5 font-mono text-[9px] font-semibold text-sky-300"
                              >
                                ESQ
                              </span>
                            )}
                            {isDualExplorerActive && isAssignedRight && (
                              <span
                                title="Exibido no Painel Direito do Dual Explorer"
                                className="rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-300"
                              >
                                DIR
                              </span>
                            )}
                            {archive.isEncrypted && (
                              <span
                                title="Cabeçalho criptografado com Blowfish"
                                className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-300"
                              >
                                <Lock className="h-2.5 w-2.5" />
                                ENC
                              </span>
                            )}
                            {archive.hasChecksum && (
                              <span
                                title="Checksum SHA-1 presente"
                                className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-emerald-300"
                              >
                                <ShieldCheck className="h-2.5 w-2.5" />
                                SHA1
                              </span>
                            )}
                            <span className="font-mono text-[10px] text-zinc-500">
                              {archive.entries.length}
                            </span>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleCloseRootMix(mixId);
                              }}
                              title="Fechar .mix"
                              aria-label={`Fechar ${archive.name}`}
                              className="rounded p-0.5 text-zinc-400 opacity-60 transition-opacity hover:bg-zinc-700/70 hover:text-red-300 group-hover:opacity-100"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {/* active nested depth indicator - component */}
                        {!isDualExplorerActive && isRootActive && nestedPathLabel && (
                          <div
                            title={`Sub-MIX atual: ${nestedPathLabel}`}
                            className="mt-0.5 flex items-center gap-1 pl-5 text-[10px] font-medium text-amber-300/90"
                          >
                            <span className="shrink-0 text-zinc-500">↳</span>
                            <span className="truncate">{nestedPathLabel}</span>
                          </div>
                        )}
                      </div>
                    </ContextMenuTrigger>

                    <ContextMenuContent>
                      <ContextMenuItem onClick={() => handleExtractAll(mixId, archive.name)}>
                        <FolderDown className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Extrair tudo</span>
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        variant="destructive"
                        onClick={() => void handleCloseRootMix(mixId)}
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Fechar .mix</span>
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* dual explorer target footer - section */}
      {isDualExplorerActive ? (
        <div className="mt-auto border-t border-zinc-800 bg-zinc-900/60 px-2.5 py-2 text-[11px] text-zinc-400">
          <div className="flex items-center gap-1.5 font-medium text-zinc-200">
            <Columns2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Destino ativo:{" "}
              <span
                className={
                  focusedDualPane === "left" ? "text-sky-300" : "text-amber-300"
                }
              >
                {focusedDualPane === "left" ? "Painel Esquerdo" : "Painel Direito"}
              </span>
            </span>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
            Clique em um painel no Dual Explorer para alternar o foco.
          </p>
        </div>
      ) : !activeArchive ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="rounded-full border border-zinc-800 bg-zinc-900 p-3">
            <Archive className="h-6 w-6 text-zinc-500" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-zinc-300">Nenhum arquivo .mix aberto</p>
            <p className="text-[11px] text-zinc-500">
              Abra um arquivo .mix de Tiberian Sun ou empacote uma pasta local.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleOpenMixDialog}
              className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Abrir .mix</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPackModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            >
              <PackagePlus className="h-3.5 w-3.5" />
              <span>Empacotar Pasta</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          onDragOver={handleArchiveDragOver}
          onDragLeave={handleArchiveDragLeave}
          onDrop={handleArchiveDrop}
          className={`flex min-h-0 flex-1 flex-col transition-colors ${
            isDragOverArchive ? "ring-2 ring-inset ring-amber-500/80" : ""
          }`}
        >
          {/* search & filters - section */}
          <div className="space-y-2 border-b border-zinc-800 px-2.5 py-2">
            {/* search input - field */}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Filtrar por nome ou ID hex..."
                className="w-full rounded border border-zinc-800 bg-zinc-900 py-1 pr-7 pl-7 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Limpar busca"
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* filter chips - section */}
            <div className="flex flex-wrap gap-1">
              {MIX_FILTER_CHIPS.map((chip) => {
                const isActive = isFilterChipActive(sidebarFilters, chip.id);
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => toggleSidebarFilter(chip.id)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                      isActive
                        ? "bg-amber-500 text-zinc-950"
                        : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {/* view mode toggle & count - section */}
            <div className="flex items-center justify-between pt-0.5">
              <span className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                {(isLoadingMix || isBusyAction) && (
                  <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
                )}
                <span>
                  {filteredEntries.length} de {activeArchive.entries.length} entrada(s)
                </span>
              </span>

              <div
                className="inline-flex rounded border border-zinc-800 bg-zinc-900 p-0.5"
                role="group"
                aria-label="Modo de visualização"
              >
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  title="Modo Lista"
                  aria-pressed={viewMode === "list"}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                    viewMode === "list"
                      ? "bg-zinc-700 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <List className="h-3 w-3" />
                  <span>Lista</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  title="Modo Grid de Thumbnails"
                  aria-pressed={viewMode === "grid"}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                    viewMode === "grid"
                      ? "bg-zinc-700 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <LayoutGrid className="h-3 w-3" />
                  <span>Grid</span>
                </button>
              </div>
            </div>
          </div>

          {/* entries viewport - section */}
          {viewMode === "list" ? (
            <MixEntryList
              mixId={activeArchive.mixId}
              entries={filteredEntries}
              selectedEntryIds={selectedEntryIdSet}
              parentArchiveName={parentArchiveName}
              canDeleteEntries={activeArchive.path !== null}
              onNavigateUp={handleNavigateUp}
              onRowClick={handleRowClick}
              onContextMenuEntry={handleContextMenuEntry}
              onSelectAll={handleSelectAll}
              onActivateEntry={handleActivateEntry}
              onExtractEntry={handleExtractEntry}
              onExtractEntries={(batch) => void handleExtractEntries(batch)}
              onDeleteEntries={handleRequestDeleteEntries}
            />
          ) : (
            <MixThumbnailGrid
              mixId={activeArchive.mixId}
              entries={filteredEntries}
              activePaletteId={activePaletteId}
              selectedEntryId={activeSelectedEntry?.id ?? null}
              onSelectEntry={(entry) => {
                setSelectedEntryIds([entry.id]);
                setAnchorEntryId(entry.id);
                selectEntry(activeArchive.mixId, entry.id);
              }}
              onActivateEntry={handleActivateEntry}
              onExtractEntry={handleExtractEntry}
            />
          )}

          {/* selection footer - section */}
          {selectedEntries.length > 1 ? (
            <div className="flex items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-medium text-amber-200">
                  {selectedEntries.length} selecionado(s)
                </p>
                <p className="font-mono text-[10px] text-zinc-500">
                  {formatByteSize(
                    selectedEntries.reduce((total, entry) => total + entry.size, 0),
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleExtractEntries(selectedEntries)}
                  disabled={isBusyAction}
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
                >
                  <FolderDown className="h-3 w-3" />
                  <span>Extrair</span>
                </button>
                {activeArchive.path !== null && (
                  <button
                    type="button"
                    onClick={() => handleRequestDeleteEntries(selectedEntries)}
                    disabled={isBusyAction}
                    className="inline-flex items-center gap-1 rounded border border-red-900/80 bg-red-950/60 px-2 py-1 text-[10px] font-medium text-red-300 hover:bg-red-900/60 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Excluir</span>
                  </button>
                )}
              </div>
            </div>
          ) : activeSelectedEntry ? (
            <div className="flex items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-medium text-zinc-200">
                  {getEntryDisplayName(activeSelectedEntry)}
                </p>
                <p className="font-mono text-[10px] text-zinc-500">
                  {formatEntryHexId(activeSelectedEntry.idHex)} ·{" "}
                  {formatByteSize(activeSelectedEntry.size)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {canOpenSelectedEntry && (
                  <button
                    type="button"
                    onClick={() => handleActivateEntry(activeSelectedEntry)}
                    disabled={isBusyAction}
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-2 py-1 text-[10px] font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>
                      {activeSelectedEntry.kind === "pal"
                        ? "Ativar"
                        : activeSelectedEntry.kind === "mix"
                          ? "Entrar"
                          : "Abrir"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExtractEntry(activeSelectedEntry)}
                  disabled={isBusyAction}
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
                >
                  <Download className="h-3 w-3" />
                  <span>Extrair</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
      </>
      )}

      {/* overwrite confirmation modal - component */}
      {pendingOverwrite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mix-explorer-overwrite-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <h2
                id="mix-explorer-overwrite-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Substituir arquivos em {pendingOverwrite.targetArchive.name}?
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>
                Os seguintes arquivos já existem no .mix destino e serão sobrescritos:
              </p>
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
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingOverwrite;
                  setPendingOverwrite(null);
                  void commitInsertFiles(pending.targetArchive, pending.files);
                }}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Substituir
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
          aria-labelledby="mix-explorer-delete-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
              <h2
                id="mix-explorer-delete-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Excluir {pendingDelete.entries.length} entrada(s) de{" "}
                {pendingDelete.targetArchive.name}?
              </h2>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p>
                As seguintes entradas serão removidas permanentemente do arquivo .mix:
              </p>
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
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingDelete;
                  setPendingDelete(null);
                  void commitDeleteEntries(pending.targetArchive, pending.entries);
                }}
                className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* pack modal - component */}
      <MixPackModal isOpen={isPackModalOpen} onClose={() => setIsPackModalOpen(false)} />
    </div>
  );
}
