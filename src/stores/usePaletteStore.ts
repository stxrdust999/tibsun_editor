import { create } from "zustand";
import {
  palAutoSelect,
  palGet,
  palList,
  palLoadFile,
  palLoadFromMix,
} from "../services/tauri/commands";
import type { PaletteDto, PaletteSummaryDto, RemapPreset, RgbTuple } from "../types/ipc";
import { useWorkbenchStore } from "./useWorkbenchStore";

/** Standard Tiberian Sun house remap presets applied to palette indices `16..31`. */
export const REMAP_PRESETS: readonly RemapPreset[] = [
  { id: "original", label: "Original", rgb: null },
  { id: "gdi-gold", label: "GDI Dourado", rgb: [232, 184, 32] },
  { id: "nod-red", label: "Nod Vermelho", rgb: [220, 36, 36] },
  { id: "blue", label: "Azul", rgb: [48, 128, 240] },
  { id: "green", label: "Verde", rgb: [48, 192, 88] },
] as const;

/** Options controlling side effects when activating a palette. */
export interface SelectPaletteOptions {
  /** When false, updates the global palette without overwriting the active tab's stored `palId`. */
  syncActiveTab?: boolean;
}

interface PaletteState {
  palettes: PaletteSummaryDto[];
  loadedPalettes: Record<number, PaletteDto>;
  activePaletteId: number | null;
  activePalette: PaletteDto | null;
  remapColor: RgbTuple | null;
  autoPaletteEnabled: boolean;
  isLoading: boolean;
  loadDefaultPalettes: () => Promise<void>;
  refreshPalettes: () => Promise<void>;
  selectPalette: (palId: number, options?: SelectPaletteOptions) => Promise<void>;
  loadPaletteFile: (path: string) => Promise<PaletteDto | null>;
  loadPaletteFromMix: (mixId: number, entryId: number) => Promise<PaletteDto | null>;
  setRemapColor: (rgb: RgbTuple | null) => void;
  setAutoPaletteEnabled: (enabled: boolean) => void;
  applyAutoPalette: (filename: string, width: number, height: number) => Promise<PaletteDto | null>;
}

/** Associates a palette ID with the currently active graphical tab, if any. */
function syncPaletteWithActiveTab(palId: number): void {
  const workbenchState = useWorkbenchStore.getState();
  workbenchState.setTabPaletteId(workbenchState.activeTabId, palId);
}

/**
 * Global palette store tracking loaded 256-color palettes and active faction remap color.
 */
