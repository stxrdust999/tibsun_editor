import { create } from "zustand";
import { tStatic } from "../i18n";
import { iniClose, shpClose, tmpClose, vxlClose } from "../services/tauri/commands";
import type {
  ActivitySection,
  IniInfoDto,
  IniSectionDto,
  ShpInfoDto,
  TabItem,
  TmpInfoDto,
  VxlInfoDto,
  VxlSectionMetaDto,
  WorkbenchLogEntry,
  WorkbenchLogLevel,
} from "../types/ipc";
import { useDiagnosticsStore } from "./useDiagnosticsStore";

const WELCOME_TAB_ID = "welcome";
const DUAL_EXPLORER_TAB_ID = "dual-explorer";
const MOD_PROJECT_TAB_ID = "mod-project";
const MAX_LOG_ENTRIES = 200;

interface WorkbenchState {
  tabs: TabItem[];
  activeTabId: string;
  activeSection: ActivitySection;
  sidebarVisible: boolean;
  sidebarWidth: number;
  bottomPanelOpen: boolean;
  quickOpenVisible: boolean;
  /** Cached SHP metadata indexed by `shpId` for instant access across tabs and studios. */
  shpDocuments: Record<number, ShpInfoDto>;
  /** Cached INI documents indexed by `iniId` for the CodeMirror editor and outline inspector. */
  iniDocuments: Record<number, IniInfoDto>;
  /** Cached VXL 3D voxel documents indexed by `vxlId` for the Voxel Studio and inspector. */
  vxlDocuments: Record<number, VxlInfoDto>;
  /** Cached TMP isometric terrain documents indexed by `tmpId` for the TMP Viewer. */
  tmpDocuments: Record<number, TmpInfoDto>;
  /** Filenames of SHP documents marked dirty during the current editing session. */
  modifiedShpNames: string[];
  /** Imperative save handlers registered by mounted studio editors, indexed by tab ID. */
  tabSaveHandlers: Record<string, () => Promise<boolean>>;
  logs: WorkbenchLogEntry[];
  openDualExplorerTab: () => void;
  openModProjectTab: () => void;
  openShpTab: (
    shpInfo: ShpInfoDto,
    source?: { mixId?: number; entryId?: number; initialDirty?: boolean },
  ) => void;
  updateShpInfo: (shpInfo: ShpInfoDto) => void;
  openIniTab: (
    iniInfo: IniInfoDto,
    source?: { mixId?: number; entryId?: number; initialDirty?: boolean },
  ) => void;
  updateIniDocument: (iniId: number, content: string, sections: IniSectionDto[]) => void;
  updateIniPath: (iniId: number, path: string, name?: string) => void;
  openVxlTab: (
    vxlInfo: VxlInfoDto,
    source?: { mixId?: number; entryId?: number; initialDirty?: boolean },
  ) => void;
  updateVxlDocument: (vxlInfo: VxlInfoDto) => void;
  updateVxlSectionMeta: (vxlId: number, sectionMeta: VxlSectionMetaDto) => void;
  openTmpTab: (
    tmpInfo: TmpInfoDto,
    source?: { mixId?: number; entryId?: number },
  ) => void;
  registerTabSaveHandler: (tabId: string, handler: () => Promise<boolean>) => void;
  unregisterTabSaveHandler: (tabId: string) => void;
  saveTabById: (tabId: string) => Promise<boolean>;
  closeTab: (tabId: string) => Promise<void>;
  setActiveTab: (tabId: string) => void;
  setTabDirty: (shpId: number, dirty: boolean) => void;
  setIniTabDirty: (iniId: number, dirty: boolean) => void;
  setVxlTabDirty: (vxlId: number, dirty: boolean) => void;
  setActiveSection: (section: ActivitySection) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  toggleBottomPanel: () => void;
  setBottomPanelOpen: (open: boolean) => void;
  setQuickOpenVisible: (visible: boolean) => void;
  addLog: (level: WorkbenchLogLevel, source: string, message: string) => void;
  clearLogs: () => void;
}

/** Formats the current local time as `HH:MM:SS` for bottom panel logs. */
function formatTimestamp(): string {
  return new Date().toLocaleTimeString("pt-BR", { hour12: false });
}

/**
 * Global workbench shell state managing editor tabs, SHP document metadata,
 * layout visibility, Quick Open modal, and diagnostic logs.
 */
