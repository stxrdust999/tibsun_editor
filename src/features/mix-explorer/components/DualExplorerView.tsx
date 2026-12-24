import {
  AlertTriangle,
  Archive,
  CornerDownLeft,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  iniOpenFromMix,
  mixExtractEntry,
  mixInsertFiles,
  mixOpenNested,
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
  type MixBreadcrumbItem,
  useMixStore,
} from "../../../stores/useMixStore";
import { usePaletteStore } from "../../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../../stores/useWorkbenchStore";
import type { MixEntryDto, MixInfoDto } from "../../../types/ipc";
import {
  getEntryDisplayName,
  getSuggestedExtractFilename,
  matchesEntryFilter,
  MIX_FILTER_CHIPS,
  type MixFilterKind,
} from "../utils/mixHelpers";
import { evictMixThumbnails } from "../utils/thumbnailCache";
import { MixEntryList } from "./MixEntryList";
import {
  EXPLORER_DND_MIME,
  ExplorerSortControl,
  type ExplorerSortDirection,
  type ExplorerSortField,
  getParentDirectoryPath,
  parseExplorerDragPayload,
  type WindowsDraggedFile,
  WindowsFolderPane,
} from "./WindowsFolderPane";

type DualPaneMode = "windows" | "mix";

interface PendingMixOverwrite {
  targetArchive: MixInfoDto;
  files: WindowsDraggedFile[];
  conflictingNames: string[];
}

interface DualMixPaneProps {
  localStack: MixBreadcrumbItem[];
  originFolderPath: string | null;
  onChangeStack: React.Dispatch<React.SetStateAction<MixBreadcrumbItem[]>>;
  onSelectRootMix: (mixId: number) => void;
  onOpenMixPath: (mixPath: string) => Promise<void>;
  onNavigateToWindowsFolder: (folderPath: string) => void;
  onRequestOverwrite: (pending: PendingMixOverwrite) => void;
  onCommitInsert: (targetArchive: MixInfoDto, files: WindowsDraggedFile[]) => Promise<void>;
  isInserting: boolean;
}

/**
 * Independent MIX browser pane inside the Dual Explorer tab.
 * - Shares toolbar parity with `WindowsFolderPane` (folder picker, TS game dir, MIX picker, inline path bar).
 * - Maintains its own nested MIX navigation stack separate from the sidebar and supports `..` back to host folders.
 * - Supports opening assets in studios, extracting entries, dragging to Windows panes,
 *   and receiving dropped Windows files via `mix_insert_files`.
 */