export const usePaletteStore = create<PaletteState>((set, get) => ({
  palettes: [],
  loadedPalettes: {},
  activePaletteId: null,
  activePalette: null,
  remapColor: null,
  autoPaletteEnabled: true,
  isLoading: false,

  loadDefaultPalettes: async () => {
    set({ isLoading: true });
    try {
      const summaries = await palList();
      if (summaries.length === 0) {
        set({ palettes: [], isLoading: false });
        return;
      }

      const firstPalette = await palGet(summaries[0].palId);
      set((state) => ({
        palettes: summaries,
        loadedPalettes: {
          ...state.loadedPalettes,
          [firstPalette.palId]: firstPalette,
        },
        activePaletteId: firstPalette.palId,
        activePalette: firstPalette,
        isLoading: false,
      }));
    } catch (error) {
      set({ isLoading: false });
      useWorkbenchStore
        .getState()
        .addLog("error", "Paleta", `Erro ao carregar paletas padrão: ${String(error)}`);
    }
  },

  selectPalette: async (palId, options) => {
    const shouldSyncActiveTab = options?.syncActiveTab !== false;
    const cachedPalette = get().loadedPalettes[palId];
    if (cachedPalette) {
      set({ activePaletteId: palId, activePalette: cachedPalette });
      if (shouldSyncActiveTab) syncPaletteWithActiveTab(palId);
      return;
    }

    const targetTabId = shouldSyncActiveTab ? useWorkbenchStore.getState().activeTabId : null;
    set({ isLoading: true });
    try {
      const palette = await palGet(palId);
      set((state) => ({
        loadedPalettes: {
          ...state.loadedPalettes,
          [palette.palId]: palette,
        },
        activePaletteId: palette.palId,
        activePalette: palette,
        isLoading: false,
      }));
      if (targetTabId !== null) useWorkbenchStore.getState().setTabPaletteId(targetTabId, palette.palId);
    } catch (error) {
      set({ isLoading: false });
      useWorkbenchStore
        .getState()
        .addLog("error", "Paleta", `Erro ao selecionar paleta #${palId}: ${String(error)}`);
    }
  },

  loadPaletteFile: async (path) => {
    set({ isLoading: true });
    try {
      const palette = await palLoadFile(path);
      const summaries = await palList();
      set((state) => ({
        palettes: summaries,
        loadedPalettes: {
          ...state.loadedPalettes,
          [palette.palId]: palette,
        },
        activePaletteId: palette.palId,
        activePalette: palette,
        isLoading: false,
      }));
      syncPaletteWithActiveTab(palette.palId);
      useWorkbenchStore
        .getState()
        .addLog("success", "Paleta", `Paleta "${palette.name}" carregada e ativada.`);
      return palette;
    } catch (error) {
      set({ isLoading: false });
      useWorkbenchStore
        .getState()
        .addLog("error", "Paleta", `Falha ao abrir paleta "${path}": ${String(error)}`);
      return null;
    }
  },

  loadPaletteFromMix: async (mixId, entryId) => {
    set({ isLoading: true });
    try {
      const palette = await palLoadFromMix(mixId, entryId);
      const summaries = await palList();
      set((state) => ({
        palettes: summaries,
        loadedPalettes: {
          ...state.loadedPalettes,
          [palette.palId]: palette,
        },
        activePaletteId: palette.palId,
        activePalette: palette,
        isLoading: false,
      }));
      syncPaletteWithActiveTab(palette.palId);
      useWorkbenchStore
        .getState()
        .addLog("success", "Paleta", `Paleta "${palette.name}" ativada a partir do MIX.`);
      return palette;
    } catch (error) {
      set({ isLoading: false });
      useWorkbenchStore
        .getState()
        .addLog("error", "Paleta", `Falha ao carregar paleta do MIX: ${String(error)}`);
      return null;
    }
  },

  setRemapColor: (rgb) => set({ remapColor: rgb }),

  setAutoPaletteEnabled: (enabled) => set({ autoPaletteEnabled: enabled }),

  refreshPalettes: async () => {
    try {
      const summaries = await palList();
      const currentActiveId = get().activePaletteId;
      const hasCurrentActive =
        currentActiveId !== null &&
        summaries.some((summary) => summary.palId === currentActiveId);

      if (hasCurrentActive || summaries.length === 0) {
        set({ palettes: summaries });
        return;
      }

      const firstPalette = await palGet(summaries[0].palId);
      set((state) => ({
        palettes: summaries,
        loadedPalettes: {
          ...state.loadedPalettes,
          [firstPalette.palId]: firstPalette,
        },
        activePaletteId: firstPalette.palId,
        activePalette: firstPalette,
      }));
    } catch (error) {
      useWorkbenchStore
        .getState()
        .addLog("error", "Paleta", `Erro ao atualizar lista de paletas: ${String(error)}`);
    }
  },

  applyAutoPalette: async (filename, width, height) => {
    if (!get().autoPaletteEnabled) return null;

    /** Captures target tab before async IPC so switching tabs mid-request cannot corrupt the new active tab. */
    const targetTabId = useWorkbenchStore.getState().activeTabId;

    try {
      const recommendedPalette = await palAutoSelect(filename, width, height);
      if (!recommendedPalette) return null;

      const workbenchState = useWorkbenchStore.getState();
      workbenchState.setTabPaletteId(targetTabId, recommendedPalette.palId);

      const isTargetStillActive = workbenchState.activeTabId === targetTabId;
      const previousPaletteId = get().activePaletteId;

      set((state) => ({
        loadedPalettes: {
          ...state.loadedPalettes,
          [recommendedPalette.palId]: recommendedPalette,
        },
        ...(isTargetStillActive
          ? {
              activePaletteId: recommendedPalette.palId,
              activePalette: recommendedPalette,
            }
          : {}),
      }));

      if (isTargetStillActive && previousPaletteId !== recommendedPalette.palId) {
        workbenchState.addLog(
          "info",
          "Auto-PAL",
          `Paleta "${recommendedPalette.name}" aplicada automaticamente para "${filename}".`,
        );
      }

      return recommendedPalette;
    } catch (error) {
      useWorkbenchStore
        .getState()
        .addLog("warning", "Auto-PAL", `Falha na seleção automática de paleta: ${String(error)}`);
      return null;
    }
  },
}));
