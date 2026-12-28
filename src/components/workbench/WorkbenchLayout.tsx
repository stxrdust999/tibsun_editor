import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { IniEditor } from "../../features/ini-editor/IniEditor";
import { DualExplorerView } from "../../features/mix-explorer/components/DualExplorerView";
import { MixExplorer } from "../../features/mix-explorer/MixExplorer";
import { ModProjectView } from "../../features/mod-project/ModProjectView";
import { SettingsModal } from "../../features/settings/SettingsModal";
import { useSettingsStore } from "../../features/settings/useSettingsStore";
import { ShpStudio } from "../../features/shp-studio/ShpStudio";
import { TmpViewer } from "../../features/tmp-viewer/TmpViewer";
import { VxlStudio } from "../../features/vxl-studio/VxlStudio";
import { useTranslation } from "../../i18n";
import { useGameStore } from "../../stores/useGameStore";
import { useModProjectStore } from "../../stores/useModProjectStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { TabItem } from "../../types/ipc";
import { ActivityBar } from "./ActivityBar";
import { BottomPanel } from "./BottomPanel";
import { QuickOpenModal } from "./QuickOpenModal";
import { StatusBar } from "./StatusBar";
import { TabBar } from "./TabBar";
import { UnsavedChangesModal } from "./UnsavedChangesModal";
import { WelcomeView } from "./WelcomeView";
import { WorkbenchBreadcrumbBar } from "./WorkbenchBreadcrumbBar";

/** Waits up to `maxFrames` animation frames for a newly activated studio to register its save handler. */
async function waitForTabSaveHandler(tabId: string, maxFrames = 20): Promise<boolean> {
  for (let frame = 0; frame < maxFrames; frame += 1) {
    if (useWorkbenchStore.getState().tabSaveHandlers[tabId]) return true;
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });
  }
  return Boolean(useWorkbenchStore.getState().tabSaveHandlers[tabId]);
}

/**
 * Root 4-zone IDE workbench shell composing the Activity Bar, resizable MIX Explorer sidebar,
 * central tabbed workspace (hosting `ShpStudio` with its coupled right-side Contextual Inspector
 * or `WelcomeView`), collapsible bottom diagnostics panel, Status Bar, and `Ctrl+P` Quick Open modal.
 */