function DualMixPane({
  localStack,
  originFolderPath,
  onChangeStack,
  onSelectRootMix,
  onOpenMixPath,
  onNavigateToWindowsFolder,
  onRequestOverwrite,
  onCommitInsert,
  isInserting,
}: DualMixPaneProps) {
  const gameDir = useGameStore((state) => state.gameDir);
  const archives = useMixStore((state) => state.archives);
  const rootMixIds = useMixStore((state) => state.rootMixIds);
  const refreshMixFromDto = useMixStore((state) => state.refreshMixFromDto);
  const closeMix = useMixStore((state) => state.closeMix);

  const loadPaletteFromMix = usePaletteStore((state) => state.loadPaletteFromMix);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const [selectedEntryId, setSelectedEntryId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<MixFilterKind>("all");
  const [sortField, setSortField] = useState<ExplorerSortField>("name");
  const [sortDirection, setSortDirection] = useState<ExplorerSortDirection>("asc");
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

  /** Resets search and filter chips when switching the active archive in this pane. */
  useEffect(() => {
    setSearchQuery("");
    setActiveFilter("all");
    setSelectedEntryId(null);
  }, [activeArchive?.mixId]);

  /** Switches the sort field or inverts direction when clicking the active sort criterion. */
  function handleToggleSort(field: ExplorerSortField) {
    if (sortField === field) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortField(field);
    setSortDirection("asc");
  }

  const filteredEntries = useMemo(() => {
    if (!activeArchive) return [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const directionFactor = sortDirection === "asc" ? 1 : -1;

    return activeArchive.entries
      .filter((entry) => matchesEntryFilter(entry, activeFilter, normalizedQuery))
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
  }, [activeArchive, activeFilter, searchQuery, sortDirection, sortField]);

  const parentNavigationLabel =
    localStack.length > 1 ? localStack[localStack.length - 2].name : originFolderPath;
  const hasPendingPathEdit = pathInput.trim() !== displayPath.trim();

  /** Prompts for a host Windows folder and switches this pane to folder browsing mode. */
  async function handleChooseFolder() {
    const chosenDir = await openDirectoryDialog({
      title: "Abrir pasta do Windows",
      defaultPath: originFolderPath ?? gameDir ?? undefined,
    });
    if (!chosenDir) return;
    onNavigateToWindowsFolder(chosenDir);
  }

  /** Opens a `.mix` archive via file dialog and focuses it in this pane. */
  async function handleOpenMixDialog() {
    const selectedPaths = await openFileDialog({
      title: "Abrir arquivo .mix",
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
          `MIX aninhado "${nestedArchive.name}" aberto (${nestedArchive.entries.length} entradas).`,
        );
      } catch (error) {
        addLog("error", "MIX", `Falha ao abrir MIX aninhado: ${String(error)}`);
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

  /** Highlights the MIX pane when internal Windows files are dragged over it. */
  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!activeArchive) return;
    if (!event.dataTransfer.types.includes(EXPLORER_DND_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!isDragOver) setIsDragOver(true);
  }

  /** Clears the drop highlight when leaving the MIX pane bounds. */
  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  }

  /** Handles Windows files dropped onto this MIX pane, checking for overwrite conflicts first. */
  async function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragOver(false);
    if (!activeArchive) return;

    const payload = parseExplorerDragPayload(event.dataTransfer);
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
      onRequestOverwrite({
        targetArchive: activeArchive,
        files: payload.files,
        conflictingNames,
      });
      return;
    }

    await onCommitInsert(activeArchive, payload.files);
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
            disabled={isBusyAction || isInserting}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>Abrir pasta...</span>
          </button>

          {gameDir && (
            <button
              type="button"
              onClick={() => onNavigateToWindowsFolder(gameDir)}
              disabled={isBusyAction || isInserting}
              title={`Ir para Pasta do TS (${gameDir})`}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-amber-300 disabled:opacity-50"
            >
              <Gamepad2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>Pasta do TS</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenMixDialog}
            disabled={isBusyAction || isInserting}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-amber-300 disabled:opacity-50"
          >
            <Archive className="h-3.5 w-3.5 text-sky-400" />
            <span>Abrir .mix</span>
          </button>

          {activeArchive && (
            <button
              type="button"
              onClick={handleRefreshArchive}
              disabled={isBusyAction || isInserting}
              title="Atualizar arquivo .mix"
              aria-label="Atualizar arquivo .mix"
              className="ml-auto rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isBusyAction ? "animate-spin" : ""}`} />
            </button>
          )}
        </div>

        {/* editable path bar - field */}
        <div className="relative flex items-center">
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
            placeholder="Digite ou cole o caminho de uma pasta ou .mix..."
            title={displayPath || "Caminho do arquivo .mix ou pasta"}
            aria-label="Caminho do arquivo .mix ou pasta"
            className="w-full rounded border border-zinc-800/80 bg-zinc-900/60 py-1 pr-7 pl-2 font-mono text-[10px] text-zinc-300 placeholder-zinc-600 focus:border-amber-500 focus:bg-zinc-900 focus:text-zinc-100 focus:outline-none"
          />
          {hasPendingPathEdit && (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void handleCommitPathInput()}
              title="Navegar para este caminho (Enter)"
              aria-label="Confirmar caminho"
              className="absolute top-1/2 right-1 -translate-y-1/2 rounded bg-amber-500/20 p-0.5 text-amber-300 hover:bg-amber-500 hover:text-zinc-950"
            >
              <CornerDownLeft className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* quick open mix switcher - field */}
        {rootMixIds.length > 0 && (
          <select
            value={activeRootMixId ?? ""}
            onChange={(event) => {
              const parsedId = Number(event.target.value);
              if (!Number.isNaN(parsedId)) onSelectRootMix(parsedId);
            }}
            aria-label="Selecionar arquivo MIX aberto"
            className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
          >
            {activeRootMixId === null && <option value="">Selecionar .mix já aberto...</option>}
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

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              {/* type filter chips - section */}
              <div className="flex flex-wrap items-center gap-1">
                {MIX_FILTER_CHIPS.map((chip) => {
                  const isActive = activeFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setActiveFilter(chip.id)}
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

      {/* entries viewport - section */}
      {!activeArchive ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="rounded-full border border-zinc-800 bg-zinc-900 p-3">
            <Archive className="h-6 w-6 text-zinc-500" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-zinc-300">Nenhum arquivo .mix selecionado</p>
            <p className="max-w-xs text-[11px] text-zinc-500">
              Clique em um .mix na barra lateral enquanto este painel estiver focado, ou use os
              botões acima para abrir um .mix ou pasta.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenMixDialog}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            <Archive className="h-3.5 w-3.5" />
            <span>Abrir .mix</span>
          </button>
        </div>
      ) : (
        <MixEntryList
          mixId={activeArchive.mixId}
          entries={filteredEntries}
          selectedEntryId={selectedEntryId}
          parentArchiveName={parentNavigationLabel}
          onNavigateUp={handleNavigateUp}
          onSelectEntry={(entry) => setSelectedEntryId(entry.id)}
          onActivateEntry={handleActivateEntry}
          onExtractEntry={handleExtractEntry}
        />
      )}

      {/* footer status - section */}
      {activeArchive && (
        <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-[10px] text-zinc-500">
          <span className="flex items-center gap-1.5">
            {(isBusyAction || isInserting) && (
              <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
            )}
            <span>
              {filteredEntries.length} de {activeArchive.entries.length} entrada(s)
            </span>
          </span>
          {isDragOver && (
            <span className="font-semibold text-amber-400">
              {activeArchive.path === null
                ? "MIX aninhado somente leitura"
                : `Solte para inserir em ${activeArchive.name}`}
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
  onCommitInsert: (targetArchive: MixInfoDto, files: WindowsDraggedFile[]) => Promise<void>;
  isInserting: boolean;
}

/**
 * Single side of the Dual Explorer with focus tracking, sidebar MIX assignment sync,
 * and seamless switching between Windows Folder and MIX Archive modes.
 */
function ExplorerPaneContainer({
  paneId,
  title,
  initialMode,
  initialWindowsPath,
  onRequestOverwrite,
  onCommitInsert,
  isInserting,
}: ExplorerPaneContainerProps) {
  const archives = useMixStore((state) => state.archives);
  const openMixFile = useMixStore((state) => state.openMixFile);
  const focusedDualPane = useMixStore((state) => state.focusedDualPane);
  const setFocusedDualPane = useMixStore((state) => state.setFocusedDualPane);
  const assignMixToPane = useMixStore((state) => state.assignMixToPane);
  const paneAssignment = useMixStore((state) => state.dualPaneAssignments[paneId]);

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

  const lastProcessedSeqRef = useRef<number>(0);
  const isFocused = focusedDualPane === paneId;

  /** Applies sidebar MIX selections exclusively to this pane when its assignment sequence advances. */
  useEffect(() => {
    if (!paneAssignment || paneAssignment.seq === lastProcessedSeqRef.current) return;
    const assignedArchive = archives[paneAssignment.mixId];
    if (!assignedArchive) return;

    lastProcessedSeqRef.current = paneAssignment.seq;
    setMode("mix");
    setLocalStack([{ mixId: assignedArchive.mixId, name: assignedArchive.name }]);
    setOriginFolderPath(getParentDirectoryPath(assignedArchive.path));
  }, [archives, paneAssignment]);

  /** Clears the local MIX stack when its root archive has been closed elsewhere. */
  useEffect(() => {
    const currentRootId = localStack[0]?.mixId;
    if (currentRootId !== undefined && !archives[currentRootId]) {
      setLocalStack([]);
      setOriginFolderPath(null);
    }
  }, [archives, localStack]);

  /** Opens a `.mix` archive from disk directly inside this pane and records its host folder. */
  const handleOpenMixInPane = useCallback(
    async (mixPath: string) => {
      const opened = await openMixFile(mixPath);
      if (!opened) return;
      setLocalStack([{ mixId: opened.mixId, name: opened.name }]);
      setOriginFolderPath(getParentDirectoryPath(opened.path ?? mixPath) ?? windowsPath);
      setMode("mix");
      assignMixToPane(paneId, opened.mixId);
    },
    [assignMixToPane, openMixFile, paneId, windowsPath],
  );

  /** Switches this pane to an already-open root MIX archive from the dropdown selector. */
  const handleSelectRootMix = useCallback(
    (mixId: number) => {
      const archive = archives[mixId];
      if (!archive) return;
      setLocalStack([{ mixId: archive.mixId, name: archive.name }]);
      setOriginFolderPath(getParentDirectoryPath(archive.path));
      assignMixToPane(paneId, archive.mixId);
    },
    [archives, assignMixToPane, paneId],
  );

  /** Switches this pane to Windows folder mode at the target host directory. */
  const handleNavigateToWindowsFolder = useCallback((folderPath: string) => {
    setWindowsPath(folderPath);
    setMode("windows");
  }, []);

  /** Marks this pane as the focused Dual Explorer target for sidebar MIX selections. */
  function handleFocusPane() {
    if (!isFocused) setFocusedDualPane(paneId);
  }

  return (
    <div
      onMouseDownCapture={handleFocusPane}
      onFocusCapture={handleFocusPane}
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
              Focado
            </span>
          )}
        </div>
        <div
          className="inline-flex rounded border border-zinc-800 bg-zinc-950 p-0.5"
          role="group"
          aria-label={`Modo do ${title}`}
        >
          <button
            type="button"
            onClick={() => setMode("windows")}
            aria-pressed={mode === "windows"}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
              mode === "windows"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <HardDrive className="h-3 w-3" />
            <span>Pasta do Windows</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("mix")}
            aria-pressed={mode === "mix"}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
              mode === "mix"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Archive className="h-3 w-3" />
            <span>Arquivo .mix</span>
          </button>
        </div>
      </div>

      {/* active pane body - section */}
      <div className="min-h-0 flex-1">
        {mode === "windows" ? (
          <WindowsFolderPane
            initialPath={windowsPath}
            onPathChange={setWindowsPath}
            onOpenMixInPane={handleOpenMixInPane}
            onSwitchToMixMode={() => setMode("mix")}
          />
        ) : (
          <DualMixPane
            localStack={localStack}
            originFolderPath={originFolderPath}
            onChangeStack={setLocalStack}
            onSelectRootMix={handleSelectRootMix}
            onOpenMixPath={handleOpenMixInPane}
            onNavigateToWindowsFolder={handleNavigateToWindowsFolder}
            onRequestOverwrite={onRequestOverwrite}
            onCommitInsert={onCommitInsert}
            isInserting={isInserting}
          />
        )}
      </div>
    </div>
  );
}

/**
 * XCC Mixer-style dual-pane explorer tab rendered in the central workbench area.
 * - Splits into two resizable panes (`50%` / `50%`), each independently switching between
 *   a host Windows folder and an open `.mix` archive.
 * - Supports bidirectional Drag & Drop: Windows → MIX inserts atomically with overwrite confirmation,
 *   and MIX → Windows extracts directly to the browsed folder.
 */
export function DualExplorerView() {
  const gameDir = useGameStore((state) => state.gameDir);
  const refreshMixFromDto = useMixStore((state) => state.refreshMixFromDto);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const [pendingOverwrite, setPendingOverwrite] = useState<PendingMixOverwrite | null>(null);
  const [isInserting, setIsInserting] = useState(false);

  /** Executes atomic `mix_insert_files` and refreshes the shared MIX store state. */
  async function handleCommitInsert(targetArchive: MixInfoDto, files: WindowsDraggedFile[]) {
    setIsInserting(true);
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
      addLog(
        "error",
        "MIX",
        `Falha ao inserir arquivos em "${targetArchive.name}": ${String(error)}`,
      );
    } finally {
      setIsInserting(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950">
      <ResizablePanelGroup orientation="horizontal">
        {/* left pane - section */}
        <ResizablePanel defaultSize="50%" minSize="25%">
          <ExplorerPaneContainer
            paneId="left"
            title="Painel Esquerdo"
            initialMode="windows"
            initialWindowsPath={gameDir}
            onRequestOverwrite={setPendingOverwrite}
            onCommitInsert={handleCommitInsert}
            isInserting={isInserting}
          />
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* right pane - section */}
        <ResizablePanel defaultSize="50%" minSize="25%">
          <ExplorerPaneContainer
            paneId="right"
            title="Painel Direito"
            initialMode="mix"
            initialWindowsPath={gameDir}
            onRequestOverwrite={setPendingOverwrite}
            onCommitInsert={handleCommitInsert}
            isInserting={isInserting}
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
                  void handleCommitInsert(pending.targetArchive, pending.files);
                }}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Substituir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
