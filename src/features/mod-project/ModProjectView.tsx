import { useEffect, useMemo, useState } from "react";
import {
  Box,
  Eye,
  FileCode2,
  FileImage,
  FileText,
  FolderOpen,
  FolderSync,
  Hammer,
  Loader2,
  Map,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import {
  iniOpenFile,
  openDirectoryDialog,
  shpOpenFile,
  tmpOpenFile,
  vxlOpenFile,
} from "../../services/tauri/commands";
import { useGameStore } from "../../stores/useGameStore";
import { useModProjectStore } from "../../stores/useModProjectStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type {
  ModIniMode,
  ModManifestDto,
  ModProjectFileDto,
  ModSpriteCompression,
  ModSpriteDither,
  SpriteCompileRuleDto,
} from "../../types/ipc";
import { ModProjectInspector } from "./components/ModProjectInspector";
import { NewProjectForm } from "./components/NewProjectForm";

/** Formats byte counts into compact human-readable strings for the project file list. */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Creates a default empty `[[sprites]]` compilation rule entry. */
function createEmptySpriteRule(): SpriteCompileRuleDto {
  return {
    source: "assets/sprites/novo.png",
    output: "novo.shp",
    palette: null,
    compression: "rle",
    dither: "floyd",
    columns: 1,
    rows: 1,
  };
}

/**
 * Main Mod Project view combining empty-state project onboarding (open/create),
 * build/sync/watch action bar, clickable project file list opening directly into studios,
 * editable `tibsun.mod.toml` manifest editor, and the 4th-zone `ModProjectInspector`.
 */
