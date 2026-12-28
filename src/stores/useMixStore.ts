import { create } from "zustand";
import { tStatic } from "../i18n";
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

/** Active sidebar tab identifier when Dual Explorer mode is open. */
export type DualSidebarTab = "mix" | "preview";

/** Monotonically sequenced assignment binding a MIX archive to a Dual Explorer pane. */
export interface DualPaneMixAssignment {
  mixId: number;
  seq: number;
}

/** Clipboard payload shared between Explorer panes for copy and paste operations. */
export type ExplorerClipboardPayload =
  | {
      source: "windows-files";
      sourceDir: string;
      files: { name: string; path: string }[];
    }
  | {
      source: "mix";
      mixId: number;
      entries: { entryId: number; name: string }[];
    };

/** Persisted favorite folder or MIX archive pinned by the user in the Explorer sidebar. */
export interface FavoriteFolderItem {
  id: string;
  path: string;
  label: string;
  kind: "folder" | "mix";
}

/** Persisted user-defined quick shortcut pointing to a host folder or MIX archive. */
export interface QuickShortcutItem {
  id: string;
  path: string;
  label: string;
  kind: "folder" | "mix";
}

/** Monotonically sequenced assignment binding a host folder path to a Dual Explorer pane. */
export interface DualPaneFolderAssignment {
  path: string;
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

/** Zoom mode persisted across SHP preview selections in Dual Explorer. */
export type ShpPreviewScaleMode = "auto" | number;

/** Canvas background style persisted across SHP preview selections in Dual Explorer. */
export type ShpPreviewBackgroundMode = "temperate" | "checker" | "black";

const EXPLORER_FILTERS_STORAGE_KEY = "tibsun_explorer_filters_v1";
const EXPLORER_FAVORITES_STORAGE_KEY = "tibsun_explorer_favorites_v1";
const EXPLORER_QUICK_SHORTCUTS_STORAGE_KEY = "tibsun_explorer_quick_shortcuts_v1";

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

/**
 * Strips trailing path separators while preserving drive roots (`C:\`) and POSIX root (`/`).
 */
function normalizeExplorerPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (/^[\\/]+$/.test(trimmed)) return "/";
  if (/^[a-zA-Z]:[\\/]*$/.test(trimmed)) return `${trimmed.slice(0, 2)}\\`;
  return trimmed.replace(/[\\/]+$/, "");
}

/** Produces a separator- and case-insensitive key for deduplicating persisted paths. */
function toComparablePathKey(rawPath: string): string {
  return normalizeExplorerPath(rawPath).replace(/\\/g, "/").toLowerCase();
}

/** Derives a human-readable fallback label from the last segment of a filesystem path. */
function derivePathLabel(rawPath: string): string {
  const normalized = normalizeExplorerPath(rawPath);
  if (!normalized || normalized === "/" || /^[a-zA-Z]:\\$/.test(normalized)) return normalized;
  const segments = normalized.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] ?? normalized;
}

/** Resolves whether a path refers to a `.mix` archive or a regular folder when `kind` is omitted. */
function resolvePathKind(path: string, explicitKind?: "folder" | "mix"): "folder" | "mix" {
  if (explicitKind) return explicitKind;
  return path.toLowerCase().endsWith(".mix") ? "mix" : "folder";
}

/** Generates a unique identifier for persisted Explorer items. */
function createExplorerItemId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Moves an element within an immutable array copy when both indices are valid and distinct. */
function reorderList<ItemType>(items: ItemType[], fromIndex: number, toIndex: number): ItemType[] {
  if (
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length ||
    fromIndex === toIndex
  )
    return items;

  const reordered = [...items];
  const [movedItem] = reordered.splice(fromIndex, 1);
  if (movedItem === undefined) return items;
  reordered.splice(toIndex, 0, movedItem);
  return reordered;
}

/** Parses and validates persisted favorite or quick-shortcut records from raw JSON. */
function parsePersistedPathItems(
  rawValue: unknown,
  deduplicateByPath: boolean,
  idPrefix: string,
): FavoriteFolderItem[] {
  if (!Array.isArray(rawValue)) return [];

  const parsedItems: FavoriteFolderItem[] = [];
  const seenPathKeys = new Set<string>();

  for (const candidate of rawValue) {
    if (typeof candidate !== "object" || candidate === null) continue;
    const record = candidate as Record<string, unknown>;
    if (typeof record.path !== "string") continue;

    const normalizedPath = normalizeExplorerPath(record.path);
    if (!normalizedPath) continue;

    const pathKey = toComparablePathKey(normalizedPath);
    if (deduplicateByPath && seenPathKeys.has(pathKey)) continue;
    seenPathKeys.add(pathKey);

    const kind: "folder" | "mix" =
      record.kind === "mix" || record.kind === "folder"
        ? record.kind
        : resolvePathKind(normalizedPath);
    const label =
      typeof record.label === "string" && record.label.trim().length > 0
        ? record.label.trim()
        : derivePathLabel(normalizedPath);
    const id =
      typeof record.id === "string" && record.id.trim().length > 0
        ? record.id.trim()
        : createExplorerItemId(idPrefix);

    parsedItems.push({ id, path: normalizedPath, label, kind });
  }

  return parsedItems;
}

