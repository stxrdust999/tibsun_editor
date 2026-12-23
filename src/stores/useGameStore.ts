import { create } from "zustand";
import {
  gameDetectInstalls,
  gameGetStatus,
  gameSetDirectory,
} from "../services/tauri/commands";
import type { DetectedGameInstallDto, GameStatusDto } from "../types/ipc";
import { usePaletteStore } from "./usePaletteStore";
import { useWorkbenchStore } from "./useWorkbenchStore";

interface GameState {
  gameDir: string | null;
  detectedInstalls: DetectedGameInstallDto[];
  indexedFilesCount: number;
  mixFiles: string[];
  isIndexing: boolean;
  detectInstalls: () => Promise<DetectedGameInstallDto[]>;
  setGameDirectory: (path: string) => Promise<GameStatusDto | null>;
  refreshStatus: () => Promise<GameStatusDto | null>;
}

/**
 * Global store managing the configured Tiberian Sun / Firestorm installation directory,
 * detected local installs, and VFS indexing state.
 */
export const useGameStore = create<GameState>((set) => ({
  gameDir: null,
  detectedInstalls: [],
  indexedFilesCount: 0,
  mixFiles: [],
  isIndexing: false,

  detectInstalls: async () => {
    try {
      const installs = await gameDetectInstalls();
      set({ detectedInstalls: installs });
      return installs;
    } catch (error) {
      useWorkbenchStore
        .getState()
        .addLog("warning", "Jogo", `Não foi possível detectar instalações locais: ${String(error)}`);
      return [];
    }
  },

  setGameDirectory: async (path) => {
    set({ isIndexing: true });
    try {
      const status = await gameSetDirectory(path);
      set({
        gameDir: status.gameDir,
        indexedFilesCount: status.indexedFilesCount,
        mixFiles: status.mixFiles,
        isIndexing: false,
      });

      await usePaletteStore.getState().refreshPalettes();

      useWorkbenchStore
        .getState()
        .addLog(
          "success",
          "Jogo",
          `Pasta do TS configurada: "${status.gameDir ?? path}" (${status.indexedFilesCount} arquivos indexados, ${status.palettes.length} paletas).`,
        );

      return status;
    } catch (error) {
      set({ isIndexing: false });
      useWorkbenchStore
        .getState()
        .addLog("error", "Jogo", `Falha ao indexar pasta do jogo "${path}": ${String(error)}`);
      return null;
    }
  },

  refreshStatus: async () => {
    try {
      const status = await gameGetStatus();
      set({
        gameDir: status.gameDir,
        indexedFilesCount: status.indexedFilesCount,
        mixFiles: status.mixFiles,
      });

      if (status.palettes.length > 0) await usePaletteStore.getState().refreshPalettes();
      return status;
    } catch (error) {
      useWorkbenchStore
        .getState()
        .addLog("warning", "Jogo", `Erro ao consultar status do VFS: ${String(error)}`);
      return null;
    }
  },
}));
