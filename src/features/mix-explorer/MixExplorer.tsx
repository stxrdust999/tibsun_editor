import {
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderDown,
  FolderOpen,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  PackagePlus,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  iniOpenFromMix,
  mixExtractAll,
  mixExtractEntry,
  openDirectoryDialog,
  openFileDialog,
  saveFileDialog,
  shpOpenFromMix,
  tmpOpenFromMix,
  vxlOpenFromMix,
} from "../../services/tauri/commands";
import { useMixStore } from "../../stores/useMixStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { MixEntryDto } from "../../types/ipc";
import { MixBreadcrumbBar } from "./components/MixBreadcrumbBar";
import { MixEntryList } from "./components/MixEntryList";
import { MixPackModal } from "./components/MixPackModal";
import { MixThumbnailGrid } from "./components/MixThumbnailGrid";
import {
  formatByteSize,
  formatEntryHexId,
  getEntryDisplayName,
  getSuggestedExtractFilename,
  matchesEntryFilter,
  MIX_FILTER_CHIPS,
  type MixFilterKind,
} from "./utils/mixHelpers";
import { evictMixThumbnails } from "./utils/thumbnailCache";

type ExplorerViewMode = "list" | "grid";

/**
 * Unified MIX Explorer panel replacing XCC Mixer and XCC MIX Editor.
 * - Opens multiple root `.mix` archives, navigates nested `.mix` files with a dedicated breadcrumb bar,
 *   and packs directories into new `.mix` archives with LMD and SHA-1 options.
 * - Filters entries by name/hex ID and asset kind, toggling between dense list and SHP thumbnail grid.
 * - Opens `.shp` directly in ShpStudio, loads `.pal` into the active palette store, and extracts entries.
 */
