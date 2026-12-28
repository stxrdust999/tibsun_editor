import { useCallback, useEffect, useState } from "react";
import { Box, Columns2, FileCode2, FileImage, Home, Map, Package, Plus, X } from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ShpFamilyAlertModal } from "../../features/shp-studio/components/ShpFamilyAlertModal";
import { findUnmodifiedShpFamilySiblings } from "../../features/shp-studio/utils/shpFamilyGuard";
import { useTranslation } from "../../i18n";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { TabItem } from "../../types/ipc";
import { UnsavedChangesModal } from "./UnsavedChangesModal";

interface PendingCloseAlert {
  tabId: string;
  fileName: string;
  unmodifiedSiblings: string[];
}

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
 * Horizontal editor tab bar showing open studio documents, Dual Explorer, and the Welcome tab,
 * with dirty-state indicators, middle-click closing, and SHP animation-set close guards.
 */
export function TabBar() {
  const { t } = useTranslation();

  const tabs = useWorkbenchStore((state) => state.tabs);
  const activeTabId = useWorkbenchStore((state) => state.activeTabId);
  const pendingCloseTabRequestId = useWorkbenchStore((state) => state.pendingCloseTabRequestId);
  const setActiveTab = useWorkbenchStore((state) => state.setActiveTab);
  const openEmptyTab = useWorkbenchStore((state) => state.openEmptyTab);
  const clearPendingCloseTabRequest = useWorkbenchStore(
    (state) => state.clearPendingCloseTabRequest,
  );
  const saveTabById = useWorkbenchStore((state) => state.saveTabById);
  const closeTab = useWorkbenchStore((state) => state.closeTab);

  const [pendingCloseAlert, setPendingCloseAlert] = useState<PendingCloseAlert | null>(null);
  const [pendingUnsavedTab, setPendingUnsavedTab] = useState<TabItem | null>(null);
  const [isSavingTab, setIsSavingTab] = useState(false);

  /** Runs the SHP animation-family guard (when applicable) and closes the target tab. */
  const proceedToCloseTab = useCallback(
    async (tab: TabItem) => {
      if (tab.kind === "shp" && tab.shpId !== undefined) {
        const storeState = useWorkbenchStore.getState();
        const shpDocument = storeState.shpDocuments[tab.shpId];
        const fileName = shpDocument?.name ?? tab.title;
        const lowerName = fileName.toLowerCase();
        const wasModified =
          tab.dirty ||
          storeState.modifiedShpNames.some(
            (trackedName) => trackedName.toLowerCase() === lowerName,
          );

        if (wasModified) {
          try {
            const unmodifiedSiblings = await findUnmodifiedShpFamilySiblings({
              name: fileName,
              path: shpDocument?.path ?? null,
              mixId: tab.mixId,
              modifiedShpNames: storeState.modifiedShpNames,
            });
            if (unmodifiedSiblings.length > 0) {
              setPendingCloseAlert({
                tabId: tab.id,
                fileName,
                unmodifiedSiblings,
              });
              return;
            }
          } catch {
            // Falls through to closing the tab if sibling lookup fails unexpectedly.
          }
        }
      }

      await closeTab(tab.id);
    },
    [closeTab],
  );

  /** Prompts before closing dirty tabs, otherwise delegates directly to SHP guard and close. */
  const handleRequestCloseTab = useCallback(
    async (tab: TabItem) => {
      if (tab.dirty) {
        setPendingUnsavedTab(tab);
        return;
      }

      await proceedToCloseTab(tab);
    },
    [proceedToCloseTab],
  );

  /** Handles keyboard-triggered tab close requests (`Ctrl+W`) through the same confirmation modals. */
  useEffect(() => {
    if (!pendingCloseTabRequestId) return;
    const targetTab = useWorkbenchStore
      .getState()
      .tabs.find((tab) => tab.id === pendingCloseTabRequestId);
    clearPendingCloseTabRequest();
    if (targetTab) void handleRequestCloseTab(targetTab);
  }, [clearPendingCloseTabRequest, handleRequestCloseTab, pendingCloseTabRequestId]);

  /** Activates the pending tab if needed, invokes its save handler, and closes only on success. */
  const handleSaveAndClosePendingTab = async () => {
    if (!pendingUnsavedTab || isSavingTab) return;

    const targetTab = pendingUnsavedTab;
    setIsSavingTab(true);
    try {
      if (
        useWorkbenchStore.getState().activeTabId !== targetTab.id ||
        !useWorkbenchStore.getState().tabSaveHandlers[targetTab.id]
      ) {
        setActiveTab(targetTab.id);
        await waitForTabSaveHandler(targetTab.id);
      }

      const saved = await saveTabById(targetTab.id);
      setPendingUnsavedTab(null);
      if (saved) await proceedToCloseTab(targetTab);
    } finally {
      setIsSavingTab(false);
    }
  };

  /** Discards unsaved changes for the pending tab and proceeds to close it. */
  const handleDiscardAndClosePendingTab = async () => {
    if (!pendingUnsavedTab || isSavingTab) return;

    const targetTab = pendingUnsavedTab;
    setPendingUnsavedTab(null);
    await proceedToCloseTab(targetTab);
  };

  /** Resolves reactive localized titles for built-in shell tabs. */
  const resolveTabTitle = (tab: TabItem): string => {
    if (tab.kind === "welcome") return t("workbench.tabs.welcome");
    if (tab.kind === "mod-project") return t("workbench.tabs.modProject");
    return tab.title;
  };

  return (
    <>
      <header className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800/90 bg-zinc-950 select-none">
        {/* tabs list - section */}
        <div className="flex h-full min-w-0 flex-1 items-center overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const displayTitle = resolveTabTitle(tab);
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") setActiveTab(tab.id);
                }}
                onMouseDown={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    void handleRequestCloseTab(tab);
                  }
                }}
                className={`group relative flex h-full max-w-52 shrink-0 cursor-pointer items-center gap-2 border-r border-zinc-800/80 px-3 text-xs transition-colors ${
                  isActive
                    ? "bg-zinc-900 text-zinc-100"
                    : "bg-zinc-950 text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200"
                }`}
              >
                {isActive && (
                  <span className="absolute top-0 right-0 left-0 h-0.5 bg-amber-400" />
                )}

                {tab.kind === "welcome" ? (
                  <Home className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : tab.kind === "dual-explorer" ? (
                  <Columns2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : tab.kind === "mod-project" ? (
                  <Package className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : tab.kind === "ini" ? (
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : tab.kind === "vxl" ? (
                  <Box className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                ) : tab.kind === "tmp" ? (
                  <Map className="h-3.5 w-3.5 shrink-0 text-teal-400" />
                ) : (
                  <FileImage className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                )}

                <span className="truncate font-medium">{displayTitle}</span>

                {tab.dirty && (
                  <span
                    title={t("workbench.tabs.unsavedChangesTooltip")}
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                  />
                )}

                <button
                  type="button"
                  aria-label={t("workbench.tabs.closeTabAria", { title: displayTitle })}
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleRequestCloseTab(tab);
                  }}
                  className="ml-1 flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-500 opacity-70 transition-opacity hover:bg-zinc-700/80 hover:text-zinc-100 group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          {/* new empty tab button - action */}
          <TooltipProvider delay={200}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={t("workbench.tabs.newTabAria")}
                    onClick={openEmptyTab}
                    className="flex h-full w-9 shrink-0 items-center justify-center text-zinc-400 transition-colors hover:bg-zinc-900/70 hover:text-zinc-100"
                  />
                }
              >
                <Plus className="h-3.5 w-3.5" />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <span>{t("workbench.tabs.newTabTooltip")}</span>
                <Kbd>Ctrl+T</Kbd>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </header>

      {/* unsaved changes close guard - component */}
      <UnsavedChangesModal
        isOpen={pendingUnsavedTab !== null}
        title={t("workbench.tabs.unsavedTitle")}
        description={t("workbench.tabs.unsavedDescription")}
        itemNames={pendingUnsavedTab ? [resolveTabTitle(pendingUnsavedTab)] : []}
        confirmSaveLabel={t("common.save")}
        discardLabel={t("workbench.tabs.discardChanges")}
        isSaving={isSavingTab}
        onSave={() => void handleSaveAndClosePendingTab()}
        onDiscard={() => void handleDiscardAndClosePendingTab()}
        onCancel={() => {
          if (!isSavingTab) setPendingUnsavedTab(null);
        }}
      />

      {/* shp animation family close guard - component */}
      <ShpFamilyAlertModal
        isOpen={pendingCloseAlert !== null}
        actionVerb={t("workbench.tabs.familyAlertAction")}
        currentFileName={pendingCloseAlert?.fileName ?? ""}
        unmodifiedSiblings={pendingCloseAlert?.unmodifiedSiblings ?? []}
        onCancel={() => setPendingCloseAlert(null)}
        onConfirm={() => {
          const tabIdToClose = pendingCloseAlert?.tabId;
          setPendingCloseAlert(null);
          if (tabIdToClose) void closeTab(tabIdToClose);
        }}
      />
    </>
  );
}