export function WorkbenchLayout() {
  const { t } = useTranslation();

  const tabs = useWorkbenchStore((state) => state.tabs);
  const activeTabId = useWorkbenchStore((state) => state.activeTabId);
  const sidebarVisible = useWorkbenchStore((state) => state.sidebarVisible);
  const sidebarWidth = useWorkbenchStore((state) => state.sidebarWidth);
  const bottomPanelOpen = useWorkbenchStore((state) => state.bottomPanelOpen);
  const setSidebarWidth = useWorkbenchStore((state) => state.setSidebarWidth);
  const toggleSidebar = useWorkbenchStore((state) => state.toggleSidebar);
  const toggleBottomPanel = useWorkbenchStore((state) => state.toggleBottomPanel);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);
  const openEmptyTab = useWorkbenchStore((state) => state.openEmptyTab);
  const reopenLastClosedTab = useWorkbenchStore((state) => state.reopenLastClosedTab);
  const requestCloseTab = useWorkbenchStore((state) => state.requestCloseTab);

  const loadDefaultPalettes = usePaletteStore((state) => state.loadDefaultPalettes);
  const detectInstalls = useGameStore((state) => state.detectInstalls);
  const setGameDirectory = useGameStore((state) => state.setGameDirectory);
  const refreshModProjectStatus = useModProjectStore((state) => state.refreshStatus);
  const attachModProjectListeners = useModProjectStore((state) => state.attachEventListeners);
  const isResizingRef = useRef(false);
  const [showExitConfirmModal, setShowExitConfirmModal] = useState(false);
  const [isSavingBeforeExit, setIsSavingBeforeExit] = useState(false);

  /** Loads default palettes, detects local TS installs, and hydrates any open mod project on startup. */
  useEffect(() => {
    const initializeWorkbench = async () => {
      await loadDefaultPalettes();
      const installs = await detectInstalls();
      if (!useGameStore.getState().gameDir && installs.length === 1) {
        await setGameDirectory(installs[0].path);
      }
      await refreshModProjectStatus();
    };

    void initializeWorkbench();
  }, [loadDefaultPalettes, detectInstalls, setGameDirectory, refreshModProjectStatus]);

  /** Subscribes to backend mod-project watcher and auto-build Tauri events. */
  useEffect(() => {
    let cleanup: (() => void) | null = null;
    let disposed = false;

    void attachModProjectListeners().then((unlisten) => {
      if (disposed) unlisten();
      else cleanup = unlisten;
    });

    return () => {
      disposed = true;
      if (cleanup) cleanup();
    };
  }, [attachModProjectListeners]);

  /** Intercepts desktop window close requests when any open tab has unsaved changes. */
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;

    let unlisten: (() => void) | null = null;
    let disposed = false;

    void getCurrentWindow()
      .onCloseRequested((event) => {
        const currentDirtyTabs = useWorkbenchStore.getState().tabs.filter((tab) => tab.dirty);
        if (currentDirtyTabs.length === 0) return;

        event.preventDefault();
        setShowExitConfirmModal(true);
      })
      .then((stopListening) => {
        if (disposed) stopListening();
        else unlisten = stopListening;
      });

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  /** Registers global IDE keyboard shortcuts (`Ctrl+P`, `Ctrl+B`, `Ctrl+J`, `Ctrl+,`, `Ctrl+W`, `Ctrl+T`, `Ctrl+Shift+T`). */
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;

      if (event.key === ",") {
        event.preventDefault();
        useSettingsStore.getState().openSettingsModal();
        return;
      }

      const lowerKey = event.key.toLowerCase();
      if (lowerKey === "w" && !event.shiftKey) {
        event.preventDefault();
        requestCloseTab(useWorkbenchStore.getState().activeTabId);
        return;
      }

      if (lowerKey === "t" && event.shiftKey) {
        event.preventDefault();
        void reopenLastClosedTab();
        return;
      }

      if (lowerKey === "t" && !event.shiftKey) {
        event.preventDefault();
        openEmptyTab();
        return;
      }

      if (lowerKey === "p") {
        event.preventDefault();
        setQuickOpenVisible(true);
        return;
      }

      if (lowerKey === "b") {
        event.preventDefault();
        toggleSidebar();
        return;
      }

      if (lowerKey === "j") {
        event.preventDefault();
        toggleBottomPanel();
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [
    openEmptyTab,
    reopenLastClosedTab,
    requestCloseTab,
    setQuickOpenVisible,
    toggleBottomPanel,
    toggleSidebar,
  ]);

  /** Tracks horizontal pointer movement while dragging the sidebar resize divider. */
  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      if (!isResizingRef.current) return;
      const activityBarEl = document.querySelector<HTMLElement>("[data-activity-bar]");
      const activityBarWidth = activityBarEl ? activityBarEl.getBoundingClientRect().width : 48;
      setSidebarWidth(event.clientX - activityBarWidth);
    };

    const handleMouseUp = () => {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      document.body.style.cursor = "";
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [setSidebarWidth]);

  const dirtyTabs = tabs.filter((tab) => tab.dirty);

  /** Saves every dirty tab sequentially (activating unmounted studios first) and exits only if all succeed. */
  const handleSaveAllAndExit = async () => {
    if (isSavingBeforeExit) return;

    setIsSavingBeforeExit(true);
    try {
      const dirtyTabsToSave = useWorkbenchStore.getState().tabs.filter((tab) => tab.dirty);
      for (const dirtyTab of dirtyTabsToSave) {
        if (!useWorkbenchStore.getState().tabSaveHandlers[dirtyTab.id]) {
          useWorkbenchStore.getState().setActiveTab(dirtyTab.id);
          await waitForTabSaveHandler(dirtyTab.id);
        }

        const saved = await useWorkbenchStore.getState().saveTabById(dirtyTab.id);
        if (!saved) {
          setShowExitConfirmModal(false);
          return;
        }
      }

      setShowExitConfirmModal(false);
      await getCurrentWindow().destroy();
    } finally {
      setIsSavingBeforeExit(false);
    }
  };

  /** Discards all unsaved changes and immediately terminates the desktop window. */
  const handleDiscardAllAndExit = async () => {
    if (isSavingBeforeExit) return;
    setShowExitConfirmModal(false);
    await getCurrentWindow().destroy();
  };

  const handleStartSidebarResize = () => {
    isResizingRef.current = true;
    document.body.style.cursor = "col-resize";
  };

  /** Renders the studio, Dual Explorer, Mod Project, or Welcome viewport for a single open tab. */
  const renderTabViewport = (tab: TabItem) => {
    if (tab.kind === "dual-explorer") return <DualExplorerView />;
    if (tab.kind === "mod-project") return <ModProjectView />;
    if (tab.kind === "shp" && tab.shpId !== undefined) return <ShpStudio shpId={tab.shpId} />;
    if (tab.kind === "ini" && tab.iniId !== undefined) return <IniEditor iniId={tab.iniId} />;
    if (tab.kind === "vxl" && tab.vxlId !== undefined) return <VxlStudio vxlId={tab.vxlId} />;
    if (tab.kind === "tmp" && tab.tmpId !== undefined) return <TmpViewer tmpId={tab.tmpId} />;
    return <WelcomeView />;
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      {/* main horizontal body - section */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* zone 1: activity bar - component */}
        <ActivityBar />

        {/* zone 2: resizable mix explorer sidebar - section */}
        {sidebarVisible && (
          <>
            <aside
              style={{ width: `${sidebarWidth}px` }}
              className="flex h-full shrink-0 flex-col overflow-hidden border-r border-zinc-800/90 bg-zinc-950"
            >
              <MixExplorer />
            </aside>

            {/* sidebar resize handle - action */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("workbench.layout.resizeExplorerAria")}
              onMouseDown={handleStartSidebarResize}
              className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-amber-500/60"
            />
          </>
        )}

        {/* zone 3 & 4: central workspace + coupled shp inspector + bottom panel - section */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-zinc-900">
          {/* tab bar - component */}
          <TabBar />

          {/* slim breadcrumb bar - component */}
          <WorkbenchBreadcrumbBar />

          {/* active studio viewport & resizable bottom panel - section */}
          <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
            <ResizablePanel id="workbench-main" defaultSize="72%" minSize="30%">
              <main className="h-full w-full overflow-hidden">
                {tabs.map((tab) => (
                  <div
                    key={tab.id}
                    className={tab.id === activeTabId ? "h-full w-full overflow-hidden" : "hidden"}
                  >
                    {renderTabViewport(tab)}
                  </div>
                ))}
              </main>
            </ResizablePanel>

            {bottomPanelOpen && (
              <>
                <ResizableHandle withHandle />

                <ResizablePanel
                  id="workbench-bottom"
                  defaultSize="28%"
                  minSize="12%"
                  maxSize="70%"
                >
                  <BottomPanel />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        </div>
      </div>

      {/* status bar - component */}
      <StatusBar />

      {/* quick open modal - component */}
      <QuickOpenModal />

      {/* global settings modal - component */}
      <SettingsModal />

      {/* unsaved changes exit guard - component */}
      <UnsavedChangesModal
        isOpen={showExitConfirmModal}
        title={t("workbench.layout.exitTitle")}
        description={t("workbench.layout.exitDescription")}
        itemNames={dirtyTabs.map((tab) => tab.title)}
        confirmSaveLabel={t("workbench.layout.saveAllAndExit")}
        discardLabel={t("workbench.layout.discardAndExit")}
        isSaving={isSavingBeforeExit}
        onSave={() => void handleSaveAllAndExit()}
        onDiscard={() => void handleDiscardAllAndExit()}
        onCancel={() => {
          if (!isSavingBeforeExit) setShowExitConfirmModal(false);
        }}
      />
    </div>
  );
}
