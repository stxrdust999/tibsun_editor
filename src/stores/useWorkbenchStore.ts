import { create } from "zustand";
import { shpClose } from "../services/tauri/commands";
import type {
  ActivitySection,
  ShpInfoDto,
  TabItem,
  WorkbenchLogEntry,
  WorkbenchLogLevel,
} from "../types/ipc";

const WELCOME_TAB_ID = "welcome";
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
  logs: WorkbenchLogEntry[];
  openShpTab: (
    shpInfo: ShpInfoDto,
    source?: { mixId?: number; entryId?: number },
  ) => void;
  updateShpInfo: (shpInfo: ShpInfoDto) => void;
  closeTab: (tabId: string) => Promise<void>;
  setActiveTab: (tabId: string) => void;
  setTabDirty: (shpId: number, dirty: boolean) => void;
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
      title: "Início",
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
  logs: [
    {
      id: "boot-0",
      timestamp: formatTimestamp(),
      level: "info",
      source: "Workbench",
      message: "TibSun Editor inicializado. Use Ctrl+P para busca rápida ou abra um arquivo .mix/.shp.",
    },
  ],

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

      const newTab: TabItem = {
        id: tabId,
        title: shpInfo.name,
        kind: "shp",
        shpId: shpInfo.shpId,
        mixId: source?.mixId,
        entryId: source?.entryId,
        dirty: false,
      };

      return {
        tabs: [...state.tabs, newTab],
        activeTabId: tabId,
        shpDocuments: updatedDocuments,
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
          `Não foi possível liberar o SHP #${targetTab.shpId}: ${String(error)}`,
        );
      }
    }

    set((state) => {
      const remainingTabs = state.tabs.filter((tab) => tab.id !== tabId);
      const nextDocuments = { ...state.shpDocuments };
      if (targetTab.shpId !== undefined) delete nextDocuments[targetTab.shpId];

      if (remainingTabs.length === 0) {
        return {
          tabs: [
            {
              id: WELCOME_TAB_ID,
              title: "Início",
              kind: "welcome",
              dirty: false,
            },
          ],
          activeTabId: WELCOME_TAB_ID,
          shpDocuments: nextDocuments,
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
        shpDocuments: nextDocuments,
      };
    });
  },

  setActiveTab: (tabId) => set({ activeTabId: tabId }),

  setTabDirty: (shpId, dirty) => {
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.shpId === shpId ? { ...tab, dirty } : tab)),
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
