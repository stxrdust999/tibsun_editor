import { create } from "zustand";
import {
  isWebFallbackActive,
  modProjectBuild,
  modProjectClose,
  modProjectDeactivate,
  modProjectGetStatus,
  modProjectInit,
  modProjectListFiles,
  modProjectOpen,
  modProjectSaveManifest,
  modProjectSetWatch,
  modProjectSync,
} from "../services/tauri/commands";
import type {
  IniDiagnosticDto,
  ModBuildReportDto,
  ModIniMode,
  ModManifestDto,
  ModProjectAutoBuildPayload,
  ModProjectFileDto,
  ModProjectFsChangedPayload,
  ModProjectStatusDto,
  ModSyncStatusDto,
} from "../types/ipc";
import { useDiagnosticsStore } from "./useDiagnosticsStore";
import { useWorkbenchStore } from "./useWorkbenchStore";

/** Input parameters accepted when scaffolding a new mod project. */
export interface InitModProjectParams {
  projectDir: string;
  name: string;
  gameDir: string | null;
  targetMix: string | null;
  iniMode: ModIniMode;
}

interface ModProjectState {
  project: ModProjectStatusDto | null;
  files: ModProjectFileDto[];
  isLoading: boolean;
  isBuilding: boolean;
  isSyncing: boolean;
  isSavingManifest: boolean;
  lastError: string | null;
  lastWatchedPaths: string[];
  /** Tracks filenames previously published to `useDiagnosticsStore` by mod builds so stale entries are cleared. */
  diagnosticFiles: string[];
  refreshStatus: () => Promise<ModProjectStatusDto | null>;
  refreshFiles: () => Promise<ModProjectFileDto[]>;
  initProject: (params: InitModProjectParams) => Promise<ModProjectStatusDto | null>;
  openProject: (projectDir: string) => Promise<ModProjectStatusDto | null>;
  closeProject: () => Promise<void>;
  saveManifest: (manifest: ModManifestDto) => Promise<ModProjectStatusDto | null>;
  buildProject: (forceRebuild?: boolean) => Promise<ModBuildReportDto | null>;
  syncProject: (gameDirOverride?: string | null) => Promise<ModSyncStatusDto | null>;
  deactivateProject: () => Promise<ModSyncStatusDto | null>;
  setWatchMode: (enabled: boolean, hotSync: boolean) => Promise<ModProjectStatusDto | null>;
  attachEventListeners: () => Promise<() => void>;
}

/**
 * Publishes build INI diagnostics into the shared `useDiagnosticsStore`,
 * clearing any files from previous builds that no longer report issues.
 */
function syncBuildDiagnostics(
  previousFiles: string[],
  diagnostics: IniDiagnosticDto[],
): string[] {
  const diagnosticsStore = useDiagnosticsStore.getState();
  const groupedByFile = new Map<string, IniDiagnosticDto[]>();

  for (const diagnostic of diagnostics) {
    const existingList = groupedByFile.get(diagnostic.file);
    if (existingList) existingList.push(diagnostic);
    else groupedByFile.set(diagnostic.file, [diagnostic]);
  }

  const nextFiles = Array.from(groupedByFile.keys());
  const nextFilesLower = new Set(nextFiles.map((fileName) => fileName.toLowerCase()));

  for (const previousFile of previousFiles) {
    if (!nextFilesLower.has(previousFile.toLowerCase()))
      diagnosticsStore.clearForFile(previousFile);
  }

  for (const [fileName, fileDiagnostics] of groupedByFile.entries())
    diagnosticsStore.setDiagnostics(fileName, fileDiagnostics);

  return nextFiles;
}

/**
 * Global store managing the active Tiberian Sun Mod Project (`tibsun.mod.toml`),
 * incremental builds, game synchronization/rollback, file listings, and watcher events.
 */
