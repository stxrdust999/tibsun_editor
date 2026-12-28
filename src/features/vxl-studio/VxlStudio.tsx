import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import {
  openFileDialog,
  saveFileDialog,
  vxlEditVoxels,
  vxlGetHvaFrame,
  vxlGetSectionVoxels,
  vxlImportExternal,
  vxlLoadHvaFile,
  vxlRecalculateNormals,
  vxlSave,
  vxlSaveToMix,
} from '../../services/tauri/commands';
import { useMixStore } from '../../stores/useMixStore';
import { usePaletteStore } from '../../stores/usePaletteStore';
import { useWorkbenchStore } from '../../stores/useWorkbenchStore';
import type { HvaMatrix3x4, RgbTuple, VxlEditOp } from '../../types/ipc';
import { VoxelViewport3D } from './components/VoxelViewport3D';
import { VxlInspector } from './components/VxlInspector';
import { VxlToolbar } from './components/VxlToolbar';
import { decodeVoxelBuffer, voxelKey } from './utils/tsNormals';
import type { VoxelCellData, VoxelTool } from './utils/tsNormals';

/** Props for the main Voxel Studio 3D view. */
export interface VxlStudioProps {
  vxlId: number;
}

interface VoxelHistoryEntry {
  sectionIndex: number;
  undoOps: VxlEditOp[];
  redoOps: VxlEditOp[];
}

/** Fallback grayscale palette used only while backend palettes are still initializing. */
const FALLBACK_PALETTE_COLORS: readonly RgbTuple[] = Array.from({ length: 256 }, (_, index) => [
  index,
  index,
  index,
]);

const MAX_HISTORY_ENTRIES = 80;

/**
 * Full-featured 3D Voxel Studio for Tiberian Sun `.vxl` models and `.hva` animations.
 * - Combines the top editing toolbar, Three.js WebGL 3D builder viewport with pixelated foundation grid,
 *   and 4th-zone Contextual Inspector (Sections, `.hva` Player, 256-color Palette + Faction Remap).
 */
