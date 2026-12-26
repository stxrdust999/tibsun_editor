import { useCallback, useEffect, useRef, useState } from 'react';
import {
  openDirectoryDialog,
  openFileDialog,
  saveFileDialog,
  shpExportPng,
  shpFrameOp,
  shpGetFrameIndices,
  shpImportPng,
  shpSave,
  shpSaveToMix,
  shpUpdateFrameIndices,
} from '../../../services/tauri/commands';
import { useMixStore } from '../../../stores/useMixStore';
import { usePaletteStore } from '../../../stores/usePaletteStore';
import { useWorkbenchStore } from '../../../stores/useWorkbenchStore';
import type { ShpCompressionMode, ShpFrameOp, ShpInfoDto } from '../../../types/ipc';
import { evictMixThumbnails } from '../../mix-explorer/utils/thumbnailCache';

const MAX_HISTORY_PER_FRAME = 50;

/** Return contract for the `useShpDocument` hook. */
export interface UseShpDocumentResult {
  shpInfo: ShpInfoDto | undefined;
  activeFrameIndex: number;
  frameBuffers: ReadonlyMap<number, Uint8Array>;
  activeFramePixels: Uint8Array | null;
  previousFramePixels: Uint8Array | null;
  pairedShadowPixels: Uint8Array | null;
  canUndo: boolean;
  canRedo: boolean;
  isBusy: boolean;
  isSaving: boolean;
  setActiveFrameIndex: (index: number) => void;
  ensureFrameLoaded: (frameIndex: number) => Promise<Uint8Array | null>;
  commitFramePixels: (
    frameIndex: number,
    beforePixels: Uint8Array,
    afterPixels: Uint8Array,
  ) => void;
  undo: () => void;
  redo: () => void;
  executeFrameOp: (op: ShpFrameOp) => Promise<void>;
  saveDocument: (
    compression: ShpCompressionMode,
    options?: { saveAs?: boolean },
  ) => Promise<boolean>;
  importPngFrames: () => Promise<void>;
  exportPngFrames: () => Promise<void>;
}

/**
 * Manages frame pixel buffers, per-frame Undo/Redo history, and backend IPC synchronization
 * for a single open SHP document (`shpId`).
 */