export const useModProjectStore = create<ModProjectState>((set, get) => ({
  project: null,
  files: [],
  isLoading: false,
  isBuilding: false,
  isSyncing: false,
  isSavingManifest: false,
  lastError: null,
  lastWatchedPaths: [],
  diagnosticFiles: [],

  refreshStatus: async () => {
    try {
      const status = await modProjectGetStatus();
      set({ project: status, lastError: null });
      if (status) await get().refreshFiles();
      else set({ files: [] });
      return status;
    } catch (error) {
      const message = String(error);
      set({ lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("warning", "Mod Project", `Falha ao consultar status do projeto: ${message}`);
      return null;
    }
  },

  refreshFiles: async () => {
    if (!get().project) {
      set({ files: [] });
      return [];
    }

    try {
      const files = await modProjectListFiles();
      set({ files });
      return files;
    } catch (error) {
      useWorkbenchStore
        .getState()
        .addLog("warning", "Mod Project", `Erro ao listar arquivos do projeto: ${String(error)}`);
      return [];
    }
  },

  initProject: async ({ projectDir, name, gameDir, targetMix, iniMode }) => {
    set({ isLoading: true, lastError: null });
    try {
      const status = await modProjectInit(projectDir, name, gameDir, targetMix, iniMode);
      set({ project: status, isLoading: false, lastWatchedPaths: [] });
      await get().refreshFiles();
      useWorkbenchStore
        .getState()
        .addLog(
          "success",
          "Mod Project",
          `Projeto "${status.manifest.name}" criado em "${status.projectDir}".`,
        );
      return status;
    } catch (error) {
      const message = String(error);
      set({ isLoading: false, lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Falha ao criar projeto: ${message}`);
      return null;
    }
  },

  openProject: async (projectDir) => {
    set({ isLoading: true, lastError: null });
    try {
      const status = await modProjectOpen(projectDir);
      const nextDiagnosticFiles = status.lastBuild
        ? syncBuildDiagnostics(get().diagnosticFiles, status.lastBuild.diagnostics)
        : syncBuildDiagnostics(get().diagnosticFiles, []);

      set({
        project: status,
        isLoading: false,
        lastWatchedPaths: [],
        diagnosticFiles: nextDiagnosticFiles,
      });
      await get().refreshFiles();
      useWorkbenchStore
        .getState()
        .addLog(
          "success",
          "Mod Project",
          `Projeto "${status.manifest.name}" aberto (${status.projectDir}).`,
        );
      return status;
    } catch (error) {
      const message = String(error);
      set({ isLoading: false, lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Falha ao abrir projeto "${projectDir}": ${message}`);
      return null;
    }
  },

  closeProject: async () => {
    const currentName = get().project?.manifest.name;
    try {
      await modProjectClose();
      syncBuildDiagnostics(get().diagnosticFiles, []);
      set({
        project: null,
        files: [],
        lastError: null,
        lastWatchedPaths: [],
        diagnosticFiles: [],
      });
      if (currentName) {
        useWorkbenchStore
          .getState()
          .addLog("info", "Mod Project", `Projeto "${currentName}" fechado.`);
      }
    } catch (error) {
      const message = String(error);
      set({ lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Falha ao fechar projeto: ${message}`);
    }
  },

  saveManifest: async (manifest) => {
    set({ isSavingManifest: true, lastError: null });
    try {
      const status = await modProjectSaveManifest(manifest);
      set({ project: status, isSavingManifest: false });
      await get().refreshFiles();
      useWorkbenchStore
        .getState()
        .addLog("success", "Mod Project", `Manifesto "${status.manifestPath}" salvo com sucesso.`);
      return status;
    } catch (error) {
      const message = String(error);
      set({ isSavingManifest: false, lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Falha ao salvar manifesto: ${message}`);
      return null;
    }
  },

  buildProject: async (forceRebuild = false) => {
    set({ isBuilding: true, lastError: null });
    try {
      const report = await modProjectBuild(forceRebuild);
      const nextDiagnosticFiles = syncBuildDiagnostics(get().diagnosticFiles, report.diagnostics);

      set((state) => ({
        isBuilding: false,
        diagnosticFiles: nextDiagnosticFiles,
        project: state.project ? { ...state.project, lastBuild: report } : null,
      }));

      const errorCount = report.diagnostics.filter((item) => item.severity === "error").length;
      const modeLabel = forceRebuild ? "Rebuild forçado" : "Build incremental";
      useWorkbenchStore
        .getState()
        .addLog(
          report.success ? "success" : "warning",
          "Mod Project",
          `${modeLabel} concluído em ${report.durationMs}ms (${report.compiledSprites.length} compilado(s), ${report.skippedSprites.length} em cache, ${errorCount} erro(s)).`,
        );

      return report;
    } catch (error) {
      const message = String(error);
      set({ isBuilding: false, lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Erro durante o build do projeto: ${message}`);
      return null;
    }
  },

  syncProject: async (gameDirOverride = null) => {
    set({ isSyncing: true, lastError: null });
    try {
      const syncStatus = await modProjectSync(gameDirOverride);
      set((state) => ({
        isSyncing: false,
        project: state.project ? { ...state.project, syncStatus } : null,
      }));
      useWorkbenchStore
        .getState()
        .addLog(
          "success",
          "Mod Project",
          `Sync concluído: ${syncStatus.deployedFiles.length} arquivo(s) implantado(s), ${syncStatus.backedUpFiles.length} backup(s) protegido(s).`,
        );
      return syncStatus;
    } catch (error) {
      const message = String(error);
      set({ isSyncing: false, lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Falha ao sincronizar mod para o jogo: ${message}`);
      return null;
    }
  },

  deactivateProject: async () => {
    set({ isSyncing: true, lastError: null });
    try {
      const syncStatus = await modProjectDeactivate();
      set((state) => ({
        isSyncing: false,
        project: state.project ? { ...state.project, syncStatus } : null,
      }));
      useWorkbenchStore
        .getState()
        .addLog("info", "Mod Project", "Mod desativado e backups originais restaurados.");
      return syncStatus;
    } catch (error) {
      const message = String(error);
      set({ isSyncing: false, lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Falha ao desativar mod (rollback): ${message}`);
      return null;
    }
  },

  setWatchMode: async (enabled, hotSync) => {
    try {
      const status = await modProjectSetWatch(enabled, hotSync);
      set({ project: status, lastError: null });
      useWorkbenchStore
        .getState()
        .addLog(
          "info",
          "Mod Project",
          enabled
            ? `File Watcher ativado${hotSync ? " com Hot-Sync automático" : ""}.`
            : "File Watcher desativado.",
        );
      return status;
    } catch (error) {
      const message = String(error);
      set({ lastError: message });
      useWorkbenchStore
        .getState()
        .addLog("error", "Mod Project", `Erro ao alterar File Watcher: ${message}`);
      return null;
    }
  },

  attachEventListeners: async () => {
    if (isWebFallbackActive()) return () => {};

    const { listen } = await import("@tauri-apps/api/event");

    const unlistenFsChanged = await listen<ModProjectFsChangedPayload>(
      "mod-project:fs-changed",
      (event) => {
        const changedPaths = event.payload.paths;
        set({ lastWatchedPaths: changedPaths });
        void get().refreshFiles();
        useWorkbenchStore
          .getState()
          .addLog(
            "info",
            "Mod Watcher",
            `Alteração detectada em ${changedPaths.length} arquivo(s) do projeto.`,
          );
      },
    );

    const unlistenAutoBuild = await listen<ModProjectAutoBuildPayload>(
      "mod-project:auto-build",
      (event) => {
        const { buildReport, syncStatus, error } = event.payload;
        if (error) {
          set({ lastError: error });
          useWorkbenchStore
            .getState()
            .addLog("error", "Mod Watcher", `Auto-build falhou: ${error}`);
          return;
        }

        const nextDiagnosticFiles = buildReport
          ? syncBuildDiagnostics(get().diagnosticFiles, buildReport.diagnostics)
          : get().diagnosticFiles;

        set((state) => ({
          lastError: null,
          diagnosticFiles: nextDiagnosticFiles,
          project: state.project
            ? {
                ...state.project,
                lastBuild: buildReport ?? state.project.lastBuild,
                syncStatus: syncStatus ?? state.project.syncStatus,
              }
            : null,
        }));

        if (buildReport) {
          const syncSuffix = syncStatus?.active ? " + Hot-Sync aplicado" : "";
          useWorkbenchStore
            .getState()
            .addLog(
              buildReport.success ? "success" : "warning",
              "Mod Watcher",
              `Auto-build em ${buildReport.durationMs}ms (${buildReport.compiledSprites.length} compilado(s))${syncSuffix}.`,
            );
        }
      },
    );

    return () => {
      unlistenFsChanged();
      unlistenAutoBuild();
    };
  },
}));