/** Loads persisted favorite folders and MIX archives from `localStorage`. */
function loadPersistedFavorites(): FavoriteFolderItem[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(EXPLORER_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    return parsePersistedPathItems(JSON.parse(raw), true, "fav");
  } catch {
    return [];
  }
}

/** Persists favorite folders and MIX archives to `localStorage`. */
function savePersistedFavorites(favorites: FavoriteFolderItem[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(EXPLORER_FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

/** Loads persisted quick shortcuts from `localStorage`. */
function loadPersistedQuickShortcuts(): QuickShortcutItem[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(EXPLORER_QUICK_SHORTCUTS_STORAGE_KEY);
    if (!raw) return [];
    return parsePersistedPathItems(JSON.parse(raw), false, "shortcut");
  } catch {
    return [];
  }
}

/** Persists quick shortcuts to `localStorage`. */
function savePersistedQuickShortcuts(shortcuts: QuickShortcutItem[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(EXPLORER_QUICK_SHORTCUTS_STORAGE_KEY, JSON.stringify(shortcuts));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

const initialPersistedFilters = loadPersistedFilters();
const initialFavoriteFolders = loadPersistedFavorites();
const initialQuickShortcuts = loadPersistedQuickShortcuts();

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
  /** Latest host folder assignment per Dual Explorer pane routed from sidebar favorites or shortcuts. */
  dualPaneFolderAssignments: Record<DualPaneId, DualPaneFolderAssignment | null>;
  /** Volatile clipboard payload shared across Explorer panes. */
  explorerClipboard: ExplorerClipboardPayload | null;
  /** Persisted favorite folders and MIX archives pinned in the Explorer sidebar. */
  favoriteFolders: FavoriteFolderItem[];
  /** Persisted custom quick shortcuts configured by the user. */
  quickShortcuts: QuickShortcutItem[];
  /** Asset currently previewed in the sidebar during Dual Explorer mode. */
  dualPreviewAsset: DualPreviewAsset | null;
  /** Pin state per Dual Explorer pane preventing automatic sidebar assignment overwrites. */
  pinnedDualPanes: Record<DualPaneId, boolean>;
  /** Pinned Dual Explorer sidebar tab preventing automatic switches between MIX / Folder and Preview. */
  pinnedDualSidebarTab: DualSidebarTab | null;
  /** Monotonic revision counter bumped after in-place MIX replacements to refresh active previews. */
  dualPreviewRevision: number;
  /** Persisted sidebar list scroll offset indexed by `mixId`. */
  sidebarScrollByMixId: Record<number, number>;
  /** Persisted zoom mode for the SHP sidebar preview pane. */
  shpPreviewScaleMode: ShpPreviewScaleMode;
  /** Persisted background style for the SHP sidebar preview pane. */
  shpPreviewBackgroundMode: ShpPreviewBackgroundMode;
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
  assignFolderToFocusedPane: (path: string) => void;
  setExplorerClipboard: (payload: ExplorerClipboardPayload | null) => void;
  clearExplorerClipboard: () => void;
  toggleFavoritePath: (path: string, kind?: "folder" | "mix", label?: string) => void;
  addFavoritePath: (path: string, kind?: "folder" | "mix", label?: string) => void;
  removeFavoritePath: (path: string) => void;
  renameFavoritePath: (path: string, label: string) => void;
  reorderFavoriteFolders: (fromIndex: number, toIndex: number) => void;
  addQuickShortcut: (shortcut: { path: string; label: string; kind: "folder" | "mix" }) => void;
  removeQuickShortcut: (id: string) => void;
  updateQuickShortcut: (
    id: string,
    patch: Partial<Pick<QuickShortcutItem, "label" | "path" | "kind">>,
  ) => void;
  reorderQuickShortcuts: (fromIndex: number, toIndex: number) => void;
  setDualPreviewAsset: (asset: DualPreviewAsset | null) => void;
  toggleDualPanePin: (pane: DualPaneId) => void;
  toggleDualSidebarTabPin: (tab: DualSidebarTab) => void;
  setPinnedDualSidebarTab: (tab: DualSidebarTab | null) => void;
  bumpDualPreviewRevision: () => void;
  setSidebarScrollForMix: (mixId: number, scrollTop: number) => void;
  setShpPreviewScaleMode: (mode: ShpPreviewScaleMode) => void;
  setShpPreviewBackgroundMode: (mode: ShpPreviewBackgroundMode) => void;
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
  dualPaneFolderAssignments: { left: null, right: null },
  explorerClipboard: null,
  favoriteFolders: initialFavoriteFolders,
  quickShortcuts: initialQuickShortcuts,
  dualPreviewAsset: null,
  pinnedDualPanes: { left: false, right: false },
  pinnedDualSidebarTab: null,
  dualPreviewRevision: 0,
  sidebarScrollByMixId: {},
  shpPreviewScaleMode: "auto",
  shpPreviewBackgroundMode: "temperate",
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
    const { focusedDualPane, pinnedDualPanes, assignMixToPane } = get();
    if (!pinnedDualPanes[focusedDualPane]) {
      assignMixToPane(focusedDualPane, mixId);
      return;
    }

    const oppositePane: DualPaneId = focusedDualPane === "left" ? "right" : "left";
    if (!pinnedDualPanes[oppositePane]) {
      assignMixToPane(oppositePane, mixId);
      return;
    }

    useWorkbenchStore
      .getState()
      .addLog("warning", "MIX", tStatic("mixExplorer.logs.bothDualPanesPinned"));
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

  assignFolderToFocusedPane: (path) => {
    const normalizedPath = normalizeExplorerPath(path);
    if (!normalizedPath) return;

    const { focusedDualPane, pinnedDualPanes } = get();
    let targetPane: DualPaneId = focusedDualPane;

    if (pinnedDualPanes[focusedDualPane]) {
      const oppositePane: DualPaneId = focusedDualPane === "left" ? "right" : "left";
      if (!pinnedDualPanes[oppositePane]) targetPane = oppositePane;
      else {
        useWorkbenchStore
          .getState()
          .addLog("warning", "MIX", tStatic("mixExplorer.logs.bothDualPanesPinned"));
        return;
      }
    }

    const assignment: DualPaneFolderAssignment = {
      path: normalizedPath,
      seq: dualAssignmentSeq++,
    };
    set((state) => ({
      dualPaneFolderAssignments: {
        ...state.dualPaneFolderAssignments,
        [targetPane]: assignment,
      },
    }));
  },

  setExplorerClipboard: (payload) => set({ explorerClipboard: payload }),

  clearExplorerClipboard: () => set({ explorerClipboard: null }),

  toggleFavoritePath: (path, kind, label) => {
    const normalizedPath = normalizeExplorerPath(path);
    if (!normalizedPath) return;

    const targetKey = toComparablePathKey(normalizedPath);
    const exists = get().favoriteFolders.some(
      (favorite) => toComparablePathKey(favorite.path) === targetKey,
    );

    if (exists) get().removeFavoritePath(normalizedPath);
    else get().addFavoritePath(normalizedPath, kind, label);
  },

  addFavoritePath: (path, kind, label) => {
    const normalizedPath = normalizeExplorerPath(path);
    if (!normalizedPath) return;

    const targetKey = toComparablePathKey(normalizedPath);
    const currentFavorites = get().favoriteFolders;
    if (currentFavorites.some((favorite) => toComparablePathKey(favorite.path) === targetKey))
      return;

    const resolvedLabel = label?.trim() || derivePathLabel(normalizedPath);
    const nextFavorites: FavoriteFolderItem[] = [
      ...currentFavorites,
      {
        id: createExplorerItemId("fav"),
        path: normalizedPath,
        label: resolvedLabel,
        kind: resolvePathKind(normalizedPath, kind),
      },
    ];
    set({ favoriteFolders: nextFavorites });
    savePersistedFavorites(nextFavorites);
  },

  removeFavoritePath: (path) => {
    const targetKey = toComparablePathKey(path);
    if (!targetKey) return;

    const currentFavorites = get().favoriteFolders;
    const nextFavorites = currentFavorites.filter(
      (favorite) => toComparablePathKey(favorite.path) !== targetKey,
    );
    if (nextFavorites.length === currentFavorites.length) return;

    set({ favoriteFolders: nextFavorites });
    savePersistedFavorites(nextFavorites);
  },

  renameFavoritePath: (path, label) => {
    const targetKey = toComparablePathKey(path);
    const trimmedLabel = label.trim();
    if (!targetKey || !trimmedLabel) return;

    const nextFavorites = get().favoriteFolders.map((favorite) =>
      toComparablePathKey(favorite.path) === targetKey
        ? { ...favorite, label: trimmedLabel }
        : favorite,
    );
    set({ favoriteFolders: nextFavorites });
    savePersistedFavorites(nextFavorites);
  },

  reorderFavoriteFolders: (fromIndex, toIndex) => {
    const currentFavorites = get().favoriteFolders;
    const nextFavorites = reorderList(currentFavorites, fromIndex, toIndex);
    if (nextFavorites === currentFavorites) return;

    set({ favoriteFolders: nextFavorites });
    savePersistedFavorites(nextFavorites);
  },

  addQuickShortcut: (shortcut) => {
    const normalizedPath = normalizeExplorerPath(shortcut.path);
    if (!normalizedPath) return;

    const resolvedLabel = shortcut.label.trim() || derivePathLabel(normalizedPath);
    const nextShortcuts: QuickShortcutItem[] = [
      ...get().quickShortcuts,
      {
        id: createExplorerItemId("shortcut"),
        path: normalizedPath,
        label: resolvedLabel,
        kind: shortcut.kind,
      },
    ];
    set({ quickShortcuts: nextShortcuts });
    savePersistedQuickShortcuts(nextShortcuts);
  },

  removeQuickShortcut: (id) => {
    const currentShortcuts = get().quickShortcuts;
    const nextShortcuts = currentShortcuts.filter((shortcut) => shortcut.id !== id);
    if (nextShortcuts.length === currentShortcuts.length) return;

    set({ quickShortcuts: nextShortcuts });
    savePersistedQuickShortcuts(nextShortcuts);
  },

  updateQuickShortcut: (id, patch) => {
    const currentShortcuts = get().quickShortcuts;
    let hasChanged = false;

    const nextShortcuts = currentShortcuts.map((shortcut) => {
      if (shortcut.id !== id) return shortcut;

      const nextPath =
        patch.path !== undefined ? normalizeExplorerPath(patch.path) : shortcut.path;
      const resolvedPath = nextPath || shortcut.path;
      const nextLabel =
        patch.label !== undefined
          ? patch.label.trim() || derivePathLabel(resolvedPath)
          : shortcut.label;
      const nextKind = patch.kind ?? shortcut.kind;

      hasChanged = true;
      return {
        ...shortcut,
        path: resolvedPath,
        label: nextLabel,
        kind: nextKind,
      };
    });

    if (!hasChanged) return;
    set({ quickShortcuts: nextShortcuts });
    savePersistedQuickShortcuts(nextShortcuts);
  },

  reorderQuickShortcuts: (fromIndex, toIndex) => {
    const currentShortcuts = get().quickShortcuts;
    const nextShortcuts = reorderList(currentShortcuts, fromIndex, toIndex);
    if (nextShortcuts === currentShortcuts) return;

    set({ quickShortcuts: nextShortcuts });
    savePersistedQuickShortcuts(nextShortcuts);
  },

  setDualPreviewAsset: (asset) => {
    /** Keeps the last previewed asset visible when the Preview tab is pinned and selection clears. */
    if (get().pinnedDualSidebarTab === "preview" && asset === null) return;
    set({ dualPreviewAsset: asset });
  },

  toggleDualPanePin: (pane) =>
    set((state) => ({
      pinnedDualPanes: {
        ...state.pinnedDualPanes,
        [pane]: !state.pinnedDualPanes[pane],
      },
    })),

  toggleDualSidebarTabPin: (tab) =>
    set((state) => ({
      pinnedDualSidebarTab: state.pinnedDualSidebarTab === tab ? null : tab,
    })),

  setPinnedDualSidebarTab: (tab) => set({ pinnedDualSidebarTab: tab }),

  bumpDualPreviewRevision: () =>
    set((state) => ({
      dualPreviewRevision: state.dualPreviewRevision + 1,
    })),

  setSidebarScrollForMix: (mixId, scrollTop) =>
    set((state) => ({
      sidebarScrollByMixId: {
        ...state.sidebarScrollByMixId,
        [mixId]: scrollTop,
      },
    })),

  setShpPreviewScaleMode: (mode) => set({ shpPreviewScaleMode: mode }),

  setShpPreviewBackgroundMode: (mode) => set({ shpPreviewBackgroundMode: mode }),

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

      const nextExplorerClipboard =
        state.explorerClipboard?.source === "mix" && state.explorerClipboard.mixId === mixId
          ? null
          : state.explorerClipboard;

      const nextSidebarScrollByMixId = { ...state.sidebarScrollByMixId };
      delete nextSidebarScrollByMixId[mixId];

      return {
        archives: nextArchives,
        rootMixIds: nextRootMixIds,
        navigationStack: nextStack,
        selectedEntry:
          state.selectedEntry?.mixId === mixId ? null : state.selectedEntry,
        dualPaneAssignments: nextDualPaneAssignments,
        dualPreviewAsset: nextDualPreviewAsset,
        explorerClipboard: nextExplorerClipboard,
        sidebarScrollByMixId: nextSidebarScrollByMixId,
      };
    });
  },
}));
