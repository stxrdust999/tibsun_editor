import { useEffect, useRef } from "react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { IniEditor } from "../../features/ini-editor/IniEditor";
import { DualExplorerView } from "../../features/mix-explorer/components/DualExplorerView";
import { MixExplorer } from "../../features/mix-explorer/MixExplorer";
import { ModProjectView } from "../../features/mod-project/ModProjectView";
import { ShpStudio } from "../../features/shp-studio/ShpStudio";
import { TmpViewer } from "../../features/tmp-viewer/TmpViewer";
import { VxlStudio } from "../../features/vxl-studio/VxlStudio";
import { useGameStore } from "../../stores/useGameStore";
import { useModProjectStore } from "../../stores/useModProjectStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import { ActivityBar } from "./ActivityBar";
import { BottomPanel } from "./BottomPanel";
import { QuickOpenModal } from "./QuickOpenModal";
import { StatusBar } from "./StatusBar";
import { TabBar } from "./TabBar";
import { WelcomeView } from "./WelcomeView";
import { WorkbenchBreadcrumbBar } from "./WorkbenchBreadcrumbBar";

/**
 * Root 4-zone IDE workbench shell composing the Activity Bar, resizable MIX Explorer sidebar,
 * central tabbed workspace (hosting `ShpStudio` with its coupled right-side Contextual Inspector
 * or `WelcomeView`), collapsible bottom diagnostics panel, Status Bar, and `Ctrl+P` Quick Open modal.
 */
export function WorkbenchLayout() {
  const tabs = useWorkbenchStore((state) => state.tabs);
  const activeTabId = useWorkbenchStore((state) => state.activeTabId);
  const sidebarVisible = useWorkbenchStore((state) => state.sidebarVisible);
  const sidebarWidth = useWorkbenchStore((state) => state.sidebarWidth);
  const bottomPanelOpen = useWorkbenchStore((state) => state.bottomPanelOpen);
  const setSidebarWidth = useWorkbenchStore((state) => state.setSidebarWidth);
  const toggleSidebar = useWorkbenchStore((state) => state.toggleSidebar);
  const toggleBottomPanel = useWorkbenchStore((state) => state.toggleBottomPanel);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);

  const loadDefaultPalettes = usePaletteStore((state) => state.loadDefaultPalettes);
  const detectInstalls = useGameStore((state) => state.detectInstalls);
  const setGameDirectory = useGameStore((state) => state.setGameDirectory);
  const refreshModProjectStatus = useModProjectStore((state) => state.refreshStatus);
  const attachModProjectListeners = useModProjectStore((state) => state.attachEventListeners);
  const isResizingRef = useRef(false);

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

  /** Registers global IDE keyboard shortcuts (`Ctrl+P`, `Ctrl+B`, `Ctrl+J`). */
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;

      const lowerKey = event.key.toLowerCase();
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
  }, [setQuickOpenVisible, toggleSidebar, toggleBottomPanel]);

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

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];

  const handleStartSidebarResize = () => {
    isResizingRef.current = true;
    document.body.style.cursor = "col-resize";
  };

  /** Renders the currently active studio, Dual Explorer, or Welcome viewport. */
  const renderActiveViewport = () => {
    if (activeTab && activeTab.kind === "dual-explorer") return <DualExplorerView />;
    if (activeTab && activeTab.kind === "mod-project") return <ModProjectView />;
    if (activeTab && activeTab.kind === "shp" && activeTab.shpId !== undefined)
      return <ShpStudio key={`shp-${activeTab.shpId}`} shpId={activeTab.shpId} />;
    if (activeTab && activeTab.kind === "ini" && activeTab.iniId !== undefined)
      return <IniEditor key={`ini-${activeTab.iniId}`} iniId={activeTab.iniId} />;
    if (activeTab && activeTab.kind === "vxl" && activeTab.vxlId !== undefined)
      return <VxlStudio key={`vxl-${activeTab.vxlId}`} vxlId={activeTab.vxlId} />;
    if (activeTab && activeTab.kind === "tmp" && activeTab.tmpId !== undefined)
      return <TmpViewer key={`tmp-${activeTab.tmpId}`} tmpId={activeTab.tmpId} />;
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
              aria-label="Redimensionar MIX Explorer"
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
          {bottomPanelOpen ? (
            <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
              <ResizablePanel defaultSize="72%" minSize="30%">
                <main className="h-full w-full overflow-hidden">{renderActiveViewport()}</main>
              </ResizablePanel>

              <ResizableHandle withHandle />

              <ResizablePanel defaultSize="28%" minSize="12%" maxSize="70%">
                <BottomPanel />
              </ResizablePanel>
            </ResizablePanelGroup>
          ) : (
            <main className="min-h-0 flex-1 overflow-hidden">{renderActiveViewport()}</main>
          )}
        </div>
      </div>

      {/* status bar - component */}
      <StatusBar />

      {/* quick open modal - component */}
      <QuickOpenModal />
    </div>
  );
}