export function useShpDocument(shpId: number): UseShpDocumentResult {
  const shpInfo = useWorkbenchStore((state) => state.shpDocuments[shpId]);
  const updateShpInfo = useWorkbenchStore((state) => state.updateShpInfo);
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const setTabDirty = useWorkbenchStore((state) => state.setTabDirty);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const remapColor = usePaletteStore((state) => state.remapColor);

  const [activeFrameIndex, setActiveFrameIndex] = useState(0);
  const [frameBuffers, setFrameBuffers] = useState<Map<number, Uint8Array>>(() => new Map());
  const [isBusy, setIsBusy] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);

  const inFlightLoadsRef = useRef<Set<number>>(new Set());
  const undoStacksRef = useRef<Map<number, Uint8Array[]>>(new Map());
  const redoStacksRef = useRef<Map<number, Uint8Array[]>>(new Map());
  const frameBuffersRef = useRef<Map<number, Uint8Array>>(frameBuffers);
  frameBuffersRef.current = frameBuffers;

  /** Resets local buffers and history when switching to a different `shpId`. */
  useEffect(() => {
    setActiveFrameIndex(0);
    setFrameBuffers(new Map());
    inFlightLoadsRef.current.clear();
    undoStacksRef.current.clear();
    redoStacksRef.current.clear();
    setHistoryVersion(0);
  }, [shpId]);

  /** Clamps `activeFrameIndex` if frame count shrinks after a delete operation. */
  useEffect(() => {
    if (!shpInfo) return;
    if (shpInfo.frameCount === 0) {
      setActiveFrameIndex(0);
      return;
    }
    if (activeFrameIndex >= shpInfo.frameCount) {
      setActiveFrameIndex(shpInfo.frameCount - 1);
    }
  }, [activeFrameIndex, shpInfo]);

  /** Lazily fetches a frame's palette indices from Rust over binary IPC and caches them. */
  const ensureFrameLoaded = useCallback(
    async (frameIndex: number): Promise<Uint8Array | null> => {
      if (!shpInfo || frameIndex < 0 || frameIndex >= shpInfo.frameCount) return null;

      const cached = frameBuffersRef.current.get(frameIndex);
      if (cached !== undefined) return cached;
      if (inFlightLoadsRef.current.has(frameIndex)) return null;

      inFlightLoadsRef.current.add(frameIndex);
      try {
        const indices = await shpGetFrameIndices(shpId, frameIndex);
        setFrameBuffers((previous) => {
          const next = new Map(previous);
          next.set(frameIndex, indices);
          return next;
        });
        return indices;
      } catch (error) {
        addLog('error', 'SHP Studio', `Falha ao carregar frame #${frameIndex}: ${String(error)}`);
        return null;
      } finally {
        inFlightLoadsRef.current.delete(frameIndex);
      }
    },
    [addLog, shpId, shpInfo],
  );

  /** Preloads active frame, previous frame (for Onion Skin), paired shadow, and initial timeline thumbnails. */
  useEffect(() => {
    if (!shpInfo || shpInfo.frameCount === 0) return;

    void ensureFrameLoaded(activeFrameIndex);
    if (activeFrameIndex > 0) void ensureFrameLoaded(activeFrameIndex - 1);

    if (shpInfo.hasPairedShadows) {
      const halfCount = Math.floor(shpInfo.frameCount / 2);
      if (activeFrameIndex < halfCount) void ensureFrameLoaded(activeFrameIndex + halfCount);
    }

    const preloadLimit = Math.min(shpInfo.frameCount, 24);
    for (let index = 0; index < preloadLimit; index += 1) {
      if (!frameBuffersRef.current.has(index)) void ensureFrameLoaded(index);
    }
  }, [activeFrameIndex, ensureFrameLoaded, shpInfo]);

  /** Persists modified frame indices to backend state and marks the active tab dirty. */
  const syncFrameToBackend = useCallback(
    (frameIndex: number, pixels: Uint8Array): void => {
      setTabDirty(shpId, true);
      void shpUpdateFrameIndices(shpId, frameIndex, pixels).catch((error) => {
        addLog(
          'error',
          'SHP Studio',
          `Falha ao sincronizar frame #${frameIndex}: ${String(error)}`,
        );
      });
    },
    [addLog, setTabDirty, shpId],
  );

  /** Commits a completed drawing stroke into local cache, Undo history, and backend memory. */
  const commitFramePixels = useCallback(
    (frameIndex: number, beforePixels: Uint8Array, afterPixels: Uint8Array): void => {
      const undoStack = undoStacksRef.current.get(frameIndex) ?? [];
      const nextUndoStack = [...undoStack.slice(-(MAX_HISTORY_PER_FRAME - 1)), new Uint8Array(beforePixels)];
      undoStacksRef.current.set(frameIndex, nextUndoStack);
      redoStacksRef.current.set(frameIndex, []);

      const committedCopy = new Uint8Array(afterPixels);
      setFrameBuffers((previous) => {
        const next = new Map(previous);
        next.set(frameIndex, committedCopy);
        return next;
      });
      setHistoryVersion((previous) => previous + 1);
      syncFrameToBackend(frameIndex, committedCopy);
    },
    [syncFrameToBackend],
  );

  const undo = useCallback((): void => {
    const undoStack = undoStacksRef.current.get(activeFrameIndex);
    const currentBuffer = frameBuffersRef.current.get(activeFrameIndex);
    if (!undoStack || undoStack.length === 0 || !currentBuffer) return;

    const previousSnapshot = undoStack.pop()!;
    const redoStack = redoStacksRef.current.get(activeFrameIndex) ?? [];
    redoStack.push(new Uint8Array(currentBuffer));
    redoStacksRef.current.set(activeFrameIndex, redoStack);

    const restored = new Uint8Array(previousSnapshot);
    setFrameBuffers((previous) => {
      const next = new Map(previous);
      next.set(activeFrameIndex, restored);
      return next;
    });
    setHistoryVersion((previous) => previous + 1);
    syncFrameToBackend(activeFrameIndex, restored);
  }, [activeFrameIndex, syncFrameToBackend]);

  const redo = useCallback((): void => {
    const redoStack = redoStacksRef.current.get(activeFrameIndex);
    const currentBuffer = frameBuffersRef.current.get(activeFrameIndex);
    if (!redoStack || redoStack.length === 0 || !currentBuffer) return;

    const nextSnapshot = redoStack.pop()!;
    const undoStack = undoStacksRef.current.get(activeFrameIndex) ?? [];
    undoStack.push(new Uint8Array(currentBuffer));
    undoStacksRef.current.set(activeFrameIndex, undoStack);

    const restored = new Uint8Array(nextSnapshot);
    setFrameBuffers((previous) => {
      const next = new Map(previous);
      next.set(activeFrameIndex, restored);
      return next;
    });
    setHistoryVersion((previous) => previous + 1);
    syncFrameToBackend(activeFrameIndex, restored);
  }, [activeFrameIndex, syncFrameToBackend]);

  /** Executes a structural frame mutation on the backend and refreshes affected frame caches. */
  const executeFrameOp = useCallback(
    async (op: ShpFrameOp): Promise<void> => {
      if (!shpInfo) return;
      setIsBusy(true);
      try {
        const updatedInfo = await shpFrameOp(shpId, op);
        updateShpInfo(updatedInfo);
        setTabDirty(shpId, true);

        /** Invalidates cached frame buffers because indices or pixel contents changed on the backend. */
        setFrameBuffers(new Map());
        inFlightLoadsRef.current.clear();
        undoStacksRef.current.clear();
        redoStacksRef.current.clear();
        setHistoryVersion((previous) => previous + 1);

        if (op.type === 'addEmpty') {
          setActiveFrameIndex(Math.max(0, updatedInfo.frameCount - 1));
        } else if (op.type === 'duplicate') {
          setActiveFrameIndex(Math.min(updatedInfo.frameCount - 1, op.index + 1));
        } else if (op.type === 'delete') {
          setActiveFrameIndex(Math.max(0, Math.min(op.index, updatedInfo.frameCount - 1)));
        } else if (op.type === 'generateAutoShadow') {
          addLog('success', 'SHP Studio', `Sombra isométrica gerada para o frame #${op.sourceIndex}.`);
        }
      } catch (error) {
        addLog('error', 'SHP Studio', `Erro na operação de frame (${op.type}): ${String(error)}`);
      } finally {
        setIsBusy(false);
      }
    },
    [addLog, setTabDirty, shpId, shpInfo, updateShpInfo],
  );

  /** Persists the SHP either back into its source MIX archive in-place or to a disk `.shp` path. */
  const saveDocument = useCallback(
    async (
      compression: ShpCompressionMode,
      options?: { saveAs?: boolean },
    ): Promise<boolean> => {
      if (!shpInfo) return false;
      setIsSaving(true);
      try {
        const activeTab = useWorkbenchStore
          .getState()
          .tabs.find((tab) => tab.kind === 'shp' && tab.shpId === shpId);

        /** Saves back into the source MIX archive in-place when not explicitly saving as a new file. */
        if (
          !options?.saveAs &&
          !shpInfo.path &&
          activeTab?.mixId !== undefined &&
          activeTab?.entryId !== undefined
        ) {
          const updatedMix = await shpSaveToMix(
            shpId,
            activeTab.mixId,
            activeTab.entryId,
            compression,
          );
          useMixStore.getState().refreshMixFromDto(updatedMix);
          evictMixThumbnails(activeTab.mixId);
          setTabDirty(shpId, false);
          addLog(
            'success',
            'SHP Studio',
            `Entrada "${shpInfo.name}" salva em "${updatedMix.name}" (${compression}).`,
          );
          return true;
        }

        let targetPath = options?.saveAs ? null : shpInfo.path;
        if (!targetPath) {
          targetPath = await saveFileDialog({
            title: options?.saveAs ? 'Salvar arquivo SHP como...' : 'Salvar arquivo SHP',
            defaultPath: shpInfo.name.endsWith('.shp') ? shpInfo.name : `${shpInfo.name}.shp`,
            filters: [{ name: 'Westwood SHP', extensions: ['shp'] }],
          });
        }
        if (!targetPath) return false;

        await shpSave(shpId, targetPath, compression);
        updateShpInfo({ ...shpInfo, path: targetPath });
        setTabDirty(shpId, false);
        addLog('success', 'SHP Studio', `Arquivo salvo em "${targetPath}" (${compression}).`);
        return true;
      } catch (error) {
        addLog('error', 'SHP Studio', `Erro ao salvar SHP: ${String(error)}`);
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [addLog, setTabDirty, shpId, shpInfo, updateShpInfo],
  );

  const importPngFrames = useCallback(async (): Promise<void> => {
    if (activePaletteId === null) {
      addLog('warning', 'SHP Studio', 'Nenhuma paleta ativa para quantizar os PNGs.');
      return;
    }

    try {
      const selected = await openFileDialog({
        title: 'Importar PNGs para novo SHP',
        multiple: true,
        filters: [{ name: 'Imagens PNG', extensions: ['png'] }],
      });
      if (!selected) return;

      const paths = Array.isArray(selected) ? selected : [selected];
      if (paths.length === 0) return;

      const importedInfo = await shpImportPng(paths, activePaletteId, 'floyd-steinberg', true);
      openShpTab(importedInfo, { initialDirty: true });
      addLog(
        'success',
        'SHP Studio',
        `${paths.length} PNG(s) importados em "${importedInfo.name}".`,
      );
    } catch (error) {
      addLog('error', 'SHP Studio', `Falha ao importar PNGs: ${String(error)}`);
    }
  }, [activePaletteId, addLog, openShpTab]);

  const exportPngFrames = useCallback(async (): Promise<void> => {
    if (activePaletteId === null) {
      addLog('warning', 'SHP Studio', 'Nenhuma paleta ativa para exportar os PNGs.');
      return;
    }

    try {
      const outputDir = await openDirectoryDialog({
        title: 'Escolher pasta para exportar frames PNG',
      });
      if (!outputDir) return;

      const exportedCount = await shpExportPng(shpId, activePaletteId, outputDir, remapColor);
      addLog(
        'success',
        'SHP Studio',
        `${exportedCount} frame(s) exportados como PNG em "${outputDir}".`,
      );
    } catch (error) {
      addLog('error', 'SHP Studio', `Falha ao exportar PNGs: ${String(error)}`);
    }
  }, [activePaletteId, addLog, remapColor, shpId]);

  const activeFramePixels = frameBuffers.get(activeFrameIndex) ?? null;
  const previousFramePixels =
    activeFrameIndex > 0 ? frameBuffers.get(activeFrameIndex - 1) ?? null : null;

  let pairedShadowPixels: Uint8Array | null = null;
  if (shpInfo?.hasPairedShadows) {
    const halfCount = Math.floor(shpInfo.frameCount / 2);
    if (activeFrameIndex < halfCount) {
      pairedShadowPixels = frameBuffers.get(activeFrameIndex + halfCount) ?? null;
    }
  }

  /** Uses `historyVersion` so undo/redo button states re-evaluate whenever ref stacks change. */
  void historyVersion;
  const canUndo = (undoStacksRef.current.get(activeFrameIndex)?.length ?? 0) > 0;
  const canRedo = (redoStacksRef.current.get(activeFrameIndex)?.length ?? 0) > 0;

  return {
    shpInfo,
    activeFrameIndex,
    frameBuffers,
    activeFramePixels,
    previousFramePixels,
    pairedShadowPixels,
    canUndo,
    canRedo,
    isBusy,
    isSaving,
    setActiveFrameIndex,
    ensureFrameLoaded,
    commitFramePixels,
    undo,
    redo,
    executeFrameOp,
    saveDocument,
    importPngFrames,
    exportPngFrames,
  };
}
