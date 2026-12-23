import { create } from "zustand";
import { palGet, palList, palLoadFile, palLoadFromMix } from "../services/tauri/commands";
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

interface PaletteState {
  palettes: PaletteSummaryDto[];
  loadedPalettes: Record<number, PaletteDto>;
  activePaletteId: number | null;
  activePalette: PaletteDto | null;
  remapColor: RgbTuple | null;
  isLoading: boolean;
  loadDefaultPalettes: () => Promise<void>;
  selectPalette: (palId: number) => Promise<void>;
  loadPaletteFile: (path: string) => Promise<PaletteDto | null>;
  loadPaletteFromMix: (mixId: number, entryId: number) => Promise<PaletteDto | null>;
  setRemapColor: (rgb: RgbTuple | null) => void;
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

  selectPalette: async (palId) => {
    const cachedPalette = get().loadedPalettes[palId];
    if (cachedPalette) {
      set({ activePaletteId: palId, activePalette: cachedPalette });
      return;
    }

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
}));