export function ModProjectView() {
  const { t } = useTranslation();
  const project = useModProjectStore((state) => state.project);
  const files = useModProjectStore((state) => state.files);
  const isLoading = useModProjectStore((state) => state.isLoading);
  const isBuilding = useModProjectStore((state) => state.isBuilding);
  const isSyncing = useModProjectStore((state) => state.isSyncing);
  const isSavingManifest = useModProjectStore((state) => state.isSavingManifest);
  const lastError = useModProjectStore((state) => state.lastError);
  const openProject = useModProjectStore((state) => state.openProject);
  const closeProject = useModProjectStore((state) => state.closeProject);
  const refreshFiles = useModProjectStore((state) => state.refreshFiles);
  const saveManifest = useModProjectStore((state) => state.saveManifest);
  const buildProject = useModProjectStore((state) => state.buildProject);
  const syncProject = useModProjectStore((state) => state.syncProject);
  const deactivateProject = useModProjectStore((state) => state.deactivateProject);
  const setWatchMode = useModProjectStore((state) => state.setWatchMode);

  const configuredGameDir = useGameStore((state) => state.gameDir);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const [draftManifest, setDraftManifest] = useState<ModManifestDto | null>(
    project?.manifest ?? null,
  );
  const [manifestDirty, setManifestDirty] = useState(false);
  const [fileFilter, setFileFilter] = useState<"all" | "ini" | "asset">("all");

  /** Resets the editable manifest draft whenever a different project is opened or saved. */
  useEffect(() => {
    setDraftManifest(project?.manifest ?? null);
    setManifestDirty(false);
  }, [project?.manifestPath, project?.manifest]);

  const filteredFiles = useMemo(() => {
    if (fileFilter === "all") return files;
    return files.filter((entry) => entry.category === fileFilter);
  }, [fileFilter, files]);

  const iniCount = useMemo(
    () => files.filter((entry) => entry.category === "ini").length,
    [files],
  );
  const assetCount = useMemo(
    () => files.filter((entry) => entry.category === "asset").length,
    [files],
  );

  const handleOpenExistingProject = async (): Promise<void> => {
    const selectedDir = await openDirectoryDialog({
      title: t("modProject.dialogs.openProjectDir"),
    });
    if (selectedDir) await openProject(selectedDir);
  };

  /** Opens a project file directly in its corresponding Workbench studio tab. */
  const handleOpenProjectFile = async (file: ModProjectFileDto): Promise<void> => {
    try {
      if (file.kind === "ini") {
        const iniInfo = await iniOpenFile(file.fullPath);
        openIniTab(iniInfo);
        addLog("success", "INI", t("modProject.logs.iniOpened", { name: iniInfo.name }));
        return;
      }

      if (file.kind === "shp") {
        const shpInfo = await shpOpenFile(file.fullPath);
        await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
        openShpTab(shpInfo);
        addLog("success", "SHP", t("modProject.logs.shpOpened", { name: shpInfo.name }));
        return;
      }

      if (file.kind === "vxl") {
        const vxlInfo = await vxlOpenFile(file.fullPath);
        await applyAutoPalette(vxlInfo.name, 0, 0);
        openVxlTab(vxlInfo);
        addLog("success", "VXL", t("modProject.logs.vxlOpened", { name: vxlInfo.name }));
        return;
      }

      if (file.kind === "tmp") {
        const tmpInfo = await tmpOpenFile(file.fullPath);
        await applyAutoPalette(tmpInfo.name, tmpInfo.tileWidth, tmpInfo.tileHeight);
        openTmpTab(tmpInfo);
        addLog("success", "TMP", t("modProject.logs.tmpOpened", { name: tmpInfo.name }));
        return;
      }

      addLog(
        "info",
        "Mod Project",
        t("modProject.logs.noVisualStudio", { path: file.relativePath }),
      );
    } catch (error) {
      addLog(
        "error",
        "Mod Project",
        t("modProject.logs.openFileError", { path: file.relativePath, error: String(error) }),
      );
    }
  };

  const updateManifestField = <K extends keyof ModManifestDto>(
    field: K,
    value: ModManifestDto[K],
  ): void => {
    setDraftManifest((previous) => (previous ? { ...previous, [field]: value } : null));
    setManifestDirty(true);
  };

  const updateSpriteRule = <K extends keyof SpriteCompileRuleDto>(
    index: number,
    field: K,
    value: SpriteCompileRuleDto[K],
  ): void => {
    setDraftManifest((previous) => {
      if (!previous) return null;
      const updatedSprites = previous.sprites.map((rule, ruleIndex) =>
        ruleIndex === index ? { ...rule, [field]: value } : rule,
      );
      return { ...previous, sprites: updatedSprites };
    });
    setManifestDirty(true);
  };

  const handleAddSpriteRule = (): void => {
    setDraftManifest((previous) => {
      if (!previous) return null;
      return { ...previous, sprites: [...previous.sprites, createEmptySpriteRule()] };
    });
    setManifestDirty(true);
  };

  const handleRemoveSpriteRule = (index: number): void => {
    setDraftManifest((previous) => {
      if (!previous) return null;
      return {
        ...previous,
        sprites: previous.sprites.filter((_, ruleIndex) => ruleIndex !== index),
      };
    });
    setManifestDirty(true);
  };

  const handleSaveManifest = async (): Promise<void> => {
    if (!draftManifest) return;
    const saved = await saveManifest(draftManifest);
    if (saved) setManifestDirty(false);
  };

  const handleToggleWatch = async (): Promise<void> => {
    if (!project) return;
    const nextEnabled = !project.watchEnabled;
    const nextHotSync = nextEnabled ? project.hotSyncEnabled : false;
    await setWatchMode(nextEnabled, nextHotSync);
  };

  const handleToggleHotSync = async (): Promise<void> => {
    if (!project) return;
    const nextHotSync = !project.hotSyncEnabled;
    const nextEnabled = nextHotSync ? true : project.watchEnabled;
    await setWatchMode(nextEnabled, nextHotSync);
  };

  /** Renders an empty-state onboarding screen when no mod project is currently open. */
  if (!project || !draftManifest) {
    return (
      <div className="flex h-full w-full flex-col overflow-y-auto bg-zinc-900 p-6">
        <div className="mx-auto w-full max-w-4xl space-y-6">
          {/* header - section */}
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-zinc-100">
                {t("modProject.onboarding.title")}
              </h1>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("modProject.onboarding.subtitle")}
              </p>
            </div>
          </div>

          {lastError && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {lastError}
            </div>
          )}

          {/* onboarding cards - section */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* open existing project - card */}
            <section className="flex flex-col justify-between rounded-lg border border-zinc-800 bg-zinc-950/80 p-5">
              <div>
                <div className="mb-2 inline-flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <FolderOpen className="h-4 w-4 text-amber-400" />
                  <span>{t("modProject.onboarding.openCardTitle")}</span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">
                  {t("modProject.onboarding.openCardDescPrefix")}{" "}
                  <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[11px] text-amber-300">
                    tibsun.mod.toml
                  </code>{" "}
                  {t("modProject.onboarding.openCardDescSuffix")}
                </p>
              </div>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => void handleOpenExistingProject()}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5" />
                )}
                <span>{t("modProject.onboarding.openFolderButton")}</span>
              </button>
            </section>

            {/* create new project - card */}
            <section className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-5">
              <div className="mb-3 inline-flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Package className="h-4 w-4 text-emerald-400" />
                <span>{t("modProject.onboarding.createCardTitle")}</span>
              </div>
              <NewProjectForm />
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-zinc-950">
      {/* main project workspace column - section */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-zinc-900">
        {/* project action toolbar - section */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-950 px-3 py-2">
          {/* project identity - section */}
          <div className="flex min-w-0 items-center gap-2">
            <Package className="h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-zinc-100">
                  {project.manifest.name}
                </span>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                  v{project.manifest.version}
                </span>
              </div>
              <div className="truncate font-mono text-[10px] text-zinc-500" title={project.projectDir}>
                {project.projectDir}
              </div>
            </div>
          </div>

          {/* build, sync, watcher & close controls - section */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              disabled={isBuilding || isSyncing}
              onClick={() => void buildProject(false)}
              className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
            >
              {isBuilding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Hammer className="h-3.5 w-3.5" />
              )}
              <span>{t("modProject.toolbar.incrementalBuild")}</span>
            </button>

            <button
              type="button"
              disabled={isBuilding || isSyncing}
              onClick={() => void buildProject(true)}
              className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200 transition-colors hover:bg-zinc-800 disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" />
              <span>{t("modProject.toolbar.forcedRebuild")}</span>
            </button>

            <button
              type="button"
              disabled={isBuilding || isSyncing}
              onClick={() => void syncProject(configuredGameDir)}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {isSyncing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <FolderSync className="h-3.5 w-3.5" />
              )}
              <span>{t("modProject.toolbar.syncToGame")}</span>
            </button>

            <button
              type="button"
              disabled={isSyncing || !project.syncStatus.active}
              onClick={() => void deactivateProject()}
              title={t("modProject.toolbar.deactivateModTitle")}
              className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t("modProject.toolbar.deactivateMod")}</span>
            </button>

            <div className="mx-0.5 h-4 w-px bg-zinc-800" />

            {/* file watcher toggle - action */}
            <button
              type="button"
              onClick={() => void handleToggleWatch()}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                project.watchEnabled
                  ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              <Eye className="h-3 w-3" />
              <span>
                {t("modProject.toolbar.watcherStatus", {
                  status: project.watchEnabled ? t("common.on") : t("common.off"),
                })}
              </span>
            </button>

            {/* hot-sync toggle - action */}
            <button
              type="button"
              onClick={() => void handleToggleHotSync()}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                project.hotSyncEnabled
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              <Zap className="h-3 w-3" />
              <span>
                {t("modProject.toolbar.hotSyncStatus", {
                  status: project.hotSyncEnabled ? t("common.on") : t("common.off"),
                })}
              </span>
            </button>

            {/* close project - action */}
            <button
              type="button"
              onClick={() => void closeProject()}
              title={t("modProject.toolbar.closeProjectTitle")}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-zinc-400 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-3 w-3" />
              <span>{t("common.close")}</span>
            </button>
          </div>
        </div>

        {/* scrollable content - section */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          {lastError && (
            <div className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {lastError}
            </div>
          )}

          {/* project files section - section */}
          <section className="rounded-lg border border-zinc-800/90 bg-zinc-950/70">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-zinc-200">
                  {t("modProject.files.title")}
                </span>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                  {files.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setFileFilter("all")}
                  className={`rounded px-2 py-0.5 transition-colors ${
                    fileFilter === "all"
                      ? "bg-amber-500/20 text-amber-300"
                      : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  }`}
                >
                  {t("modProject.files.filterAll", { count: files.length })}
                </button>
                <button
                  type="button"
                  onClick={() => setFileFilter("ini")}
                  className={`rounded px-2 py-0.5 transition-colors ${
                    fileFilter === "ini"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  }`}
                >
                  {t("modProject.files.filterIni", { count: iniCount })}
                </button>
                <button
                  type="button"
                  onClick={() => setFileFilter("asset")}
                  className={`rounded px-2 py-0.5 transition-colors ${
                    fileFilter === "asset"
                      ? "bg-sky-500/20 text-sky-300"
                      : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  }`}
                >
                  {t("modProject.files.filterAsset", { count: assetCount })}
                </button>
                <button
                  type="button"
                  onClick={() => void refreshFiles()}
                  title={t("modProject.files.refreshTitle")}
                  className="ml-1 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              </div>
            </div>

            {filteredFiles.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-zinc-500">
                {t("modProject.files.emptyPrefix")}{" "}
                <code className="font-mono text-zinc-400">{project.manifest.iniDir}</code>{" "}
                {t("modProject.files.emptyOr")}{" "}
                <code className="font-mono text-zinc-400">{project.manifest.assetsDir}</code>.
              </div>
            ) : (
              <ul className="max-h-56 divide-y divide-zinc-800/60 overflow-y-auto">
                {filteredFiles.map((file) => (
                  <li key={file.fullPath}>
                    <button
                      type="button"
                      onClick={() => void handleOpenProjectFile(file)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs transition-colors hover:bg-zinc-800/70"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {file.kind === "ini" ? (
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : file.kind === "shp" ? (
                          <FileImage className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                        ) : file.kind === "vxl" ? (
                          <Box className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                        ) : file.kind === "tmp" ? (
                          <Map className="h-3.5 w-3.5 shrink-0 text-teal-400" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        )}
                        <span className="truncate font-mono text-[11px] text-zinc-200">
                          {file.relativePath}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 font-mono text-[10px]">
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-400 uppercase">
                          {file.category}
                        </span>
                        <span className="w-16 text-right text-zinc-500">
                          {formatFileSize(file.size)}
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* manifest configuration section - section */}
          <section className="rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-amber-400" />
                <span className="text-xs font-semibold text-zinc-200">
                  {t("modProject.manifest.title")}
                </span>
                {manifestDirty && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                    {t("modProject.manifest.unsaved")}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {manifestDirty && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftManifest(project.manifest);
                      setManifestDirty(false);
                    }}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                  >
                    {t("common.discard")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSavingManifest || !manifestDirty}
                  onClick={() => void handleSaveManifest()}
                  className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-40"
                >
                  {isSavingManifest ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Save className="h-3 w-3" />
                  )}
                  <span>{t("modProject.manifest.saveManifest")}</span>
                </button>
              </div>
            </div>

            {/* core manifest fields - section */}
            <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2 lg:grid-cols-3">
              {/* target mix - field */}
              <label className="block">
                <span className="mb-1 block text-[11px] text-zinc-400">
                  {t("modProject.manifest.targetMix")}
                </span>
                <input
                  type="text"
                  value={draftManifest.targetMix ?? ""}
                  onChange={(event) =>
                    updateManifestField(
                      "targetMix",
                      event.target.value.trim() ? event.target.value : null,
                    )
                  }
                  placeholder="expand02.mix"
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                />
              </label>

              {/* ini mode - field */}
              <label className="block">
                <span className="mb-1 block text-[11px] text-zinc-400">
                  {t("modProject.manifest.iniMode")}
                </span>
                <select
                  value={draftManifest.iniMode}
                  onChange={(event) =>
                    updateManifestField("iniMode", event.target.value as ModIniMode)
                  }
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                >
                  <option value="merge">{t("modProject.manifest.iniModeMerge")}</option>
                  <option value="override">{t("modProject.manifest.iniModeOverride")}</option>
                </select>
              </label>

              {/* default palette - field */}
              <label className="block">
                <span className="mb-1 block text-[11px] text-zinc-400">
                  {t("modProject.manifest.defaultPalette")}
                </span>
                <input
                  type="text"
                  value={draftManifest.defaultPalette}
                  onChange={(event) => updateManifestField("defaultPalette", event.target.value)}
                  placeholder="unittem.pal"
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                />
              </label>
            </div>

            {/* boolean build flags - section */}
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
              <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5">
                <input
                  type="checkbox"
                  checked={draftManifest.deployLooseIni}
                  onChange={(event) =>
                    updateManifestField("deployLooseIni", event.target.checked)
                  }
                  className="accent-amber-500"
                />
                <span className="text-[11px] text-zinc-300">
                  {t("modProject.manifest.deployLooseIni")}
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5">
                <input
                  type="checkbox"
                  checked={draftManifest.includeLmd}
                  onChange={(event) => updateManifestField("includeLmd", event.target.checked)}
                  className="accent-amber-500"
                />
                <span className="text-[11px] text-zinc-300">
                  {t("modProject.manifest.includeLmd")}
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5">
                <input
                  type="checkbox"
                  checked={draftManifest.checksum}
                  onChange={(event) => updateManifestField("checksum", event.target.checked)}
                  className="accent-amber-500"
                />
                <span className="text-[11px] text-zinc-300">
                  {t("modProject.manifest.checksum")}
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5">
                <input
                  type="checkbox"
                  checked={draftManifest.validateBeforePack}
                  onChange={(event) =>
                    updateManifestField("validateBeforePack", event.target.checked)
                  }
                  className="accent-amber-500"
                />
                <span className="text-[11px] text-zinc-300">
                  {t("modProject.manifest.validateBeforePack")}
                </span>
              </label>
            </div>

            {/* sprite compilation rules - section */}
            <div className="mt-4 border-t border-zinc-800/80 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
                  {t("modProject.manifest.spriteRulesTitle", {
                    count: draftManifest.sprites.length,
                  })}
                </span>
                <button
                  type="button"
                  onClick={handleAddSpriteRule}
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                >
                  <Plus className="h-3 w-3 text-amber-400" />
                  <span>{t("modProject.manifest.addRule")}</span>
                </button>
              </div>

              {draftManifest.sprites.length === 0 ? (
                <p className="rounded border border-zinc-800/70 bg-zinc-900/40 px-3 py-2 text-[11px] text-zinc-500">
                  {t("modProject.manifest.emptyRules")}
                </p>
              ) : (
                <div className="space-y-2">
                  {draftManifest.sprites.map((rule, index) => (
                    <div
                      key={`${index}-${rule.output}`}
                      className="grid grid-cols-1 gap-2 rounded border border-zinc-800 bg-zinc-900/60 p-2.5 text-[11px] md:grid-cols-12"
                    >
                      <label className="md:col-span-3">
                        <span className="mb-0.5 block text-[10px] text-zinc-500">
                          {t("modProject.manifest.ruleSource")}
                        </span>
                        <input
                          type="text"
                          value={rule.source}
                          onChange={(event) =>
                            updateSpriteRule(index, "source", event.target.value)
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                        />
                      </label>

                      <label className="md:col-span-2">
                        <span className="mb-0.5 block text-[10px] text-zinc-500">
                          {t("modProject.manifest.ruleOutput")}
                        </span>
                        <input
                          type="text"
                          value={rule.output}
                          onChange={(event) =>
                            updateSpriteRule(index, "output", event.target.value)
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                        />
                      </label>

                      <label className="md:col-span-2">
                        <span className="mb-0.5 block text-[10px] text-zinc-500">
                          {t("modProject.manifest.rulePalette")}
                        </span>
                        <input
                          type="text"
                          value={rule.palette ?? ""}
                          placeholder={t("modProject.manifest.rulePalettePlaceholder")}
                          onChange={(event) =>
                            updateSpriteRule(
                              index,
                              "palette",
                              event.target.value.trim() ? event.target.value : null,
                            )
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                        />
                      </label>

                      <label className="md:col-span-1">
                        <span className="mb-0.5 block text-[10px] text-zinc-500">
                          {t("modProject.manifest.ruleCompression")}
                        </span>
                        <select
                          value={rule.compression}
                          onChange={(event) =>
                            updateSpriteRule(
                              index,
                              "compression",
                              event.target.value as ModSpriteCompression,
                            )
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                        >
                          <option value="rle">RLE</option>
                          <option value="scanline">Scan</option>
                          <option value="raw">Raw</option>
                        </select>
                      </label>

                      <label className="md:col-span-1">
                        <span className="mb-0.5 block text-[10px] text-zinc-500">
                          {t("modProject.manifest.ruleDither")}
                        </span>
                        <select
                          value={rule.dither}
                          onChange={(event) =>
                            updateSpriteRule(
                              index,
                              "dither",
                              event.target.value as ModSpriteDither,
                            )
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                        >
                          <option value="floyd">Floyd</option>
                          <option value="none">None</option>
                        </select>
                      </label>

                      <label className="md:col-span-1">
                        <span className="mb-0.5 block text-[10px] text-zinc-500">
                          {t("modProject.manifest.ruleCols")}
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={rule.columns}
                          onChange={(event) =>
                            updateSpriteRule(
                              index,
                              "columns",
                              Math.max(1, Number(event.target.value) || 1),
                            )
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                        />
                      </label>

                      <label className="md:col-span-1">
                        <span className="mb-0.5 block text-[10px] text-zinc-500">
                          {t("modProject.manifest.ruleRows")}
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={rule.rows}
                          onChange={(event) =>
                            updateSpriteRule(
                              index,
                              "rows",
                              Math.max(1, Number(event.target.value) || 1),
                            )
                          }
                          className="w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                        />
                      </label>

                      <div className="flex items-end justify-end md:col-span-1">
                        <button
                          type="button"
                          aria-label={t("modProject.manifest.removeRuleAria", {
                            output: rule.output,
                          })}
                          onClick={() => handleRemoveSpriteRule(index)}
                          className="rounded p-1.5 text-zinc-500 transition-colors hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* contextual inspector (4th zone) - component */}
      <ModProjectInspector project={project} />
    </div>
  );
}
