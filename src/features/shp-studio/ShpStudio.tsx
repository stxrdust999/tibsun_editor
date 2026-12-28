import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from '../../i18n';
import { openFileDialog } from '../../services/tauri/commands';
import { usePaletteStore } from '../../stores/usePaletteStore';
import { useWorkbenchStore } from '../../stores/useWorkbenchStore';
import type { RgbTuple, ShpCompressionMode } from '../../types/ipc';
import { useSettingsStore } from '../settings/useSettingsStore';
import { ContextualInspector } from './components/ContextualInspector';
import { FrameTimeline } from './components/FrameTimeline';
import { PixelCanvas } from './components/PixelCanvas';
import { ShpFamilyAlertModal } from './components/ShpFamilyAlertModal';
import { StudioToolbar } from './components/StudioToolbar';
import { useShpDocument } from './hooks/useShpDocument';
import { buildEffectivePaletteRgba } from './utils/pixelTools';
import type { DrawingTool, PreviewBackground } from './utils/pixelTools';
import { findUnmodifiedShpFamilySiblings } from './utils/shpFamilyGuard';

/** Props for the main SHP Studio editor view. */
export interface ShpStudioProps {
  shpId: number;
}

/** Default fallback grayscale palette used only while backend palettes are still booting. */
const FALLBACK_PALETTE_COLORS: readonly RgbTuple[] = Array.from({ length: 256 }, (_, index) => [
  index,
  index,
  index,
]);

/** Stable empty fallback when `modifiedShpNames` is not yet populated in workbench state. */
const EMPTY_MODIFIED_SHP_NAMES: readonly string[] = [];

/**
 * Full-featured SHP Studio combining the central pixel-art editor, bottom frame timeline,
 * and 4th-zone Contextual Inspector (Live Preview 1:1/2:1, 256-color Palette, Cameo Studio).
 */
