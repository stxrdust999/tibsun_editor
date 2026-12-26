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
import { useTranslation } from "../../i18n";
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

const REMAP_PRESET_TRANSLATION_KEYS: Record<
  string,
  | "workbench.statusBar.remapPresets.original"
  | "workbench.statusBar.remapPresets.gdiGold"
  | "workbench.statusBar.remapPresets.nodRed"
  | "workbench.statusBar.remapPresets.blue"
  | "workbench.statusBar.remapPresets.green"
> = {
  original: "workbench.statusBar.remapPresets.original",
  "gdi-gold": "workbench.statusBar.remapPresets.gdiGold",
  "nod-red": "workbench.statusBar.remapPresets.nodRed",
  blue: "workbench.statusBar.remapPresets.blue",
  green: "workbench.statusBar.remapPresets.green",
};

/**
 * Compact IDE status bar pinned to the bottom of the workbench.
 * Exposes diagnostics counters, Tiberian Sun game directory configuration popover,
 * active MIX security flags (`ENC`/`SHA1`), Auto-Palette toggle, active palette switching,
 * and faction remap selection.
 */
export function StatusBar() {
  const { t } = useTranslation();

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
        title: t("workbench.statusBar.dialogs.selectGameDirTitle"),
        defaultPath: gameDir ?? undefined,
      });
      if (!selectedDir) return;
      await setGameDirectory(selectedDir);
      setGamePopoverOpen(false);
    } catch (error) {
      addLog("error", "Jogo", t("workbench.statusBar.logs.gameDirError", { error: String(error) }));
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
          title: t("workbench.statusBar.dialogs.loadPaletteTitle"),
          filters: [
            { name: t("workbench.statusBar.dialogs.paletteFilterName"), extensions: ["pal"] },
          ],
        });
        if (typeof selected === "string") await loadPaletteFile(selected);
      } catch (error) {
        addLog(
          "error",
          "PAL",
          t("workbench.statusBar.logs.paletteSelectError", { error: String(error) }),
        );
      }
      return;
    }

    if (value === "__export_all__") {
      try {
        const selectedDir = await openDirectoryDialog({
          title: t("workbench.statusBar.dialogs.exportPalettesTitle"),
        });
        if (!selectedDir) return;
        const result = await palExportAll(selectedDir);
        const foldersSuffix =
          result.foldersCreated.length > 0
            ? t("workbench.statusBar.logs.subfoldersSuffix", {
                folders: result.foldersCreated.join(", "),
              })
            : "";
        addLog(
          "success",
          "PAL",
          result.exportedCount === 1
            ? t("workbench.statusBar.logs.palettesExportedOne", {
                destDir: result.destDir,
                suffix: foldersSuffix,
              })
            : t("workbench.statusBar.logs.palettesExportedMany", {
                count: result.exportedCount,
                destDir: result.destDir,
                suffix: foldersSuffix,
              }),
        );
      } catch (error) {
        addLog(
          "error",
          "PAL",
          t("workbench.statusBar.logs.paletteExportError", { error: String(error) }),
        );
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
    addLog("info", "Web Dev", t("workbench.statusBar.logs.webDraftCleared"));
  };

  return (
    <footer className="relative flex h-6 shrink-0 items-center justify-between border-t border-zinc-800/90 bg-zinc-950 px-2.5 text-[11px] text-zinc-400 select-none">
      {/* left diagnostics & game directory - section */}
      <div className="flex items-center gap-3">
        {/* problems & logs trigger - action */}
        <button
          type="button"
          onClick={toggleBottomPanel}
          title={t("workbench.statusBar.togglePanelTooltip")}
          className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-zinc-800 hover:text-zinc-200"
        >
          <Terminal className="h-3 w-3 text-amber-400" />
          <span className="flex items-center gap-1">
            <XCircle className="h-3 w-3 text-red-400" />
            {errorCount}
          </span>
          <span className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 text-yellow-400" />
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
                ? t("workbench.statusBar.gameDirTooltip", {
                    path: gameDir,
                    count: indexedFilesCount,
                  })
                : t("workbench.statusBar.configureGameDirTooltip")
            }
            className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors ${
              gameDir
                ? "text-emerald-300 hover:bg-zinc-800"
                : "text-yellow-400 hover:bg-zinc-800"
            }`}
          >
            {isIndexing ? (
              <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
            ) : (
              <FolderCog className="h-3 w-3 shrink-0" />
            )}
            <span className="max-w-64 truncate">
              {isIndexing
                ? t("workbench.statusBar.indexingTs")
                : gameDir
                  ? t("workbench.statusBar.tsPathSummary", {
                      path: formatCompactGamePath(gameDir),
                      palettes: palettes.length,
                    })
                  : detectedInstalls.length > 0
                    ? t("workbench.statusBar.configureTsFolderDetected", {
                        count: detectedInstalls.length,
                      })
                    : t("workbench.statusBar.configureTsFolder")}
            </span>
          </button>

          {/* game directory popover - component */}
          {gamePopoverOpen && (
            <div className="absolute bottom-7 left-0 z-50 w-96 rounded-lg border border-zinc-700/90 bg-zinc-900 p-3 text-xs text-zinc-200 shadow-2xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-zinc-100">
                  {t("workbench.statusBar.gamePopoverTitle")}
                </span>
                <button
                  type="button"
                  onClick={() => setGamePopoverOpen(false)}
                  aria-label={t("workbench.statusBar.closeGamePopoverAria")}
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
                    {t("workbench.statusBar.indexedDetails", {
                      files: indexedFilesCount,
                      mixes: mixFiles.length,
                      palettes: palettes.length,
                    })}
                  </div>
                </div>
              ) : (
                <p className="mb-3 text-[11px] text-zinc-400">
                  {t("workbench.statusBar.configureHint")}
                </p>
              )}

              {/* detected installations - section */}
              <div className="mb-3 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                  <span>
                    {t("workbench.statusBar.detectedInstalls", { count: detectedInstalls.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => void detectInstalls()}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>{t("workbench.statusBar.rescan")}</span>
                  </button>
                </div>

                {detectedInstalls.length === 0 ? (
                  <p className="rounded border border-zinc-800 bg-zinc-950/60 px-2.5 py-2 text-[11px] text-zinc-500">
                    {t("workbench.statusBar.noDetectedInstalls")}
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
                <span>{t("workbench.statusBar.chooseFolderManually")}</span>
              </button>
            </div>
          )}
        </div>

        {/* active mix flags - section */}
        {activeArchive && (activeArchive.isEncrypted || activeArchive.hasChecksum) && (
          <div className="flex items-center gap-1">
            {activeArchive.isEncrypted && (
              <span
                title={t("workbench.statusBar.mixEncryptedTooltip", { name: activeArchive.name })}
                className="inline-flex items-center gap-0.5 rounded bg-yellow-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-yellow-400"
              >
                <Lock className="h-2.5 w-2.5" />
                ENC
              </span>
            )}
            {activeArchive.hasChecksum && (
              <span
                title={t("workbench.statusBar.mixSha1Tooltip", { name: activeArchive.name })}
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
          {rootMixCount === 1
            ? t("workbench.statusBar.openMixCountOne")
            : t("workbench.statusBar.openMixCountMany", { count: rootMixCount })}
        </span>

        {/* active mod project chip - action */}
        {modProject && (
          <button
            type="button"
            onClick={openModProjectTab}
            title={t("workbench.statusBar.modProjectTooltip", {
              name: modProject.manifest.name,
              dir: modProject.projectDir,
            })}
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
              title={t("workbench.statusBar.webFallbackTooltip")}
              className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-300 ring-1 ring-sky-500/30"
            >
              <Globe className="h-2.5 w-2.5" />
              <span>Web Dev</span>
            </span>
            <button
              type="button"
              onClick={() => void handleClearWebDraft()}
              title={t("workbench.statusBar.clearDraftTooltip")}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            >
              <Trash2 className="h-2.5 w-2.5" />
              <span className="hidden sm:inline">{t("workbench.statusBar.clearDraft")}</span>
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
          title={t("workbench.statusBar.autoPalTooltip")}
          className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
            autoPaletteEnabled
              ? "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
              : "bg-zinc-900 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
          }`}
        >
          <Sparkles className="h-3 w-3" />
          <span>Auto-PAL: {autoPaletteEnabled ? t("common.on") : t("common.off")}</span>
        </button>

        {/* active palette selector - field */}
        <label className="flex items-center gap-1.5">
          <Palette className="h-3 w-3 text-amber-400" />
          <span className="sr-only">{t("workbench.statusBar.activePaletteSr")}</span>
          <select
            value={activePaletteId ?? ""}
            onChange={(event) => void handlePaletteSelectChange(event.target.value)}
            className="cursor-pointer rounded bg-transparent pr-1 text-[11px] text-zinc-200 outline-none hover:bg-zinc-800"
          >
            {palettes.length === 0 && (
              <option value="" className="bg-zinc-900">
                {activePalette?.name ?? t("workbench.statusBar.noPalette")}
              </option>
            )}
            {palettes.map((palette) => (
              <option key={palette.palId} value={palette.palId} className="bg-zinc-900">
                {palette.name}
              </option>
            ))}
            <option value="__load__" className="bg-zinc-900 text-amber-300">
              {t("workbench.statusBar.loadPaletteOption")}
            </option>
            <option value="__export_all__" className="bg-zinc-900 text-emerald-300">
              {t("workbench.statusBar.exportAllPalettesOption")}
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
          <span className="sr-only">{t("workbench.statusBar.remapColorSr")}</span>
          <select
            value={activePreset.id}
            onChange={(event) => handleRemapChange(event.target.value)}
            className="cursor-pointer rounded bg-transparent pr-1 text-[11px] text-zinc-200 outline-none hover:bg-zinc-800"
          >
            {REMAP_PRESETS.map((preset) => {
              const presetKey = REMAP_PRESET_TRANSLATION_KEYS[preset.id];
              const presetLabel = presetKey ? t(presetKey) : preset.label;
              return (
                <option key={preset.id} value={preset.id} className="bg-zinc-900">
                  {t("workbench.statusBar.remapLabel", { label: presetLabel })}
                </option>
              );
            })}
          </select>
        </label>
      </div>
    </footer>
  );
}