export function VxlStudio({ vxlId }: VxlStudioProps) {
  const { t } = useTranslation();
  const vxlInfo = useWorkbenchStore((state) => state.vxlDocuments[vxlId]);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const updateVxlDocument = useWorkbenchStore((state) => state.updateVxlDocument);
  const updateVxlSectionMeta = useWorkbenchStore((state) => state.updateVxlSectionMeta);
  const setVxlTabDirty = useWorkbenchStore((state) => state.setVxlTabDirty);
  const registerTabSaveHandler = useWorkbenchStore((state) => state.registerTabSaveHandler);
  const unregisterTabSaveHandler = useWorkbenchStore((state) => state.unregisterTabSaveHandler);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const palettes = usePaletteStore((state) => state.palettes);
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const activePalette = usePaletteStore((state) => state.activePalette);
  const remapColor = usePaletteStore((state) => state.remapColor);
  const loadDefaultPalettes = usePaletteStore((state) => state.loadDefaultPalettes);
  const selectPalette = usePaletteStore((state) => state.selectPalette);
  const loadPaletteFile = usePaletteStore((state) => state.loadPaletteFile);
  const setRemapColor = usePaletteStore((state) => state.setRemapColor);

  const [activeTool, setActiveTool] = useState<VoxelTool>('add');
  const [selectedColorIndex, setSelectedColorIndex] = useState(16);
  const [activeSectionIndex, setActiveSectionIndex] = useState(0);
  const [hiddenSections, setHiddenSections] = useState<Set<number>>(() => new Set());
  const [sectionVoxels, setSectionVoxels] = useState<Map<number, VoxelCellData[]>>(() => new Map());

  const [showGrid, setShowGrid] = useState(true);
  const [symmetryX, setSymmetryX] = useState(false);
  const [symmetryY, setSymmetryY] = useState(false);
  const [autoNormals, setAutoNormals] = useState(true);

  const [isPlayingHva, setIsPlayingHva] = useState(false);
  const [hvaFrame, setHvaFrame] = useState(0);
  const [hvaFps, setHvaFps] = useState(12);
  const [hvaMatrices, setHvaMatrices] = useState<HvaMatrix3x4[] | null>(null);
  const hvaCacheRef = useRef<Map<number, HvaMatrix3x4[]>>(new Map());

  const [undoStack, setUndoStack] = useState<VoxelHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<VoxelHistoryEntry[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const paletteColors = activePalette?.colors ?? FALLBACK_PALETTE_COLORS;

  /** Ensures a default palette is loaded when Voxel Studio opens before palette bootstrap completes. */
  useEffect(() => {
    if (activePalette === null) void loadDefaultPalettes();
  }, [activePalette, loadDefaultPalettes]);

  /** Loads binary voxel arrays for a single section from backend state. */
  const loadSectionVoxels = useCallback(
    async (sectionIndex: number): Promise<void> => {
      try {
        const bytes = await vxlGetSectionVoxels(vxlId, sectionIndex);
        const decoded = decodeVoxelBuffer(bytes);
        setSectionVoxels((previous) => {
          const next = new Map(previous);
          next.set(sectionIndex, decoded);
          return next;
        });
      } catch (error) {
        addLog(
          'error',
          'VXL Studio',
          t('vxlStudio.logs.loadSectionError', { sectionIndex, error: String(error) }),
        );
      }
    },
    [addLog, t, vxlId],
  );

  /** Loads all sections when switching or opening a VXL document. */
  useEffect(() => {
    if (!vxlInfo) return;
    let cancelled = false;

    const loadAllSections = async (): Promise<void> => {
      setIsBusy(true);
      try {
        const entries = await Promise.all(
          vxlInfo.sections.map(async (section) => {
            const bytes = await vxlGetSectionVoxels(vxlId, section.index);
            return [section.index, decodeVoxelBuffer(bytes)] as const;
          }),
        );
        if (cancelled) return;
        setSectionVoxels(new Map(entries));
        setActiveSectionIndex((previous) =>
          vxlInfo.sections.some((section) => section.index === previous)
            ? previous
            : (vxlInfo.sections[0]?.index ?? 0),
        );
      } catch (error) {
        if (!cancelled)
          addLog('error', 'VXL Studio', t('vxlStudio.logs.loadGeometryError', { error: String(error) }));
      } finally {
        if (!cancelled) setIsBusy(false);
      }
    };

    hvaCacheRef.current.clear();
    setHiddenSections(new Set());
    setHvaMatrices(null);
    setHvaFrame(0);
    setIsPlayingHva(false);
    setUndoStack([]);
    setRedoStack([]);
    void loadAllSections();

    return () => {
      cancelled = true;
    };
  }, [addLog, vxlId, vxlInfo?.sections.length]);

  /** Fetches and caches `.hva` transformation matrices for the active animation frame. */
  useEffect(() => {
    if (!vxlInfo?.hasHva || vxlInfo.hvaFrameCount <= 0) {
      setHvaMatrices(null);
      return;
    }

    const clampedFrame = Math.max(0, Math.min(hvaFrame, vxlInfo.hvaFrameCount - 1));
    const cached = hvaCacheRef.current.get(clampedFrame);
    if (cached) {
      setHvaMatrices(cached);
      return;
    }

    let cancelled = false;
    void vxlGetHvaFrame(vxlId, clampedFrame)
      .then((matrices) => {
        if (cancelled) return;
        hvaCacheRef.current.set(clampedFrame, matrices);
        setHvaMatrices(matrices);
      })
      .catch((error) => {
        if (!cancelled)
          addLog(
            'warning',
            'HVA',
            t('vxlStudio.logs.hvaFrameError', { frame: clampedFrame, error: String(error) }),
          );
      });

    return () => {
      cancelled = true;
    };
  }, [addLog, hvaFrame, t, vxlId, vxlInfo?.hasHva, vxlInfo?.hvaFrameCount]);

  /** Advances `.hva` animation frames on a fixed interval while playback is active. */
  useEffect(() => {
    if (!isPlayingHva || !vxlInfo?.hasHva || vxlInfo.hvaFrameCount <= 1) return;
    const intervalMs = Math.max(33, Math.round(1000 / Math.max(1, hvaFps)));
    const totalFrames = vxlInfo.hvaFrameCount;

    const timerId = window.setInterval(() => {
      setHvaFrame((previous) => (previous + 1) % totalFrames);
    }, intervalMs);

    return () => window.clearInterval(timerId);
  }, [hvaFps, isPlayingHva, vxlInfo?.hasHva, vxlInfo?.hvaFrameCount]);

  /** Fast coordinate lookup map for the active section used to build accurate Undo operations. */
  const activeVoxelLookup = useMemo(() => {
    const map = new Map<number, VoxelCellData>();
    const voxels = sectionVoxels.get(activeSectionIndex) ?? [];
    for (const voxel of voxels) {
      map.set(voxelKey(voxel.x, voxel.y, voxel.z), voxel);
    }
    return map;
  }, [activeSectionIndex, sectionVoxels]);

  /** Applies a batch of voxel edits to backend state and reloads the updated section buffer. */
  const commitVoxelOps = useCallback(
    async (
      sectionIndex: number,
      ops: VxlEditOp[],
      historyEntry?: VoxelHistoryEntry,
    ): Promise<void> => {
      if (ops.length === 0) return;

      try {
        const updatedMeta = await vxlEditVoxels(vxlId, sectionIndex, ops, autoNormals);
        updateVxlSectionMeta(vxlId, updatedMeta);
        setVxlTabDirty(vxlId, true);
        await loadSectionVoxels(sectionIndex);

        if (historyEntry) {
          setUndoStack((previous) => [...previous.slice(-(MAX_HISTORY_ENTRIES - 1)), historyEntry]);
          setRedoStack([]);
        }
      } catch (error) {
        addLog('error', 'VXL Studio', t('vxlStudio.logs.editVoxelsError', { error: String(error) }));
      }
    },
    [addLog, autoNormals, loadSectionVoxels, setVxlTabDirty, t, updateVxlSectionMeta, vxlId],
  );

  const handleAddVoxels = useCallback(
    (coords: Array<[number, number, number]>): void => {
      if (selectedColorIndex === 0) return;
      const redoOps: VxlEditOp[] = [];
      const undoOps: VxlEditOp[] = [];

      for (const [x, y, z] of coords) {
        const existing = activeVoxelLookup.get(voxelKey(x, y, z));
        redoOps.push({ type: 'set', x, y, z, color: selectedColorIndex });
        if (existing) undoOps.push({ type: 'set', x, y, z, color: existing.color });
        else undoOps.push({ type: 'remove', x, y, z });
      }

      void commitVoxelOps(activeSectionIndex, redoOps, {
        sectionIndex: activeSectionIndex,
        undoOps,
        redoOps,
      });
    },
    [activeSectionIndex, activeVoxelLookup, commitVoxelOps, selectedColorIndex],
  );

  const handleRemoveVoxels = useCallback(
    (coords: Array<[number, number, number]>): void => {
      const redoOps: VxlEditOp[] = [];
      const undoOps: VxlEditOp[] = [];

      for (const [x, y, z] of coords) {
        const existing = activeVoxelLookup.get(voxelKey(x, y, z));
        if (!existing) continue;
        redoOps.push({ type: 'remove', x, y, z });
        undoOps.push({ type: 'set', x, y, z, color: existing.color });
      }

      if (redoOps.length === 0) return;
      void commitVoxelOps(activeSectionIndex, redoOps, {
        sectionIndex: activeSectionIndex,
        undoOps,
        redoOps,
      });
    },
    [activeSectionIndex, activeVoxelLookup, commitVoxelOps],
  );

  const handlePaintVoxels = useCallback(
    (coords: Array<[number, number, number]>): void => {
      if (selectedColorIndex === 0) return;
      const redoOps: VxlEditOp[] = [];
      const undoOps: VxlEditOp[] = [];

      for (const [x, y, z] of coords) {
        const existing = activeVoxelLookup.get(voxelKey(x, y, z));
        if (!existing || existing.color === selectedColorIndex) continue;
        redoOps.push({ type: 'paint', x, y, z, color: selectedColorIndex });
        undoOps.push({ type: 'paint', x, y, z, color: existing.color });
      }

      if (redoOps.length === 0) return;
      void commitVoxelOps(activeSectionIndex, redoOps, {
        sectionIndex: activeSectionIndex,
        undoOps,
        redoOps,
      });
    },
    [activeSectionIndex, activeVoxelLookup, commitVoxelOps, selectedColorIndex],
  );

  const handleUndo = useCallback(async (): Promise<void> => {
    if (undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoStack((previous) => previous.slice(0, -1));
    setRedoStack((previous) => [...previous, entry]);
    await commitVoxelOps(entry.sectionIndex, entry.undoOps);
  }, [commitVoxelOps, undoStack]);

  const handleRedo = useCallback(async (): Promise<void> => {
    if (redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    setRedoStack((previous) => previous.slice(0, -1));
    setUndoStack((previous) => [...previous, entry]);
    await commitVoxelOps(entry.sectionIndex, entry.redoOps);
  }, [commitVoxelOps, redoStack]);

  const handleRecalculateNormals = useCallback(async (): Promise<void> => {
    setIsBusy(true);
    try {
      const updatedMeta = await vxlRecalculateNormals(vxlId, activeSectionIndex);
      updateVxlSectionMeta(vxlId, updatedMeta);
      setVxlTabDirty(vxlId, true);
      await loadSectionVoxels(activeSectionIndex);
      addLog(
        'success',
        'VXL Studio',
        t('vxlStudio.logs.normalsRecalculated', { sectionIndex: activeSectionIndex }),
      );
    } catch (error) {
      addLog('error', 'VXL Studio', t('vxlStudio.logs.normalsError', { error: String(error) }));
    } finally {
      setIsBusy(false);
    }
  }, [activeSectionIndex, addLog, loadSectionVoxels, setVxlTabDirty, t, updateVxlSectionMeta, vxlId]);

  const handleImportExternal = useCallback(async (): Promise<void> => {
    const selected = await openFileDialog({
      title: t('vxlStudio.dialogs.importExternalTitle'),
      filters: [{ name: t('vxlStudio.dialogs.importExternalFilter'), extensions: ['vox', 'obj'] }],
    });
    if (typeof selected !== 'string') return;

    setIsBusy(true);
    try {
      const imported = await vxlImportExternal(selected, activePaletteId ?? 0, 48);
      openVxlTab(imported, { initialDirty: true });
      addLog('success', 'VXL Studio', t('vxlStudio.logs.importSuccess', { name: imported.name }));
    } catch (error) {
      addLog('error', 'VXL Studio', t('vxlStudio.logs.importError', { error: String(error) }));
    } finally {
      setIsBusy(false);
    }
  }, [activePaletteId, addLog, openVxlTab, t]);

  const handleLoadHva = useCallback(async (): Promise<void> => {
    const selected = await openFileDialog({
      title: t('vxlStudio.dialogs.loadHvaTitle'),
      filters: [{ name: t('vxlStudio.dialogs.loadHvaFilter'), extensions: ['hva'] }],
    });
    if (typeof selected !== 'string') return;

    setIsBusy(true);
    try {
      const updated = await vxlLoadHvaFile(vxlId, selected);
      hvaCacheRef.current.clear();
      setHvaFrame(0);
      setIsPlayingHva(false);
      updateVxlDocument(updated);
      addLog(
        'success',
        'HVA',
        t('vxlStudio.logs.hvaLoaded', { count: updated.hvaFrameCount, name: updated.name }),
      );
    } catch (error) {
      addLog('error', 'HVA', t('vxlStudio.logs.hvaLoadError', { error: String(error) }));
    } finally {
      setIsBusy(false);
    }
  }, [addLog, t, updateVxlDocument, vxlId]);

  /** Persists the VXL either back into its source MIX archive in-place or to a disk `.vxl` path. */
  const handleSave = useCallback(
    async (options?: { saveAs?: boolean }): Promise<boolean> => {
      if (!vxlInfo || isSaving) return false;

      const activeTab = useWorkbenchStore
        .getState()
        .tabs.find((tab) => tab.kind === 'vxl' && tab.vxlId === vxlId);

      /** Saves back into the source MIX archive in-place when not explicitly saving as a new file. */
      if (
        !options?.saveAs &&
        !vxlInfo.path &&
        activeTab?.mixId !== undefined &&
        activeTab?.entryId !== undefined
      ) {
        setIsSaving(true);
        try {
          const updatedMix = await vxlSaveToMix(vxlId, activeTab.mixId, activeTab.entryId);
          useMixStore.getState().refreshMixFromDto(updatedMix);
          setVxlTabDirty(vxlId, false);
          addLog(
            'success',
            'VXL Studio',
            t('vxlStudio.logs.savedToMix', { name: vxlInfo.name, mixName: updatedMix.name }),
          );
          return true;
        } catch (error) {
          addLog('error', 'VXL Studio', t('vxlStudio.logs.saveToMixError', { error: String(error) }));
          return false;
        } finally {
          setIsSaving(false);
        }
      }

      let targetPath = options?.saveAs ? null : vxlInfo.path;
      if (!targetPath) {
        targetPath = await saveFileDialog({
          title: options?.saveAs
            ? t('vxlStudio.dialogs.saveAsTitle')
            : t('vxlStudio.dialogs.saveTitle'),
          defaultPath: vxlInfo.name.toLowerCase().endsWith('.vxl')
            ? vxlInfo.name
            : `${vxlInfo.name}.vxl`,
          filters: [{ name: t('vxlStudio.dialogs.saveFilter'), extensions: ['vxl'] }],
        });
      }
      if (!targetPath) return false;

      setIsSaving(true);
      try {
        await vxlSave(vxlId, targetPath);
        updateVxlDocument({ ...vxlInfo, path: targetPath });
        setVxlTabDirty(vxlId, false);
        addLog('success', 'VXL Studio', t('vxlStudio.logs.savedToDisk', { path: targetPath }));
        return true;
      } catch (error) {
        addLog('error', 'VXL Studio', t('vxlStudio.logs.saveError', { error: String(error) }));
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [addLog, isSaving, setVxlTabDirty, t, updateVxlDocument, vxlId, vxlInfo],
  );

  /** Registers the tab save handler so dirty-close prompts can persist this VXL document. */
  useEffect(() => {
    const tabId = `vxl-${vxlId}`;
    registerTabSaveHandler(tabId, () => handleSave());
    return () => unregisterTabSaveHandler(tabId);
  }, [handleSave, registerTabSaveHandler, unregisterTabSaveHandler, vxlId]);

  const handleLoadPaletteFromDisk = useCallback(async (): Promise<void> => {
    const selected = await openFileDialog({
      title: t('vxlStudio.dialogs.loadPaletteTitle'),
      filters: [{ name: t('vxlStudio.dialogs.loadPaletteFilter'), extensions: ['pal'] }],
    });
    if (typeof selected === 'string') await loadPaletteFile(selected);
  }, [loadPaletteFile, t]);

  const handleToggleSectionVisibility = useCallback((sectionIndex: number): void => {
    setHiddenSections((previous) => {
      const next = new Set(previous);
      if (next.has(sectionIndex)) next.delete(sectionIndex);
      else next.add(sectionIndex);
      return next;
    });
  }, []);

  /** Registers Voxel Studio keyboard shortcuts (A/X/P/I tools, Ctrl+Z/Y history, Ctrl+S save). */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (useWorkbenchStore.getState().activeTabId !== `vxl-${vxlId}`) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) void handleRedo();
        else void handleUndo();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        void handleRedo();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (event.shiftKey) void handleSave({ saveAs: true });
        else void handleSave();
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'a') setActiveTool('add');
      else if (key === 'x') setActiveTool('remove');
      else if (key === 'p') setActiveTool('paint');
      else if (key === 'i') setActiveTool('eyedropper');
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleRedo, handleSave, handleUndo, vxlId]);

  if (!vxlInfo) {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        {t('vxlStudio.notFound', { vxlId })}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-zinc-950">
      {/* main 3d editor column - section */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* vxl toolbar - component */}
        <VxlToolbar
          activeTool={activeTool}
          showGrid={showGrid}
          symmetryX={symmetryX}
          symmetryY={symmetryY}
          autoNormals={autoNormals}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          isBusy={isBusy}
          isSaving={isSaving}
          onSelectTool={setActiveTool}
          onToggleGrid={() => setShowGrid((previous) => !previous)}
          onToggleSymmetryX={() => setSymmetryX((previous) => !previous)}
          onToggleSymmetryY={() => setSymmetryY((previous) => !previous)}
          onToggleAutoNormals={() => setAutoNormals((previous) => !previous)}
          onUndo={() => void handleUndo()}
          onRedo={() => void handleRedo()}
          onRecalculateNormals={() => void handleRecalculateNormals()}
          onImportExternal={() => void handleImportExternal()}
          onLoadHva={() => void handleLoadHva()}
          onSave={() => void handleSave()}
          onSaveAs={() => void handleSave({ saveAs: true })}
        />

        {/* webgl 3d viewport - component */}
        <VoxelViewport3D
          key={vxlId}
          sections={vxlInfo.sections}
          sectionVoxels={sectionVoxels}
          activeSectionIndex={activeSectionIndex}
          hiddenSections={hiddenSections}
          hvaMatrices={hvaMatrices}
          paletteColors={paletteColors}
          remapColor={remapColor}
          activeTool={activeTool}
          selectedColorIndex={selectedColorIndex}
          showGrid={showGrid}
          symmetryX={symmetryX}
          symmetryY={symmetryY}
          onAddVoxels={handleAddVoxels}
          onRemoveVoxels={handleRemoveVoxels}
          onPaintVoxels={handlePaintVoxels}
          onPickColor={(colorIndex) => {
            if (colorIndex > 0) setSelectedColorIndex(colorIndex);
          }}
        />
      </div>

      {/* contextual inspector (4th zone) - component */}
      <VxlInspector
        sections={vxlInfo.sections}
        activeSectionIndex={activeSectionIndex}
        hiddenSections={hiddenSections}
        hasHva={vxlInfo.hasHva}
        hvaFrameCount={vxlInfo.hvaFrameCount}
        hvaFrame={hvaFrame}
        isPlayingHva={isPlayingHva}
        hvaFps={hvaFps}
        palettes={palettes}
        activePaletteId={activePaletteId}
        paletteName={activePalette?.name ?? t('vxlStudio.defaultPaletteName')}
        paletteColors={paletteColors}
        remapColor={remapColor}
        selectedColorIndex={selectedColorIndex}
        onSelectSection={setActiveSectionIndex}
        onToggleSectionVisibility={handleToggleSectionVisibility}
        onTogglePlayHva={() => setIsPlayingHva((previous) => !previous)}
        onChangeHvaFrame={(frameIndex) => {
          setIsPlayingHva(false);
          setHvaFrame(frameIndex);
        }}
        onChangeHvaFps={setHvaFps}
        onLoadHva={() => void handleLoadHva()}
        onSelectPalette={(palId) => void selectPalette(palId)}
        onLoadPaletteFile={() => void handleLoadPaletteFromDisk()}
        onSelectRemap={setRemapColor}
        onSelectColorIndex={setSelectedColorIndex}
      />
    </div>
  );
}