export function ShpStudio({ shpId }: ShpStudioProps) {
  const { t } = useTranslation();
  const {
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
  } = useShpDocument(shpId);

  const activePalette = usePaletteStore((state) => state.activePalette);
  const remapColor = usePaletteStore((state) => state.remapColor);
  const setRemapColor = usePaletteStore((state) => state.setRemapColor);
  const loadDefaultPalettes = usePaletteStore((state) => state.loadDefaultPalettes);
  const loadPaletteFile = usePaletteStore((state) => state.loadPaletteFile);

  const activeTab = useWorkbenchStore((state) =>
    state.tabs.find((tab) => tab.kind === 'shp' && tab.shpId === shpId),
  );
  const registerTabSaveHandler = useWorkbenchStore((state) => state.registerTabSaveHandler);
  const unregisterTabSaveHandler = useWorkbenchStore((state) => state.unregisterTabSaveHandler);
  const setLastShpStudioZoom = useWorkbenchStore((state) => state.setLastShpStudioZoom);
  const modifiedShpNames = useWorkbenchStore((state) => {
    const candidate = (state as { modifiedShpNames?: readonly string[] }).modifiedShpNames;
    return candidate ?? EMPTY_MODIFIED_SHP_NAMES;
  });

  const [activeTool, setActiveTool] = useState<DrawingTool>('pencil');
  const [primaryColorIndex, setPrimaryColorIndex] = useState(16);
  const [secondaryColorIndex, setSecondaryColorIndex] = useState(0);
  const [zoom, setZoom] = useState(
    () =>
      useWorkbenchStore.getState().lastShpStudioZoom ?? useSettingsStore.getState().defaultShpZoom,
  );
  const [showGrid, setShowGrid] = useState(() => useSettingsStore.getState().defaultShpGridVisible);
  const [onionSkin, setOnionSkin] = useState(false);
  const [showPairedShadow, setShowPairedShadow] = useState(true);
  const [background, setBackground] = useState<PreviewBackground>('checker');
  const [compression, setCompression] = useState<ShpCompressionMode>('rle');

  const [isPlaying, setIsPlaying] = useState(false);
  const [fps, setFps] = useState(12);

  /** Holds live in-progress stroke pixels so Live Preview updates on every `pointermove`. */
  const [livePreviewPixels, setLivePreviewPixels] = useState<Uint8Array | null>(null);
  const [liveRevision, setLiveRevision] = useState(0);
  const [pendingSaveSiblings, setPendingSaveSiblings] = useState<string[] | null>(null);

  /** Clears any pending family guard alert when switching between SHP tabs. */
  useEffect(() => {
    setPendingSaveSiblings(null);
  }, [shpId]);

  /** Guards saving when only a single sprite of a Tiberian Sun animation family was edited. */
  const handleRequestSave = useCallback(async (): Promise<void> => {
    if (!shpInfo || isSaving) return;

    const unmodifiedSiblings = await findUnmodifiedShpFamilySiblings({
      name: shpInfo.name,
      path: shpInfo.path,
      mixId: activeTab?.mixId,
      modifiedShpNames: [...modifiedShpNames],
    });

    if (unmodifiedSiblings.length > 0) {
      setPendingSaveSiblings(unmodifiedSiblings);
      return;
    }

    await saveDocument(compression);
  }, [activeTab?.mixId, compression, isSaving, modifiedShpNames, saveDocument, shpInfo]);

  const handleConfirmFamilySave = useCallback((): void => {
    setPendingSaveSiblings(null);
    void saveDocument(compression);
  }, [compression, saveDocument]);

  /** Prompts for a new disk destination regardless of whether the SHP originated from a MIX. */
  const handleRequestSaveAs = useCallback(async (): Promise<void> => {
    if (!shpInfo || isSaving) return;
    await saveDocument(compression, { saveAs: true });
  }, [compression, isSaving, saveDocument, shpInfo]);

  /** Registers the tab save handler so dirty-close prompts can persist this SHP document. */
  useEffect(() => {
    const tabId = `shp-${shpId}`;
    registerTabSaveHandler(tabId, async () => saveDocument(compression));
    return () => unregisterTabSaveHandler(tabId);
  }, [compression, registerTabSaveHandler, saveDocument, shpId, unregisterTabSaveHandler]);

  /** Ensures a default palette is loaded if SHP Studio mounts before palette bootstrap finishes. */
  useEffect(() => {
    if (activePalette === null) void loadDefaultPalettes();
  }, [activePalette, loadDefaultPalettes]);

  /** Resets live stroke preview buffer whenever active frame or committed frame pixels change. */
  useEffect(() => {
    setLivePreviewPixels(activeFramePixels);
    setLiveRevision((previous) => previous + 1);
  }, [activeFrameIndex, activeFramePixels]);

  const paletteColors = activePalette?.colors ?? FALLBACK_PALETTE_COLORS;
  const paletteRgba = useMemo(
    () => buildEffectivePaletteRgba(paletteColors, remapColor),
    [paletteColors, remapColor],
  );

  /** Drives main timeline playback across sprite frames (excluding paired shadow half). */
  useEffect(() => {
    if (!isPlaying || !shpInfo || shpInfo.frameCount <= 1) return;
    const spriteLimit = shpInfo.hasPairedShadows
      ? Math.max(1, Math.floor(shpInfo.frameCount / 2))
      : shpInfo.frameCount;
    const intervalMs = Math.max(33, Math.round(1000 / Math.max(1, fps)));

    const timerId = window.setInterval(() => {
      setActiveFrameIndex((activeFrameIndex + 1) % spriteLimit);
    }, intervalMs);

    return () => window.clearInterval(timerId);
  }, [activeFrameIndex, fps, isPlaying, setActiveFrameIndex, shpInfo]);

  /** Persists the active zoom level in the session store so newly opened SHP tabs inherit it. */
  useEffect(() => {
    setLastShpStudioZoom(zoom);
  }, [setLastShpStudioZoom, zoom]);

  /** Registers editor keyboard shortcuts (Ctrl+Z/Y/S/0, tool hotkeys, frame stepping). */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (useWorkbenchStore.getState().activeTabId !== `shp-${shpId}`) return;

      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (
        (event.ctrlKey || event.metaKey) &&
        (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0')
      ) {
        event.preventDefault();
        setZoom(useSettingsStore.getState().defaultShpZoom);
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redo();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (event.shiftKey) void handleRequestSaveAs();
        else void handleRequestSave();
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'b') setActiveTool('pencil');
      else if (key === 'e') setActiveTool('eraser');
      else if (key === 'g') setActiveTool('fill');
      else if (key === 'i') setActiveTool('eyedropper');
      else if (key === 'l') setActiveTool('line');
      else if (key === 'r') setActiveTool('rectangle');
      else if (key === '[' && shpInfo && shpInfo.frameCount > 0) {
        setActiveFrameIndex((activeFrameIndex - 1 + shpInfo.frameCount) % shpInfo.frameCount);
      } else if (key === ']' && shpInfo && shpInfo.frameCount > 0) {
        setActiveFrameIndex((activeFrameIndex + 1) % shpInfo.frameCount);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeFrameIndex, handleRequestSave, handleRequestSaveAs, redo, setActiveFrameIndex, shpId, shpInfo, undo]);

  const handleLivePixelsChange = useCallback((liveBuffer: Uint8Array): void => {
    setLivePreviewPixels(liveBuffer);
    setLiveRevision((previous) => previous + 1);
  }, []);

  const handleCommitStroke = useCallback(
    (beforePixels: Uint8Array, afterPixels: Uint8Array): void => {
      commitFramePixels(activeFrameIndex, beforePixels, afterPixels);
    },
    [activeFrameIndex, commitFramePixels],
  );

  const handleApplyCameoPixels = useCallback(
    (nextPixels: Uint8Array): void => {
      if (!activeFramePixels) return;
      commitFramePixels(activeFrameIndex, activeFramePixels, nextPixels);
    },
    [activeFrameIndex, activeFramePixels, commitFramePixels],
  );

  const handleLoadPaletteFromDisk = useCallback(async (): Promise<void> => {
    const selected = await openFileDialog({
      title: t('shpStudio.dialogs.loadPaletteTitle'),
      filters: [{ name: t('shpStudio.dialogs.paletteFilterName'), extensions: ['pal'] }],
    });
    if (typeof selected === 'string') await loadPaletteFile(selected);
  }, [loadPaletteFile, t]);

  const handleZoomIn = (): void => {
    setZoom((previous) => Math.min(32, Math.round(previous * 1.5 * 10) / 10));
  };

  const handleZoomOut = (): void => {
    setZoom((previous) => Math.max(1, Math.round((previous / 1.5) * 10) / 10));
  };

  if (!shpInfo) {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        {t('shpStudio.notFound', { shpId })}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-zinc-950">
      {/* main editor column - section */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* studio toolbar - component */}
        <StudioToolbar
          activeTool={activeTool}
          zoom={zoom}
          showGrid={showGrid}
          onionSkin={onionSkin}
          showPairedShadow={showPairedShadow}
          hasPairedShadows={shpInfo.hasPairedShadows}
          canUndo={canUndo}
          canRedo={canRedo}
          compression={compression}
          isSaving={isSaving}
          onSelectTool={setActiveTool}
          onMirrorHorizontal={() =>
            void executeFrameOp({ type: 'mirrorHorizontal', index: activeFrameIndex })
          }
          onMirrorVertical={() =>
            void executeFrameOp({ type: 'mirrorVertical', index: activeFrameIndex })
          }
          onUndo={undo}
          onRedo={redo}
          onCompressionChange={setCompression}
          onSave={() => void handleRequestSave()}
          onSaveAs={() => void handleRequestSaveAs()}
          onImportPng={() => void importPngFrames()}
          onExportPng={() => void exportPngFrames()}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onZoomReset={() => setZoom(useSettingsStore.getState().defaultShpZoom)}
          onToggleGrid={() => setShowGrid((previous) => !previous)}
          onToggleOnionSkin={() => setOnionSkin((previous) => !previous)}
          onTogglePairedShadow={() => setShowPairedShadow((previous) => !previous)}
        />

        {/* pixel canvas - component */}
        <PixelCanvas
          width={shpInfo.width}
          height={shpInfo.height}
          pixels={activeFramePixels}
          previousFramePixels={previousFramePixels}
          pairedShadowPixels={pairedShadowPixels}
          paletteRgba={paletteRgba}
          activeTool={activeTool}
          primaryColorIndex={primaryColorIndex}
          secondaryColorIndex={secondaryColorIndex}
          zoom={zoom}
          showGrid={showGrid}
          onionSkin={onionSkin}
          showPairedShadow={showPairedShadow}
          background={background}
          onZoomChange={setZoom}
          onPickColor={(colorIndex, isSecondary) => {
            if (isSecondary) setSecondaryColorIndex(colorIndex);
            else setPrimaryColorIndex(colorIndex);
          }}
          onLivePixelsChange={handleLivePixelsChange}
          onCommitStroke={handleCommitStroke}
        />

        {/* frame timeline - component */}
        <FrameTimeline
          frameCount={shpInfo.frameCount}
          activeFrameIndex={activeFrameIndex}
          width={shpInfo.width}
          height={shpInfo.height}
          hasPairedShadows={shpInfo.hasPairedShadows}
          frameBuffers={frameBuffers}
          paletteRgba={paletteRgba}
          isPlaying={isPlaying}
          fps={fps}
          isBusy={isBusy}
          onSelectFrame={(index) => {
            setIsPlaying(false);
            setActiveFrameIndex(index);
          }}
          onTogglePlay={() => setIsPlaying((previous) => !previous)}
          onFpsChange={setFps}
          onAddFrame={() => void executeFrameOp({ type: 'addEmpty' })}
          onDuplicateFrame={() =>
            void executeFrameOp({ type: 'duplicate', index: activeFrameIndex })
          }
          onDeleteFrame={() => void executeFrameOp({ type: 'delete', index: activeFrameIndex })}
          onGenerateAutoShadow={() =>
            void executeFrameOp({ type: 'generateAutoShadow', sourceIndex: activeFrameIndex })
          }
        />
      </div>

      {/* contextual inspector (4th zone) - component */}
      <ContextualInspector
        width={shpInfo.width}
        height={shpInfo.height}
        frameCount={shpInfo.frameCount}
        activeFrameIndex={activeFrameIndex}
        hasPairedShadows={shpInfo.hasPairedShadows}
        livePixels={livePreviewPixels}
        liveRevision={liveRevision}
        frameBuffers={frameBuffers}
        paletteName={activePalette?.name ?? t('shpStudio.defaultPaletteName')}
        paletteColors={paletteColors}
        paletteRgba={paletteRgba}
        remapRgb={remapColor}
        primaryColorIndex={primaryColorIndex}
        secondaryColorIndex={secondaryColorIndex}
        background={background}
        fps={fps}
        onBackgroundChange={setBackground}
        onRemapChange={setRemapColor}
        onSelectPrimaryColor={setPrimaryColorIndex}
        onSelectSecondaryColor={setSecondaryColorIndex}
        onLoadPaletteFile={() => void handleLoadPaletteFromDisk()}
        onApplyCameoPixels={handleApplyCameoPixels}
        onRequestFrameLoad={(frameIndex) => void ensureFrameLoaded(frameIndex)}
      />

      {/* shp animation family alert - modal */}
      <ShpFamilyAlertModal
        isOpen={pendingSaveSiblings !== null}
        actionVerb={t('common.save')}
        currentFileName={shpInfo.name}
        unmodifiedSiblings={pendingSaveSiblings ?? []}
        onCancel={() => setPendingSaveSiblings(null)}
        onConfirm={handleConfirmFamilySave}
      />
    </div>
  );
}
