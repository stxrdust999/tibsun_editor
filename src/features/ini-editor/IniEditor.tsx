import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "../../i18n";
import {
  iniSave,
  iniSaveToMix,
  iniUpdateContent,
  iniValidate,
  saveFileDialog,
  vfsOpenAssetAsShp,
  vfsOpenAssetAsVxl,
} from "../../services/tauri/commands";
import { useDiagnosticsStore } from "../../stores/useDiagnosticsStore";
import { useMixStore } from "../../stores/useMixStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { IniSectionDto } from "../../types/ipc";
import { IniCodeMirror } from "./components/IniCodeMirror";
import type { IniJumpRequest } from "./components/IniCodeMirror";
import { IniOutlineInspector } from "./components/IniOutlineInspector";
import { IniToolbar } from "./components/IniToolbar";

/** Props for the main INI Editor view. */
export interface IniEditorProps {
  iniId: number;
}

/** Debounce delay in milliseconds before syncing edits and re-validating an INI document. */
const VALIDATE_DEBOUNCE_MS = 600;

/** Extracts the basename from a Windows or POSIX file path. */
function extractFileName(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

/**
 * Full-featured Tiberian Sun INI Editor combining CodeMirror 6, live cross-file validation,
 * `Ctrl+Click` Go-to-Asset / Go-to-Section navigation, and the 4th-zone Section Outline Inspector.
 */
export function IniEditor({ iniId }: IniEditorProps) {
  const { t } = useTranslation();
  const iniDocument = useWorkbenchStore((state) => state.iniDocuments[iniId]);
  const isDirty = useWorkbenchStore(
    (state) => state.tabs.find((tab) => tab.iniId === iniId)?.dirty ?? false,
  );
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const updateIniDocument = useWorkbenchStore((state) => state.updateIniDocument);
  const updateIniPath = useWorkbenchStore((state) => state.updateIniPath);
  const setIniTabDirty = useWorkbenchStore((state) => state.setIniTabDirty);
  const registerTabSaveHandler = useWorkbenchStore((state) => state.registerTabSaveHandler);
  const unregisterTabSaveHandler = useWorkbenchStore((state) => state.unregisterTabSaveHandler);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const allDiagnostics = useDiagnosticsStore((state) => state.diagnostics);
  const isValidating = useDiagnosticsStore((state) => state.isValidating);
  const pendingJumpTarget = useDiagnosticsStore((state) => state.pendingJumpTarget);
  const setIsValidating = useDiagnosticsStore((state) => state.setIsValidating);
  const setDiagnostics = useDiagnosticsStore((state) => state.setDiagnostics);
  const clearJumpTarget = useDiagnosticsStore((state) => state.clearJumpTarget);

  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const [localContent, setLocalContent] = useState(iniDocument?.content ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [jumpRequest, setJumpRequest] = useState<IniJumpRequest | null>(null);

  const localContentRef = useRef(localContent);
  localContentRef.current = localContent;

  const hasUnsyncedEditRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const jumpTokenRef = useRef(0);

  /** Syncs local editor text when switching to a different `iniId`. */
  useEffect(() => {
    setLocalContent(iniDocument?.content ?? "");
    hasUnsyncedEditRef.current = false;
  }, [iniId]);

  /** Filters global diagnostics down to entries belonging to the active INI file. */
  const fileDiagnostics = useMemo(() => {
    if (!iniDocument) return [];
    const normalizedName = iniDocument.name.toLowerCase();
    return allDiagnostics.filter((entry) => entry.file.toLowerCase() === normalizedName);
  }, [allDiagnostics, iniDocument]);

  const { errorCount, warningCount } = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const diagnostic of fileDiagnostics) {
      if (diagnostic.severity === "error") errors += 1;
      else if (diagnostic.severity === "warning") warnings += 1;
    }
    return { errorCount: errors, warningCount: warnings };
  }, [fileDiagnostics]);

  const requestEditorJump = useCallback((line: number): void => {
    jumpTokenRef.current += 1;
    setJumpRequest({ line, token: jumpTokenRef.current });
  }, []);

  /** Pushes pending local edits to Rust and updates the parsed section outline in the store. */
  const syncContentWithBackend = useCallback(async (): Promise<void> => {
    if (!hasUnsyncedEditRef.current) return;
    const latestContent = localContentRef.current;
    const updatedSections = await iniUpdateContent(iniId, latestContent);
    hasUnsyncedEditRef.current = false;
    updateIniDocument(iniId, latestContent, updatedSections);
  }, [iniId, updateIniDocument]);

  /** Runs cross-file validation (VFS references + Frame Budget) and stores diagnostics for this file. */
  const runValidation = useCallback(async (): Promise<void> => {
    const currentDoc = useWorkbenchStore.getState().iniDocuments[iniId];
    if (!currentDoc) return;

    setIsValidating(true);
    try {
      await syncContentWithBackend();
      const diagnostics = await iniValidate(iniId);
      setDiagnostics(currentDoc.name, diagnostics);
    } catch (error) {
      addLog("error", "INI", t("iniEditor.logs.validateFailed", { name: currentDoc.name, error: String(error) }));
    } finally {
      setIsValidating(false);
    }
  }, [addLog, iniId, setDiagnostics, setIsValidating, syncContentWithBackend, t]);

  /** Runs an initial validation pass whenever an INI document is opened. */
  useEffect(() => {
    if (!iniDocument) return;
    void runValidation();
  }, [iniId, runValidation]);

  /** Clears pending debounce timer on unmount to prevent stale IPC calls. */
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    };
  }, []);

  /** Consumes external jump requests dispatched from the `BottomPanel` Problems tab. */
  useEffect(() => {
    if (!pendingJumpTarget || pendingJumpTarget.iniId !== iniId) return;
    requestEditorJump(pendingJumpTarget.line);
    clearJumpTarget();
  }, [clearJumpTarget, iniId, pendingJumpTarget, requestEditorJump]);

  const handleContentChange = useCallback(
    (nextContent: string): void => {
      setLocalContent(nextContent);
      localContentRef.current = nextContent;
      hasUnsyncedEditRef.current = true;
      setIniTabDirty(iniId, true);

      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void runValidation();
      }, VALIDATE_DEBOUNCE_MS);
    },
    [iniId, runValidation, setIniTabDirty],
  );

  const handleValidateNow = useCallback((): void => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    void runValidation();
  }, [runValidation]);

  /** Persists the INI either back into its source MIX archive in-place or to a disk `.ini` path. */
  const handleSave = useCallback(
    async (options?: { saveAs?: boolean }): Promise<boolean> => {
      const currentDoc = useWorkbenchStore.getState().iniDocuments[iniId];
      if (!currentDoc || isSaving) return false;

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      setIsSaving(true);
      try {
        await syncContentWithBackend();

        const activeTab = useWorkbenchStore
          .getState()
          .tabs.find((tab) => tab.kind === "ini" && tab.iniId === iniId);

        /** Saves back into the source MIX archive in-place when not explicitly saving as a new file. */
        if (
          !options?.saveAs &&
          !currentDoc.path &&
          activeTab?.mixId !== undefined &&
          activeTab?.entryId !== undefined
        ) {
          const updatedMix = await iniSaveToMix(iniId, activeTab.mixId, activeTab.entryId);
          useMixStore.getState().refreshMixFromDto(updatedMix);
          setIniTabDirty(iniId, false);
          addLog(
            "success",
            "INI",
            t("iniEditor.logs.savedToMix", { name: currentDoc.name, mixName: updatedMix.name }),
          );
          return true;
        }

        let targetPath = options?.saveAs ? null : currentDoc.path;
        if (!targetPath) {
          targetPath = await saveFileDialog({
            title: options?.saveAs
              ? t("iniEditor.dialogs.saveAsTitle")
              : t("iniEditor.dialogs.saveTitle"),
            defaultPath: currentDoc.name,
            filters: [{ name: t("iniEditor.dialogs.iniFilterName"), extensions: ["ini"] }],
          });
          if (!targetPath) return false;
        }

        await iniSave(iniId, targetPath);
        updateIniPath(iniId, targetPath, extractFileName(targetPath));
        setIniTabDirty(iniId, false);
        addLog(
          "success",
          "INI",
          t("iniEditor.logs.savedToDisk", { name: extractFileName(targetPath) }),
        );
        return true;
      } catch (error) {
        addLog(
          "error",
          "INI",
          t("iniEditor.logs.saveError", { name: currentDoc.name, error: String(error) }),
        );
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [addLog, iniId, isSaving, setIniTabDirty, syncContentWithBackend, t, updateIniPath],
  );

  /** Registers the tab save handler so dirty-close prompts can persist this INI document. */
  useEffect(() => {
    const tabId = `ini-${iniId}`;
    registerTabSaveHandler(tabId, () => handleSave());
    return () => unregisterTabSaveHandler(tabId);
  }, [handleSave, iniId, registerTabSaveHandler, unregisterTabSaveHandler]);

  /** Registers `Ctrl+Shift+S` (Save As) and fallback `Ctrl+S` shortcuts outside CodeMirror. */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (useWorkbenchStore.getState().activeTabId !== `ini-${iniId}`) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
      if (event.shiftKey) {
        event.preventDefault();
        void handleSave({ saveAs: true });
        return;
      }
      if (!event.defaultPrevented) {
        event.preventDefault();
        void handleSave();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleSave, iniId]);

  /**
   * Opens a SHP sprite (or fallback VXL voxel model when `Voxel=yes` / SHP missing)
   * referenced by `Image=`/`Cameo=`/`ActiveAnim*=` via `Ctrl+Click`.
   */
  const handleOpenAsset = useCallback(
    async (assetName: string): Promise<void> => {
      try {
        const shpInfo = await vfsOpenAssetAsShp(assetName);
        openShpTab(shpInfo);
        await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
        addLog("info", "INI", t("iniEditor.logs.assetOpened", { name: shpInfo.name }));
        return;
      } catch {
        // Fallback to VXL resolution for voxel units (`Voxel=yes`).
      }

      try {
        const vxlInfo = await vfsOpenAssetAsVxl(assetName);
        await applyAutoPalette(vxlInfo.name, 0, 0);
        openVxlTab(vxlInfo);
        addLog("info", "INI", t("iniEditor.logs.vxlOpened", { name: vxlInfo.name }));
      } catch (error) {
        addLog(
          "warning",
          "INI",
          t("iniEditor.logs.assetNotFound", { name: assetName, error: String(error) }),
        );
      }
    },
    [addLog, applyAutoPalette, openShpTab, openVxlTab, t],
  );

  const handleJumpToSection = useCallback(
    (section: IniSectionDto): void => {
      requestEditorJump(section.startLine);
    },
    [requestEditorJump],
  );

  if (!iniDocument) {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        {t("iniEditor.notFound", { iniId })}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-zinc-950">
      {/* main ini editor column - section */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* ini toolbar - component */}
        <IniToolbar
          fileName={iniDocument.name}
          filePath={iniDocument.path}
          isDirty={isDirty}
          isSaving={isSaving}
          isValidating={isValidating}
          errorCount={errorCount}
          warningCount={warningCount}
          onSave={() => void handleSave()}
          onSaveAs={() => void handleSave({ saveAs: true })}
          onValidateNow={handleValidateNow}
        />

        {/* codemirror 6 surface - component */}
        <IniCodeMirror
          content={localContent}
          diagnostics={fileDiagnostics}
          sections={iniDocument.sections}
          jumpRequest={jumpRequest}
          onChange={handleContentChange}
          onSave={() => void handleSave()}
          onOpenAsset={(assetName) => void handleOpenAsset(assetName)}
          onJumpToSection={handleJumpToSection}
        />
      </div>

      {/* outline & diagnostics inspector (4th zone) - component */}
      <IniOutlineInspector
        sections={iniDocument.sections}
        diagnostics={fileDiagnostics}
        onJumpToLine={requestEditorJump}
      />
    </div>
  );
}
