import { create } from "zustand";
import { mixClose, mixOpen, mixOpenNested } from "../services/tauri/commands";
import type { MixInfoDto } from "../types/ipc";
import { useWorkbenchStore } from "./useWorkbenchStore";

/** Breadcrumb segment representing a MIX archive along a nested navigation path. */
export interface MixBreadcrumbItem {
  mixId: number;
  name: string;
}

/** Currently selected entry inside an open MIX archive. */
export interface SelectedMixEntry {
  mixId: number;
  entryId: number;
}

interface MixState {
  /** All open MIX archives (both root and nested) indexed by `mixId`. */
  archives: Record<number, MixInfoDto>;
  /** Ordered list of root MIX archive IDs opened directly from disk. */
  rootMixIds: number[];
  /** Active navigation stack where index `0` is a root MIX and subsequent items are nested MIXs. */
  navigationStack: MixBreadcrumbItem[];
  selectedEntry: SelectedMixEntry | null;
  isLoading: boolean;
  openMixFile: (path: string) => Promise<MixInfoDto | null>;
  openNestedMix: (parentMixId: number, entryId: number) => Promise<MixInfoDto | null>;
  navigateToStackIndex: (stackIndex: number) => void;
  focusRootMix: (mixId: number) => void;
  selectEntry: (mixId: number, entryId: number) => void;
  closeMix: (mixId: number) => Promise<void>;
}

/**
 * Global MIX explorer store managing loaded archives, nested breadcrumb navigation,
 * and active entry selection.
 */
export const useMixStore = create<MixState>((set, get) => ({
  archives: {},
  rootMixIds: [],
  navigationStack: [],
  selectedEntry: null,
  isLoading: false,

  openMixFile: async (path) => {
    set({ isLoading: true });
    try {
      const mixInfo = await mixOpen(path);
      set((state) => ({
        archives: {
          ...state.archives,
          [mixInfo.mixId]: mixInfo,
        },
        rootMixIds: state.rootMixIds.includes(mixInfo.mixId)
          ? state.rootMixIds
          : [...state.rootMixIds, mixInfo.mixId],
        navigationStack: [{ mixId: mixInfo.mixId, name: mixInfo.name }],
        selectedEntry: null,
        isLoading: false,
      }));
      useWorkbenchStore
        .getState()
        .addLog(
          "success",
          "MIX",
          `Arquivo "${mixInfo.name}" aberto (${mixInfo.entries.length} entradas).`,
        );
      return mixInfo;
    } catch (error) {
      set({ isLoading: false });
      useWorkbenchStore
        .getState()
        .addLog("error", "MIX", `Falha ao abrir "${path}": ${String(error)}`);
      return null;
    }
  },

  openNestedMix: async (parentMixId, entryId) => {
    set({ isLoading: true });
    try {
      const nestedMix = await mixOpenNested(parentMixId, entryId);
      set((state) => {
        const parentIndex = state.navigationStack.findIndex(
          (item) => item.mixId === parentMixId,
        );
        const parentArchive = state.archives[parentMixId];

        /** Rebuilds the stack up to the parent MIX before pushing the nested child. */
        const baseStack =
          parentIndex >= 0
            ? state.navigationStack.slice(0, parentIndex + 1)
            : parentArchive
              ? [{ mixId: parentArchive.mixId, name: parentArchive.name }]
              : [];

        return {
          archives: {
            ...state.archives,
            [nestedMix.mixId]: nestedMix,
          },
          navigationStack: [...baseStack, { mixId: nestedMix.mixId, name: nestedMix.name }],
          selectedEntry: null,
          isLoading: false,
        };
      });
      useWorkbenchStore
        .getState()
        .addLog(
          "info",
          "MIX",
          `MIX aninhado "${nestedMix.name}" aberto (${nestedMix.entries.length} entradas).`,
        );
      return nestedMix;
    } catch (error) {
      set({ isLoading: false });
      useWorkbenchStore
        .getState()
        .addLog("error", "MIX", `Falha ao abrir MIX aninhado: ${String(error)}`);
      return null;
    }
  },

  navigateToStackIndex: (stackIndex) => {
    set((state) => {
      if (stackIndex < 0 || stackIndex >= state.navigationStack.length) return state;
      return {
        navigationStack: state.navigationStack.slice(0, stackIndex + 1),
        selectedEntry: null,
      };
    });
  },

  focusRootMix: (mixId) => {
    const archive = get().archives[mixId];
    if (!archive) return;
    set({
      navigationStack: [{ mixId: archive.mixId, name: archive.name }],
      selectedEntry: null,
    });
  },

  selectEntry: (mixId, entryId) => set({ selectedEntry: { mixId, entryId } }),

  closeMix: async (mixId) => {
    try {
      await mixClose(mixId);
    } catch (error) {
      useWorkbenchStore
        .getState()
        .addLog("warning", "MIX", `Erro ao fechar MIX #${mixId}: ${String(error)}`);
    }

    set((state) => {
      const nextArchives = { ...state.archives };
      delete nextArchives[mixId];

      const nextRootMixIds = state.rootMixIds.filter((id) => id !== mixId);
      const removedIndexInStack = state.navigationStack.findIndex(
        (item) => item.mixId === mixId,
      );

      let nextStack = state.navigationStack;
      if (removedIndexInStack === 0) {
        const fallbackRootId = nextRootMixIds[0];
        const fallbackArchive = fallbackRootId !== undefined ? nextArchives[fallbackRootId] : null;
        nextStack = fallbackArchive
          ? [{ mixId: fallbackArchive.mixId, name: fallbackArchive.name }]
          : [];
      } else if (removedIndexInStack > 0)
        nextStack = state.navigationStack.slice(0, removedIndexInStack);

      return {
        archives: nextArchives,
        rootMixIds: nextRootMixIds,
        navigationStack: nextStack,
        selectedEntry:
          state.selectedEntry?.mixId === mixId ? null : state.selectedEntry,
      };
    });
  },
}));
