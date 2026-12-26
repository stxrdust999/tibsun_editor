import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Eye,
  FolderArchive,
  FolderCog,
  FolderOpen,
  FolderSync,
  Globe,
  Loader2,
  Lock,
  Package,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  clearWebFallbackShp,
  isWebFallbackActive,
  openDirectoryDialog,
  openFileDialog,
  palExportAll,
} from "../../services/tauri/commands";
import { useDiagnosticsStore } from "../../stores/useDiagnosticsStore";
import { useGameStore } from "../../stores/useGameStore";
import { useMixStore } from "../../stores/useMixStore";
import { useModProjectStore } from "../../stores/useModProjectStore";
import { REMAP_PRESETS, usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { RgbTuple } from "../../types/ipc";

/** Compares two optional RGB tuples for equality to highlight the active remap preset. */
function isSameRgb(first: RgbTuple | null, second: RgbTuple | null): boolean {
  if (first === null || second === null) return first === second;
  return first[0] === second[0] && first[1] === second[1] && first[2] === second[2];
}

/** Shortens long filesystem paths for compact display in the Status Bar. */
function formatCompactGamePath(path: string): string {
  if (path.length <= 28) return path;
  const normalized = path.replace(/\//g, "\\");
  const segments = normalized.split("\\").filter((segment) => segment.length > 0);
  if (segments.length <= 2) return normalized;
  return `${segments[0]}\\…\\${segments[segments.length - 1]}`;
}

/**
 * Compact IDE status bar pinned to the bottom of the workbench.
 * Exposes diagnostics counters, Tiberian Sun game directory configuration popover,
 * active MIX security flags (`ENC`/`SHA1`), Auto-Palette toggle, active palette switching,
 * and faction remap selection.
 */
export function StatusBar() {
  const toggleBottomPanel = useWorkbenchStore((state) => state.toggleBottomPanel);
  const openModProjectTab = useWorkbenchStore((state) => state.openModProjectTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const diagnostics = useDiagnosticsStore((state) => state.diagnostics);
  const modProject = useModProjectStore((state) => state.project);

  const gameDir = useGameStore((state) => state.gameDir);
  const detectedInstalls = useGameStore((state) => state.detectedInstalls);
  const indexedFilesCount = useGameStore((state) => state.indexedFilesCount);
  const mixFiles = useGameStore((state) => state.mixFiles);
  const isIndexing = useGameStore((state) => state.isIndexing);
  const detectInstalls = useGameStore((state) => state.detectInstalls);
  const setGameDirectory = useGameStore((state) => state.setGameDirectory);

  const rootMixCount = useMixStore((state) => state.rootMixIds.length);
  const navigationStack = useMixStore((state) => state.navigationStack);
  const archives = useMixStore((state) => state.archives);

  const activeMixId =
    navigationStack.length > 0 ? navigationStack[navigationStack.length - 1].mixId : null;
  const activeArchive = activeMixId !== null ? archives[activeMixId] : null;

  const palettes = usePaletteStore((state) => state.palettes);
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const activePalette = usePaletteStore((state) => state.activePalette);
  const remapColor = usePaletteStore((state) => state.remapColor);
  const autoPaletteEnabled = usePaletteStore((state) => state.autoPaletteEnabled);
  const selectPalette = usePaletteStore((state) => state.selectPalette);
  const loadPaletteFile = usePaletteStore((state) => state.loadPaletteFile);
  const setRemapColor = usePaletteStore((state) => state.setRemapColor);
  const setAutoPaletteEnabled = usePaletteStore((state) => state.setAutoPaletteEnabled);

  const [gamePopoverOpen, setGamePopoverOpen] = useState(false);
  const popoverContainerRef = useRef<HTMLDivElement | null>(null);

  const errorCount = diagnostics.filter((entry) => entry.severity === "error").length;
  const warningCount = diagnostics.filter((entry) => entry.severity === "warning").length;

  const activePreset =
    REMAP_PRESETS.find((preset) => isSameRgb(preset.rgb, remapColor)) ?? REMAP_PRESETS[0];
  const webFallbackActive = isWebFallbackActive();

  /** Closes the game directory popover when clicking outside of it. */
  useEffect(() => {
    if (!gamePopoverOpen) return;

    const handleOutsideMouseDown = (event: MouseEvent) => {
      if (
        popoverContainerRef.current &&
        !popoverContainerRef.current.contains(event.target as Node)
      ) {
        setGamePopoverOpen(false);
      }
    };

    window.addEventListener("mousedown", handleOutsideMouseDown);
    return () => window.removeEventListener("mousedown", handleOutsideMouseDown);
  }, [gamePopoverOpen]);

  const handleChooseGameFolder = async () => {
    try {
      const selectedDir = await openDirectoryDialog({
        title: "Selecionar pasta do Tiberian Sun / Firestorm",
        defaultPath: gameDir ?? undefined,
      });
      if (!selectedDir) return;
      await setGameDirectory(selectedDir);
      setGamePopoverOpen(false);
    } catch (error) {
      addLog("error", "Jogo", `Erro ao escolher pasta do jogo: ${String(error)}`);
    }
  };

  const handleSelectDetectedInstall = async (installPath: string) => {
    await setGameDirectory(installPath);
    setGamePopoverOpen(false);
  };

  const handlePaletteSelectChange = async (value: string) => {
    if (value === "__load__") {
      try {
        const selected = await openFileDialog({
          title: "Carregar paleta (.pal)",
          filters: [{ name: "Paletas Westwood / JASC", extensions: ["pal"] }],
        });
        if (typeof selected === "string") await loadPaletteFile(selected);
      } catch (error) {
        addLog("error", "Paleta", `Erro ao selecionar paleta: ${String(error)}`);
      }
      return;
    }

    if (value === "__export_all__") {
      try {
        const selectedDir = await openDirectoryDialog({
          title: "Selecionar pasta para exportar paletas (.pal)",
        });
        if (!selectedDir) return;
        const result = await palExportAll(selectedDir);
        const foldersSuffix =
          result.foldersCreated.length > 0
            ? ` (subpastas: ${result.foldersCreated.join(", ")})`
            : "";
        addLog(
          "success",
          "Paleta",
          `${result.exportedCount} paleta${result.exportedCount === 1 ? "" : "s"} exportada${result.exportedCount === 1 ? "" : "s"} para ${result.destDir}${foldersSuffix}.`,
        );
      } catch (error) {
        addLog("error", "Paleta", `Erro ao exportar paletas: ${String(error)}`);
      }
      return;
    }

    const parsedId = Number(value);
    if (!Number.isNaN(parsedId)) await selectPalette(parsedId);
  };

  const handleRemapChange = (presetId: string) => {
    const matchedPreset = REMAP_PRESETS.find((preset) => preset.id === presetId);
    if (matchedPreset) setRemapColor(matchedPreset.rgb);
  };

  /** Clears the in-browser SHP draft persisted by the dev web fallback. */
  const handleClearWebDraft = async () => {
    await clearWebFallbackShp();
    addLog("info", "Web Dev", "Rascunho SHP em localStorage limpo.");
  };

  return (
    <footer className="relative flex h-6 shrink-0 items-center justify-between border-t border-zinc-800/90 bg-zinc-950 px-2.5 text-[11px] text-zinc-400 select-none">
      {/* left diagnostics & game directory - section */}
      <div className="flex items-center gap-3">
        {/* problems & logs trigger - action */}
        <button
          type="button"
          onClick={toggleBottomPanel}
          title="Alternar painel de Problemas / Logs (Ctrl+J)"
          className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-zinc-800 hover:text-zinc-200"
        >
          <Terminal className="h-3 w-3 text-amber-400" />
          <span className="flex items-center gap-1">
            <XCircle className="h-3 w-3 text-red-400" />
            {errorCount}
          </span>
          <span className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 text-amber-400" />
            {warningCount}
          </span>
        </button>

        {/* game directory selector - component */}
        <div ref={popoverContainerRef} className="relative">
          <button
            type="button"
            onClick={() => setGamePopoverOpen((open) => !open)}
            title={
              gameDir
                ? `Pasta do Tiberian Sun: ${gameDir} (${indexedFilesCount} arquivos no VFS)`
                : "Configurar pasta de instalação do Tiberian Sun"
            }
            className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors ${
              gameDir
                ? "text-emerald-300 hover:bg-zinc-800"
                : "text-amber-300 hover:bg-zinc-800"
            }`}
          >
            {isIndexing ? (
              <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
            ) : (
              <FolderCog className="h-3 w-3 shrink-0" />
            )}
            <span className="max-w-64 truncate">
              {isIndexing
                ? "Indexando TS..."
                : gameDir
                  ? `TS: ${formatCompactGamePath(gameDir)} (${palettes.length} paletas)`
                  : `Configurar pasta do TS${
                      detectedInstalls.length > 0 ? ` (${detectedInstalls.length} detectada)` : ""
                    }`}
            </span>
          </button>

          {/* game directory popover - component */}
          {gamePopoverOpen && (
            <div className="absolute bottom-7 left-0 z-50 w-96 rounded-lg border border-zinc-700/90 bg-zinc-900 p-3 text-xs text-zinc-200 shadow-2xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-zinc-100">
                  Pasta do Jogo (Tiberian Sun / Firestorm)
                </span>
                <button
                  type="button"
                  onClick={() => setGamePopoverOpen(false)}
                  aria-label="Fechar seletor de pasta do jogo"
                  className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {gameDir ? (
                <div className="mb-3 rounded border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px]">
                  <div className="truncate font-mono text-emerald-200" title={gameDir}>
                    {gameDir}
                  </div>
                  <div className="mt-1 text-zinc-400">
                    {indexedFilesCount} arquivos indexados · {mixFiles.length} MIXs ·{" "}
                    {palettes.length} paletas
                  </div>
                </div>
              ) : (
                <p className="mb-3 text-[11px] text-zinc-400">
                  Configure a pasta do jogo para habilitar VFS, Auto-Paleta, validação cruzada INI e
                  Ctrl+Click para abrir assets.
                </p>
              )}

              {/* detected installations - section */}
              <div className="mb-3 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                  <span>Instalações Detectadas ({detectedInstalls.length})</span>
                  <button
                    type="button"
                    onClick={() => void detectInstalls()}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>Reescanear</span>
                  </button>
                </div>

                {detectedInstalls.length === 0 ? (
                  <p className="rounded border border-zinc-800 bg-zinc-950/60 px-2.5 py-2 text-[11px] text-zinc-500">
                    Nenhuma instalação detectada automaticamente nos caminhos padrão.
                  </p>
                ) : (
                  <ul className="max-h-36 space-y-1 overflow-y-auto">
                    {detectedInstalls.map((install) => {
                      const isCurrent =
                        gameDir !== null &&
                        gameDir.toLowerCase() === install.path.toLowerCase();
                      return (
                        <li key={install.path}>
                          <button
                            type="button"
                            disabled={isIndexing}
                            onClick={() => void handleSelectDetectedInstall(install.path)}
                            className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1.5 text-left transition-colors ${
                              isCurrent
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                                : "border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-amber-500/50 hover:bg-zinc-800"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium">{install.label}</span>
                                {install.hasFirestorm && (
                                  <span className="rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] text-amber-300">
                                    FS
                                  </span>
                                )}
                              </div>
                              <div
                                className="truncate font-mono text-[10px] text-zinc-500"
                                title={install.path}
                              >
                                {install.path} ({install.mixCount} MIXs)
                              </div>
                            </div>
                            {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* manual folder picker - action */}
              <button
                type="button"
                disabled={isIndexing}
                onClick={() => void handleChooseGameFolder()}
                className="flex w-full items-center justify-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Escolher pasta manualmente...</span>
              </button>
            </div>
          )}
        </div>

        {/* active mix flags - section */}
        {activeArchive && (activeArchive.isEncrypted || activeArchive.hasChecksum) && (
          <div className="flex items-center gap-1">
            {activeArchive.isEncrypted && (
              <span
                title={`MIX "${activeArchive.name}": cabeçalho criptografado com Blowfish`}
                className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-300"
              >
                <Lock className="h-2.5 w-2.5" />
                ENC
              </span>
            )}
            {activeArchive.hasChecksum && (
              <span
                title={`MIX "${activeArchive.name}": checksum SHA-1 presente`}
                className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-emerald-300"
              >
                <ShieldCheck className="h-2.5 w-2.5" />
                SHA1
              </span>
            )}
          </div>
        )}

        {/* mix count - section */}
        <span className="hidden items-center gap-1 text-zinc-500 md:flex">
          <FolderArchive className="h-3 w-3" />
          {rootMixCount} MIX aberto{rootMixCount === 1 ? "" : "s"}
        </span>

        {/* active mod project chip - action */}
        {modProject && (
          <button
            type="button"
            onClick={openModProjectTab}
            title={`Projeto de Mod: ${modProject.manifest.name} (${modProject.projectDir})`}
            className="inline-flex items-center gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200 transition-colors hover:bg-amber-500/20"
          >
            <Package className="h-3 w-3 shrink-0 text-amber-400" />
            <span className="max-w-36 truncate font-medium">{modProject.manifest.name}</span>
            {modProject.watchEnabled && (
              <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1 font-mono text-[9px] text-sky-300">
                <Eye className="h-2.5 w-2.5" />
                Watch
              </span>
            )}
            {modProject.syncStatus.active && (
              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1 font-mono text-[9px] text-emerald-300">
                <FolderSync className="h-2.5 w-2.5" />
                Synced
              </span>
            )}
          </button>
        )}

        {/* web dev fallback indicator - section */}
        {webFallbackActive && (
          <div className="flex items-center gap-1">
            <span
              title="Modo fallback web em memória ativo (somente Vite dev fora do Tauri, com unittem.pal)"
              className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-300 ring-1 ring-sky-500/30"
            >
              <Globe className="h-2.5 w-2.5" />
              <span>Web Dev</span>
            </span>
            <button
              type="button"
              onClick={() => void handleClearWebDraft()}
              title="Limpar rascunho SHP salvo em localStorage (tibsun_web_agent_shp_v1)"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            >
              <Trash2 className="h-2.5 w-2.5" />
              <span className="hidden sm:inline">Limpar rascunho</span>
            </button>
          </div>
        )}
      </div>

      {/* right controls - section */}
      <div className="flex items-center gap-2.5">
        {/* auto palette toggle - action */}
        <button
          type="button"
          onClick={() => setAutoPaletteEnabled(!autoPaletteEnabled)}
          title="Ativar ou desativar seleção automática de paleta ao abrir sprites SHP"
          className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
            autoPaletteEnabled
              ? "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
              : "bg-zinc-900 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
          }`}
        >
          <Sparkles className="h-3 w-3" />
          <span>Auto-PAL: {autoPaletteEnabled ? "ON" : "OFF"}</span>
        </button>

        {/* active palette selector - field */}
        <label className="flex items-center gap-1.5">
          <Palette className="h-3 w-3 text-amber-400" />
          <span className="sr-only">Paleta ativa</span>
          <select
            value={activePaletteId ?? ""}
            onChange={(event) => void handlePaletteSelectChange(event.target.value)}
            className="cursor-pointer rounded bg-transparent pr-1 text-[11px] text-zinc-200 outline-none hover:bg-zinc-800"
          >
            {palettes.length === 0 && (
              <option value="" className="bg-zinc-900">
                {activePalette?.name ?? "Sem paleta"}
              </option>
            )}
            {palettes.map((palette) => (
              <option key={palette.palId} value={palette.palId} className="bg-zinc-900">
                {palette.name}
              </option>
            ))}
            <option value="__load__" className="bg-zinc-900 text-amber-300">
              + Carregar arquivo .pal...
            </option>
            <option value="__export_all__" className="bg-zinc-900 text-emerald-300">
              ↓ Exportar todas as paletas (.pal)...
            </option>
          </select>
        </label>

        {/* remap selector - field */}
        <label className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full border border-zinc-600"
            style={{
              backgroundColor: activePreset.rgb
                ? `rgb(${activePreset.rgb[0]}, ${activePreset.rgb[1]}, ${activePreset.rgb[2]})`
                : "transparent",
            }}
          />
          <span className="sr-only">Cor de Remap da Facção</span>
          <select
            value={activePreset.id}
            onChange={(event) => handleRemapChange(event.target.value)}
            className="cursor-pointer rounded bg-transparent pr-1 text-[11px] text-zinc-200 outline-none hover:bg-zinc-800"
          >
            {REMAP_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id} className="bg-zinc-900">
                Remap: {preset.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </footer>
  );
}