export function MixExplorer() {
  const archives = useMixStore((state) => state.archives);
  const rootMixIds = useMixStore((state) => state.rootMixIds);
  const navigationStack = useMixStore((state) => state.navigationStack);
  const selectedEntry = useMixStore((state) => state.selectedEntry);
  const isLoadingMix = useMixStore((state) => state.isLoading);
  const openMixFile = useMixStore((state) => state.openMixFile);
  const openNestedMix = useMixStore((state) => state.openNestedMix);
  const navigateToStackIndex = useMixStore((state) => state.navigateToStackIndex);
  const focusRootMix = useMixStore((state) => state.focusRootMix);
  const selectEntry = useMixStore((state) => state.selectEntry);
  const closeMix = useMixStore((state) => state.closeMix);

  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const loadPaletteFromMix = usePaletteStore((state) => state.loadPaletteFromMix);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<MixFilterKind>("all");
  const [viewMode, setViewMode] = useState<ExplorerViewMode>("list");
  const [isPackModalOpen, setIsPackModalOpen] = useState(false);
  const [isRootsExpanded, setIsRootsExpanded] = useState(true);
  const [isBusyAction, setIsBusyAction] = useState(false);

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

  /** Resets search text and type filter whenever the user navigates to a different MIX archive. */
  useEffect(() => {
    setSearchQuery("");
    setActiveFilter("all");
  }, [activeArchive?.mixId]);

  const nestedMixCount = useMemo(() => {
    if (!activeArchive) return 0;
    return activeArchive.entries.filter((entry) => entry.kind === "mix").length;
  }, [activeArchive]);

  /** Filters active archive entries and pins nested `.mix` containers at the top like folders. */
  const filteredEntries = useMemo(() => {
    if (!activeArchive) return [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return activeArchive.entries
      .filter((entry) => matchesEntryFilter(entry, activeFilter, normalizedQuery))
      .sort((first, second) => {
        const firstRank = first.kind === "mix" ? 0 : 1;
        const secondRank = second.kind === "mix" ? 0 : 1;
        return firstRank - secondRank;
      });
  }, [activeArchive, activeFilter, searchQuery]);

  const activeSelectedEntry = useMemo(() => {
    if (!activeArchive || !selectedEntry) return null;
    if (selectedEntry.mixId !== activeArchive.mixId) return null;
    return activeArchive.entries.find((entry) => entry.id === selectedEntry.entryId) ?? null;
  }, [activeArchive, selectedEntry]);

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
      await openMixFile(filePath);
    }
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

  /** Opens SHP/INI entries in their studios, activates PAL entries, or enters nested MIX archives. */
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
            onClick={handleOpenMixDialog}
            disabled={isLoadingMix || isBusyAction}
            title="Abrir arquivo .mix"
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>Abrir .mix</span>
          </button>
          <button
            type="button"
            onClick={() => setIsPackModalOpen(true)}
            disabled={isBusyAction}
            title="Empacotar pasta em um novo arquivo .mix"
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            <PackagePlus className="h-3.5 w-3.5 text-sky-400" />
            <span>Empacotar</span>
          </button>
        </div>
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
            <div className="max-h-36 overflow-y-auto pb-1">
              {rootMixIds.map((mixId) => {
                const archive = archives[mixId];
                if (!archive) return null;
                const isRootActive = activeRootMixId === mixId;

                return (
                  <div
                    key={mixId}
                    onClick={() => focusRootMix(mixId)}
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
                      </div>

                      {/* root actions - section */}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleExtractAll(mixId, archive.name);
                        }}
                        title="Extrair tudo"
                        aria-label={`Extrair tudo de ${archive.name}`}
                        className="rounded p-0.5 text-zinc-500 opacity-0 hover:bg-zinc-700 hover:text-zinc-100 group-hover:opacity-100"
                      >
                        <FolderDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleCloseRootMix(mixId);
                        }}
                        title="Fechar .mix"
                        aria-label={`Fechar ${archive.name}`}
                        className="rounded p-0.5 text-zinc-500 opacity-0 hover:bg-zinc-700 hover:text-red-300 group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>

                    {/* active nested depth indicator - component */}
                    {isRootActive && nestedPathLabel && (
                      <div
                        title={`Sub-MIX atual: ${nestedPathLabel}`}
                        className="mt-0.5 flex items-center gap-1 pl-5 text-[10px] font-medium text-amber-300/90"
                      >
                        <span className="shrink-0 text-zinc-500">↳</span>
                        <span className="truncate">{nestedPathLabel}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* empty state - component */}
      {!activeArchive ? (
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
        <>
          {/* nested breadcrumb & active archive bar - component */}
          <MixBreadcrumbBar
            navigationStack={navigationStack}
            isEncrypted={activeArchive.isEncrypted}
            hasChecksum={activeArchive.hasChecksum}
            nestedMixCount={nestedMixCount}
            isBusy={isBusyAction || isLoadingMix}
            onNavigateToIndex={navigateToStackIndex}
            onExtractAll={() => handleExtractAll(activeArchive.mixId, activeArchive.name)}
          />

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
              entries={filteredEntries}
              selectedEntryId={activeSelectedEntry?.id ?? null}
              parentArchiveName={parentArchiveName}
              onNavigateUp={handleNavigateUp}
              onSelectEntry={(entry) => selectEntry(activeArchive.mixId, entry.id)}
              onActivateEntry={handleActivateEntry}
              onExtractEntry={handleExtractEntry}
            />
          ) : (
            <MixThumbnailGrid
              mixId={activeArchive.mixId}
              entries={filteredEntries}
              activePaletteId={activePaletteId}
              selectedEntryId={activeSelectedEntry?.id ?? null}
              onSelectEntry={(entry) => selectEntry(activeArchive.mixId, entry.id)}
              onActivateEntry={handleActivateEntry}
              onExtractEntry={handleExtractEntry}
            />
          )}

          {/* selection footer - section */}
          {activeSelectedEntry && (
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
          )}
        </>
      )}

      {/* pack modal - component */}
      <MixPackModal isOpen={isPackModalOpen} onClose={() => setIsPackModalOpen(false)} />
    </div>
  );
}
