import { create } from "zustand";
import {
  toggleFilterSelection,
  type ExplorerSortDirection,
  type ExplorerSortField,
  type ExplorerSortState,
  type MixFilterKind,
} from "../features/mix-explorer/utils/mixHelpers";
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

/** Target pane identifier inside the Dual Explorer tab. */
export type DualPaneId = "left" | "right";

/** Monotonically sequenced assignment binding a MIX archive to a Dual Explorer pane. */
export interface DualPaneMixAssignment {
  mixId: number;
  seq: number;
}

/** Asset descriptor previewed in the sidebar while Dual Explorer is active. */
export type DualPreviewAsset =
  | {
      source: "mix";
      kind: "shp" | "vxl";
      mixId: number;
      entryId: number;
      name: string;
      size: number;
    }
  | {
      source: "file";
      kind: "shp" | "vxl";
      path: string;
      name: string;
      size: number;
    };

const EXPLORER_FILTERS_STORAGE_KEY = "tibsun_explorer_filters_v1";

const VALID_MIX_FILTER_KINDS: readonly MixFilterKind[] = [
  "all",
  "shp",
  "pal",
  "ini",
  "mix",
  "vxl-hva",
  "tmp",
];

const VALID_SORT_FIELDS: readonly ExplorerSortField[] = ["name", "size", "kind"];

const VALID_SORT_DIRECTIONS: readonly ExplorerSortDirection[] = ["asc", "desc"];

const DEFAULT_SORT_STATE: ExplorerSortState = {
  field: "name",
  direction: "asc",
};

interface PersistedExplorerFilters {
  sidebarFilters: MixFilterKind[];
  dualPaneFilters: Record<DualPaneId, MixFilterKind[]>;
  dualPaneSorts: Record<DualPaneId, ExplorerSortState>;
}

const DEFAULT_PERSISTED_FILTERS: PersistedExplorerFilters = {
  sidebarFilters: [],
  dualPaneFilters: { left: [], right: [] },
  dualPaneSorts: {
    left: { ...DEFAULT_SORT_STATE },
    right: { ...DEFAULT_SORT_STATE },
  },
};

/**
 * Normalizes a persisted filter value into a deduplicated `MixFilterKind[]`.
 * Supports legacy single-string entries (`"shp"` -> `["shp"]`, `"all"` -> `[]`).
 */
function parseMixFilterList(value: unknown): MixFilterKind[] {
  if (typeof value === "string") {
    if (value === "all") return [];
    const matched = VALID_MIX_FILTER_KINDS.find((kind) => kind === value);
    return matched ? [matched] : [];
  }

  if (!Array.isArray(value)) return [];

  const result: MixFilterKind[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item === "all") continue;
    const matched = VALID_MIX_FILTER_KINDS.find((kind) => kind === item);
    if (matched && !result.includes(matched)) result.push(matched);
  }
  return result;
}

/** Validates a raw persisted sort state against known fields and directions. */
function parseSortState(value: unknown): ExplorerSortState {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SORT_STATE };
  const record = value as Record<string, unknown>;
  const field =
    VALID_SORT_FIELDS.find((candidate) => candidate === record.field) ?? DEFAULT_SORT_STATE.field;
  const direction =
    VALID_SORT_DIRECTIONS.find((candidate) => candidate === record.direction) ??
    DEFAULT_SORT_STATE.direction;
  return { field, direction };
}