export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  tabs: [
    {
      id: WELCOME_TAB_ID,
      title: tStatic("workbench.tabs.welcome"),
      kind: "welcome",
      dirty: false,
    },
  ],
  activeTabId: WELCOME_TAB_ID,
  activeSection: "explorer",
  sidebarVisible: true,
  sidebarWidth: 300,
  bottomPanelOpen: false,
  quickOpenVisible: false,
  shpDocuments: {},
  iniDocuments: {},
  vxlDocuments: {},
  tmpDocuments: {},
  modifiedShpNames: [],
  tabSaveHandlers: {},
  logs: [
    {
      id: "boot-0",
      timestamp: formatTimestamp(),
      level: "info",
      source: "Workbench",
      message: tStatic("workbench.store.bootLog"),
    },
  ],

  openDualExplorerTab: () => {
    const existingTab = get().tabs.find((tab) => tab.id === DUAL_EXPLORER_TAB_ID);
    if (existingTab) {
      set({ activeTabId: DUAL_EXPLORER_TAB_ID });
      return;
    }

    const dualExplorerTab: TabItem = {
      id: DUAL_EXPLORER_TAB_ID,
      title: "Dual Explorer",
      kind: "dual-explorer",
      dirty: false,
    };

    set((state) => ({
      tabs: [...state.tabs, dualExplorerTab],
      activeTabId: DUAL_EXPLORER_TAB_ID,
    }));
  },

  openModProjectTab: () => {
    const existingTab = get().tabs.find((tab) => tab.id === MOD_PROJECT_TAB_ID);
    if (existingTab) {
      set({ activeTabId: MOD_PROJECT_TAB_ID });
      return;
    }

    const modProjectTab: TabItem = {
      id: MOD_PROJECT_TAB_ID,
      title: tStatic("workbench.tabs.modProject"),
      kind: "mod-project",
      dirty: false,
    };

    set((state) => ({
      tabs: [...state.tabs, modProjectTab],
      activeTabId: MOD_PROJECT_TAB_ID,
    }));
  },

  openShpTab: (shpInfo, source) => {
    const tabId = `shp-${shpInfo.shpId}`;
    const existingTab = get().tabs.find((tab) => tab.id === tabId);

    set((state) => {
      const updatedDocuments = {
        ...state.shpDocuments,
        [shpInfo.shpId]: shpInfo,
      };

      if (existingTab) {
        return {
          activeTabId: tabId,
          shpDocuments: updatedDocuments,
        };
      }

      const initialDirty = source?.initialDirty ?? false;
      let nextModifiedShpNames = state.modifiedShpNames;

      if (initialDirty && shpInfo.name) {
        const lowerName = shpInfo.name.toLowerCase();
        const alreadyTracked = state.modifiedShpNames.some(
          (trackedName) => trackedName.toLowerCase() === lowerName,
        );
        if (!alreadyTracked) nextModifiedShpNames = [...state.modifiedShpNames, shpInfo.name];
      }

      const newTab: TabItem = {
        id: tabId,
        title: shpInfo.name,
        kind: "shp",
        shpId: shpInfo.shpId,
        mixId: source?.mixId,
        entryId: source?.entryId,
        dirty: initialDirty,
      };

      return {
        tabs: [...state.tabs, newTab],
        activeTabId: tabId,
        shpDocuments: updatedDocuments,
        modifiedShpNames: nextModifiedShpNames,
      };
    });
  },

  updateShpInfo: (shpInfo) => {
    set((state) => ({
      shpDocuments: {
        ...state.shpDocuments,
        [shpInfo.shpId]: shpInfo,
      },
      tabs: state.tabs.map((tab) =>
        tab.shpId === shpInfo.shpId ? { ...tab, title: shpInfo.name } : tab,
      ),
    }));
  },

  openIniTab: (iniInfo, source) => {
    const tabId = `ini-${iniInfo.iniId}`;
    const existingTab = get().tabs.find((tab) => tab.id === tabId);

    set((state) => {
      const updatedIniDocuments = {
        ...state.iniDocuments,
        [iniInfo.iniId]: iniInfo,
      };

      if (existingTab) {
        return {
          activeTabId: tabId,
          iniDocuments: updatedIniDocuments,
        };
      }

      const newTab: TabItem = {
        id: tabId,
        title: iniInfo.name,
        kind: "ini",
        iniId: iniInfo.iniId,
        mixId: source?.mixId,
        entryId: source?.entryId,
        dirty: source?.initialDirty ?? false,
      };

      return {
        tabs: [...state.tabs, newTab],
        activeTabId: tabId,
        iniDocuments: updatedIniDocuments,
      };
    });
  },

  updateIniDocument: (iniId, content, sections) => {
    set((state) => {
      const existingDocument = state.iniDocuments[iniId];
      if (!existingDocument) return state;

      return {
        iniDocuments: {
          ...state.iniDocuments,
          [iniId]: {
            ...existingDocument,
            content,
            sections,
          },
        },
        tabs: state.tabs.map((tab) => (tab.iniId === iniId ? { ...tab, dirty: true } : tab)),
      };
    });
  },

  updateIniPath: (iniId, path, name) => {
    set((state) => {
      const existingDocument = state.iniDocuments[iniId];
      if (!existingDocument) return state;

      const resolvedName = name ?? existingDocument.name;
      return {
        iniDocuments: {
          ...state.iniDocuments,
          [iniId]: {
            ...existingDocument,
            path,
            name: resolvedName,
          },
        },
        tabs: state.tabs.map((tab) =>
          tab.iniId === iniId ? { ...tab, title: resolvedName, dirty: false } : tab,
        ),
      };
    });
  },

  openVxlTab: (vxlInfo, source) => {
    const tabId = `vxl-${vxlInfo.vxlId}`;
    const existingTab = get().tabs.find((tab) => tab.id === tabId);

    set((state) => {
      const updatedVxlDocuments = {
        ...state.vxlDocuments,
        [vxlInfo.vxlId]: vxlInfo,
      };

      if (existingTab) {
        return {
          activeTabId: tabId,
          vxlDocuments: updatedVxlDocuments,
        };
      }

      const newTab: TabItem = {
        id: tabId,
        title: vxlInfo.name,
        kind: "vxl",
        vxlId: vxlInfo.vxlId,
        mixId: source?.mixId,
        entryId: source?.entryId,
        dirty: source?.initialDirty ?? false,
      };

      return {
        tabs: [...state.tabs, newTab],
        activeTabId: tabId,
        vxlDocuments: updatedVxlDocuments,
      };
    });
  },

  updateVxlDocument: (vxlInfo) => {
    set((state) => ({
      vxlDocuments: {
        ...state.vxlDocuments,
        [vxlInfo.vxlId]: vxlInfo,
      },
      tabs: state.tabs.map((tab) =>
        tab.vxlId === vxlInfo.vxlId ? { ...tab, title: vxlInfo.name } : tab,
      ),
    }));
  },

  updateVxlSectionMeta: (vxlId, sectionMeta) => {
    set((state) => {
      const existingDocument = state.vxlDocuments[vxlId];
      if (!existingDocument) return state;

      return {
        vxlDocuments: {
          ...state.vxlDocuments,
          [vxlId]: {
            ...existingDocument,
            sections: existingDocument.sections.map((section) =>
              section.index === sectionMeta.index ? sectionMeta : section,
            ),
          },
        },
      };
    });
  },

  openTmpTab: (tmpInfo, source) => {
    const tabId = `tmp-${tmpInfo.tmpId}`;
    const existingTab = get().tabs.find((tab) => tab.id === tabId);

    set((state) => {
      const updatedTmpDocuments = {
        ...state.tmpDocuments,
        [tmpInfo.tmpId]: tmpInfo,
      };

      if (existingTab) {
        return {
          activeTabId: tabId,
          tmpDocuments: updatedTmpDocuments,
        };
      }

      const newTab: TabItem = {
        id: tabId,
        title: tmpInfo.name,
        kind: "tmp",
        tmpId: tmpInfo.tmpId,
        mixId: source?.mixId,
        entryId: source?.entryId,
        dirty: false,
      };

      return {
        tabs: [...state.tabs, newTab],
        activeTabId: tabId,
        tmpDocuments: updatedTmpDocuments,
      };
    });
  },

  registerTabSaveHandler: (tabId, handler) => {
    set((state) => ({
      tabSaveHandlers: {
        ...state.tabSaveHandlers,
        [tabId]: handler,
      },
    }));
  },

  unregisterTabSaveHandler: (tabId) => {
    set((state) => {
      if (!(tabId in state.tabSaveHandlers)) return state;
      const nextTabSaveHandlers = { ...state.tabSaveHandlers };
      delete nextTabSaveHandlers[tabId];
      return { tabSaveHandlers: nextTabSaveHandlers };
    });
  },

  saveTabById: async (tabId) => {
    const saveHandler = get().tabSaveHandlers[tabId];
    if (!saveHandler) return false;
    return saveHandler();
  },

  closeTab: async (tabId) => {
    const targetTab = get().tabs.find((tab) => tab.id === tabId);
    if (!targetTab) return;

    if (targetTab.kind === "shp" && targetTab.shpId !== undefined) {
      try {
        await shpClose(targetTab.shpId);
      } catch (error) {
        get().addLog(
          "warning",
          "SHP",
          tStatic("workbench.store.closeShpWarning", {
            id: targetTab.shpId,
            error: String(error),
          }),
        );
      }
    }

    if (targetTab.kind === "ini" && targetTab.iniId !== undefined) {
      const closingDocument = get().iniDocuments[targetTab.iniId];
      if (closingDocument) useDiagnosticsStore.getState().clearForFile(closingDocument.name);

      try {
        await iniClose(targetTab.iniId);
      } catch (error) {
        get().addLog(
          "warning",
          "INI",
          tStatic("workbench.store.closeIniWarning", {
            id: targetTab.iniId,
            error: String(error),
          }),
        );
      }
    }

    if (targetTab.kind === "vxl" && targetTab.vxlId !== undefined) {
      try {
        await vxlClose(targetTab.vxlId);
      } catch (error) {
        get().addLog(
          "warning",
          "VXL",
          tStatic("workbench.store.closeVxlWarning", {
            id: targetTab.vxlId,
            error: String(error),
          }),
        );
      }
    }

    if (targetTab.kind === "tmp" && targetTab.tmpId !== undefined) {
      try {
        await tmpClose(targetTab.tmpId);
      } catch (error) {
        get().addLog(
          "warning",
          "TMP",
          tStatic("workbench.store.closeTmpWarning", {
            id: targetTab.tmpId,
            error: String(error),
          }),
        );
      }
    }

    set((state) => {
      const remainingTabs = state.tabs.filter((tab) => tab.id !== tabId);
      const nextShpDocuments = { ...state.shpDocuments };
      const nextIniDocuments = { ...state.iniDocuments };
      const nextVxlDocuments = { ...state.vxlDocuments };
      const nextTmpDocuments = { ...state.tmpDocuments };
      const nextTabSaveHandlers = { ...state.tabSaveHandlers };
      if (targetTab.shpId !== undefined) delete nextShpDocuments[targetTab.shpId];
      if (targetTab.iniId !== undefined) delete nextIniDocuments[targetTab.iniId];
      if (targetTab.vxlId !== undefined) delete nextVxlDocuments[targetTab.vxlId];
      if (targetTab.tmpId !== undefined) delete nextTmpDocuments[targetTab.tmpId];
      delete nextTabSaveHandlers[tabId];

      if (remainingTabs.length === 0) {
        return {
          tabs: [
            {
              id: WELCOME_TAB_ID,
              title: tStatic("workbench.tabs.welcome"),
              kind: "welcome",
              dirty: false,
            },
          ],
          activeTabId: WELCOME_TAB_ID,
          shpDocuments: nextShpDocuments,
          iniDocuments: nextIniDocuments,
          vxlDocuments: nextVxlDocuments,
          tmpDocuments: nextTmpDocuments,
          tabSaveHandlers: nextTabSaveHandlers,
        };
      }

      const closedIndex = state.tabs.findIndex((tab) => tab.id === tabId);
      const nextActiveTabId =
        state.activeTabId === tabId
          ? remainingTabs[Math.max(0, closedIndex - 1)].id
          : state.activeTabId;

      return {
        tabs: remainingTabs,
        activeTabId: nextActiveTabId,
        shpDocuments: nextShpDocuments,
        iniDocuments: nextIniDocuments,
        vxlDocuments: nextVxlDocuments,
        tmpDocuments: nextTmpDocuments,
        tabSaveHandlers: nextTabSaveHandlers,
      };
    });
  },

  setActiveTab: (tabId) => set({ activeTabId: tabId }),

  setTabDirty: (shpId, dirty) => {
    set((state) => {
      const shpDocument = state.shpDocuments[shpId];
      let nextModifiedShpNames = state.modifiedShpNames;

      if (dirty && shpDocument?.name) {
        const lowerName = shpDocument.name.toLowerCase();
        const alreadyTracked = state.modifiedShpNames.some(
          (trackedName) => trackedName.toLowerCase() === lowerName,
        );
        if (!alreadyTracked) nextModifiedShpNames = [...state.modifiedShpNames, shpDocument.name];
      }

      return {
        tabs: state.tabs.map((tab) => (tab.shpId === shpId ? { ...tab, dirty } : tab)),
        modifiedShpNames: nextModifiedShpNames,
      };
    });
  },

  setIniTabDirty: (iniId, dirty) => {
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.iniId === iniId ? { ...tab, dirty } : tab)),
    }));
  },

  setVxlTabDirty: (vxlId, dirty) => {
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.vxlId === vxlId ? { ...tab, dirty } : tab)),
    }));
  },

  setActiveSection: (section) => set({ activeSection: section }),

  toggleSidebar: () => set((state) => ({ sidebarVisible: !state.sidebarVisible })),

  setSidebarWidth: (width) => {
    const clampedWidth = Math.max(220, Math.min(560, width));
    set({ sidebarWidth: clampedWidth });
  },

  toggleBottomPanel: () => set((state) => ({ bottomPanelOpen: !state.bottomPanelOpen })),

  setBottomPanelOpen: (open) => set({ bottomPanelOpen: open }),

  setQuickOpenVisible: (visible) => set({ quickOpenVisible: visible }),

  addLog: (level, source, message) => {
    const entry: WorkbenchLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: formatTimestamp(),
      level,
      source,
      message,
    };

    set((state) => ({
      logs: [...state.logs.slice(-(MAX_LOG_ENTRIES - 1)), entry],
    }));
  },

  clearLogs: () => set({ logs: [] }),
}));