/** Loads persisted sidebar filters, Dual Explorer filters, and pane sort preferences from `localStorage`. */
function loadPersistedFilters(): PersistedExplorerFilters {
  try {
    if (typeof window === "undefined" || !window.localStorage) return DEFAULT_PERSISTED_FILTERS;
    const raw = window.localStorage.getItem(EXPLORER_FILTERS_STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED_FILTERS;

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_PERSISTED_FILTERS;

    const record = parsed as Record<string, unknown>;
    const dualFiltersRecord =
      typeof record.dualPaneFilters === "object" && record.dualPaneFilters !== null
        ? (record.dualPaneFilters as Record<string, unknown>)
        : null;
    const dualSortsRecord =
      typeof record.dualPaneSorts === "object" && record.dualPaneSorts !== null
        ? (record.dualPaneSorts as Record<string, unknown>)
        : null;

    /** Falls back to legacy `sidebarFilter` key when migrating from single-select persistence. */
    const rawSidebar =
      record.sidebarFilters !== undefined ? record.sidebarFilters : record.sidebarFilter;

    return {
      sidebarFilters: parseMixFilterList(rawSidebar),
      dualPaneFilters: {
        left: parseMixFilterList(dualFiltersRecord?.left),
        right: parseMixFilterList(dualFiltersRecord?.right),
      },
      dualPaneSorts: {
        left: parseSortState(dualSortsRecord?.left),
        right: parseSortState(dualSortsRecord?.right),
      },
    };
  } catch {
    return DEFAULT_PERSISTED_FILTERS;
  }
}

/** Persists sidebar filters, Dual Explorer filters, and pane sort preferences to `localStorage`. */
function savePersistedFilters(filters: PersistedExplorerFilters): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(EXPLORER_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

const initialPersistedFilters = loadPersistedFilters();

let dualAssignmentSeq = 1;

interface MixState {
  /** All open MIX archives (both root and nested) indexed by `mixId`. */
  archives: Record<number, MixInfoDto>;
  /** Ordered list of root MIX archive IDs opened directly from disk. */
  rootMixIds: number[];
  /** Active navigation stack where index `0` is a root MIX and subsequent items are nested MIXs. */
  navigationStack: MixBreadcrumbItem[];
  selectedEntry: SelectedMixEntry | null;
  isLoading: boolean;
  /** Active destination pane in the Dual Explorer when clicking MIX archives in the sidebar. */
  focusedDualPane: DualPaneId;
  /** Latest MIX archive assignment per Dual Explorer pane. */
  dualPaneAssignments: Record<DualPaneId, DualPaneMixAssignment | null>;
  /** Asset currently previewed in the sidebar during Dual Explorer mode. */
  dualPreviewAsset: DualPreviewAsset | null;
  /** Persisted file-type filter chips active in the sidebar MIX Explorer (empty means all). */
  sidebarFilters: MixFilterKind[];
  /** Persisted file-type filter chips per Dual Explorer pane (empty means all). */
  dualPaneFilters: Record<DualPaneId, MixFilterKind[]>;
  /** Persisted sort column and direction per Dual Explorer pane. */
  dualPaneSorts: Record<DualPaneId, ExplorerSortState>;
  openMixFile: (path: string) => Promise<MixInfoDto | null>;
  openNestedMix: (parentMixId: number, entryId: number) => Promise<MixInfoDto | null>;
  navigateToStackIndex: (stackIndex: number) => void;
  focusRootMix: (mixId: number) => void;
  selectEntry: (mixId: number, entryId: number) => void;
  refreshMixFromDto: (mixInfo: MixInfoDto) => void;
  setFocusedDualPane: (pane: DualPaneId) => void;
  assignMixToFocusedPane: (mixId: number) => void;
  assignMixToPane: (pane: DualPaneId, mixId: number) => void;
  setDualPreviewAsset: (asset: DualPreviewAsset | null) => void;
  toggleSidebarFilter: (chip: MixFilterKind) => void;
  toggleDualPaneFilter: (pane: DualPaneId, chip: MixFilterKind) => void;
  toggleDualPaneSort: (pane: DualPaneId, field: ExplorerSortField) => void;
  closeMix: (mixId: number) => Promise<void>;
}

/**
 * Global MIX explorer store managing loaded archives, nested breadcrumb navigation,
 * active entry selection, and Dual Explorer pane assignments.
 */
export const useMixStore = create<MixState>((set, get) => ({
  archives: {},
  rootMixIds: [],
  navigationStack: [],
  selectedEntry: null,
  isLoading: false,
  focusedDualPane: "left",
  dualPaneAssignments: { left: null, right: null },
  dualPreviewAsset: null,
  sidebarFilters: initialPersistedFilters.sidebarFilters,
  dualPaneFilters: initialPersistedFilters.dualPaneFilters,
  dualPaneSorts: initialPersistedFilters.dualPaneSorts,

  openMixFile: async (path) => {
    const normalizedPath = path.toLowerCase();
    const { rootMixIds, archives, focusRootMix } = get();
    const existingRootId = rootMixIds.find(
      (mixId) => archives[mixId]?.path?.toLowerCase() === normalizedPath,
    );

    if (existingRootId !== undefined) {
      focusRootMix(existingRootId);
      return archives[existingRootId] ?? null;
    }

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

  refreshMixFromDto: (mixInfo) => {
    set((state) => ({
      archives: {
        ...state.archives,
        [mixInfo.mixId]: mixInfo,
      },
      navigationStack: state.navigationStack.map((item) =>
        item.mixId === mixInfo.mixId ? { ...item, name: mixInfo.name } : item,
      ),
    }));
  },

  setFocusedDualPane: (pane) => set({ focusedDualPane: pane }),

  assignMixToFocusedPane: (mixId) => {
    const targetPane = get().focusedDualPane;
    get().assignMixToPane(targetPane, mixId);
  },

  assignMixToPane: (pane, mixId) => {
    const assignment: DualPaneMixAssignment = { mixId, seq: dualAssignmentSeq++ };
    set((state) => ({
      dualPaneAssignments: {
        ...state.dualPaneAssignments,
        [pane]: assignment,
      },
    }));
  },

  setDualPreviewAsset: (asset) => set({ dualPreviewAsset: asset }),

  toggleSidebarFilter: (chip) => {
    const nextSidebarFilters = toggleFilterSelection(get().sidebarFilters, chip);
    set({ sidebarFilters: nextSidebarFilters });
    savePersistedFilters({
      sidebarFilters: nextSidebarFilters,
      dualPaneFilters: get().dualPaneFilters,
      dualPaneSorts: get().dualPaneSorts,
    });
  },

  toggleDualPaneFilter: (pane, chip) => {
    const nextDualPaneFilters: Record<DualPaneId, MixFilterKind[]> = {
      ...get().dualPaneFilters,
      [pane]: toggleFilterSelection(get().dualPaneFilters[pane], chip),
    };
    set({ dualPaneFilters: nextDualPaneFilters });
    savePersistedFilters({
      sidebarFilters: get().sidebarFilters,
      dualPaneFilters: nextDualPaneFilters,
      dualPaneSorts: get().dualPaneSorts,
    });
  },

  toggleDualPaneSort: (pane, field) => {
    const currentSort = get().dualPaneSorts[pane];
    const nextSort: ExplorerSortState =
      currentSort.field === field
        ? { field, direction: currentSort.direction === "asc" ? "desc" : "asc" }
        : { field, direction: "asc" };
    const nextDualPaneSorts: Record<DualPaneId, ExplorerSortState> = {
      ...get().dualPaneSorts,
      [pane]: nextSort,
    };
    set({ dualPaneSorts: nextDualPaneSorts });
    savePersistedFilters({
      sidebarFilters: get().sidebarFilters,
      dualPaneFilters: get().dualPaneFilters,
      dualPaneSorts: nextDualPaneSorts,
    });
  },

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

      const nextDualPaneAssignments: Record<DualPaneId, DualPaneMixAssignment | null> = {
        left:
          state.dualPaneAssignments.left?.mixId === mixId ? null : state.dualPaneAssignments.left,
        right:
          state.dualPaneAssignments.right?.mixId === mixId ? null : state.dualPaneAssignments.right,
      };

      const nextDualPreviewAsset =
        state.dualPreviewAsset?.source === "mix" && state.dualPreviewAsset.mixId === mixId
          ? null
          : state.dualPreviewAsset;

      return {
        archives: nextArchives,
        rootMixIds: nextRootMixIds,
        navigationStack: nextStack,
        selectedEntry:
          state.selectedEntry?.mixId === mixId ? null : state.selectedEntry,
        dualPaneAssignments: nextDualPaneAssignments,
        dualPreviewAsset: nextDualPreviewAsset,
      };
    });
  },
}));
