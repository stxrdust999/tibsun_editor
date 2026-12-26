import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "../../i18n";
import { openFileDialog, tmpRender } from "../../services/tauri/commands";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { TmpRenderResult } from "../../types/ipc";
import { TmpInspector } from "./components/TmpInspector";
import { TmpToolbar } from "./components/TmpToolbar";
import { TmpViewportCanvas } from "./components/TmpViewportCanvas";

/** Props for the main TMP Isometric Viewer. */
export interface TmpViewerProps {
  tmpId: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const DEFAULT_ZOOM = 2;

/**
 * Full-featured Tiberian Sun Isometric Terrain (`.tmp`) Viewer combining a layer/zoom toolbar,
 * pixel-perfect 2D Canvas viewport with sub-tile selection, and the 4th-zone Contextual Inspector.
 */
export function TmpViewer({ tmpId }: TmpViewerProps) {
  const { t } = useTranslation();
  const tmpDocument = useWorkbenchStore((state) => state.tmpDocuments[tmpId]);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const palettes = usePaletteStore((state) => state.palettes);
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const activePalette = usePaletteStore((state) => state.activePalette);
  const selectPalette = usePaletteStore((state) => state.selectPalette);
  const loadPaletteFile = usePaletteStore((state) => state.loadPaletteFile);
  const loadDefaultPalettes = usePaletteStore((state) => state.loadDefaultPalettes);

  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [panResetToken, setPanResetToken] = useState(0);
  const [includeExtra, setIncludeExtra] = useState(true);
  const [showZ, setShowZ] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [selectedTileIndex, setSelectedTileIndex] = useState<number | null>(null);

  const [renderResult, setRenderResult] = useState<TmpRenderResult | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const renderRequestIdRef = useRef(0);

  /** Ensures default palettes are bootstrapped when opening a TMP directly. */
  useEffect(() => {
    if (activePaletteId === null) void loadDefaultPalettes();
  }, [activePaletteId, loadDefaultPalettes]);

  /** Selects the first valid sub-tile whenever switching to a new TMP document. */
  useEffect(() => {
    if (!tmpDocument || tmpDocument.tiles.length === 0) {
      setSelectedTileIndex(null);
      return;
    }
    setSelectedTileIndex(tmpDocument.tiles[0].index);
  }, [tmpId, tmpDocument]);

  /** Fetches the composite RGBA image from Rust over binary IPC whenever render options change. */
  useEffect(() => {
    if (!tmpDocument || activePaletteId === null) return;

    const requestId = renderRequestIdRef.current + 1;
    renderRequestIdRef.current = requestId;
    setIsRendering(true);
    setRenderError(null);

    void tmpRender(tmpId, activePaletteId, includeExtra, showZ)
      .then((result) => {
        if (renderRequestIdRef.current !== requestId) return;
        setRenderResult(result);
        setIsRendering(false);
      })
      .catch((error: unknown) => {
        if (renderRequestIdRef.current !== requestId) return;
        const message = String(error);
        setRenderError(message);
        setIsRendering(false);
        addLog(
          "error",
          "TMP",
          t("tmpViewer.logs.renderError", { name: tmpDocument.name, message }),
        );
      });
  }, [activePaletteId, addLog, includeExtra, showZ, t, tmpDocument, tmpId]);

  /** Registers viewer keyboard shortcuts (`0` reset, `E` ExtraData, `Z` Z-Buffer, `G` Grid). */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const isEditableTarget =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");
      if (isEditableTarget) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === "0") {
        setZoom(DEFAULT_ZOOM);
        setPanResetToken((previous) => previous + 1);
      } else if (key === "e") setIncludeExtra((previous) => !previous);
      else if (key === "z") setShowZ((previous) => !previous);
      else if (key === "g") setShowGrid((previous) => !previous);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const selectedTile = useMemo(() => {
    if (!tmpDocument || selectedTileIndex === null) return null;
    return tmpDocument.tiles.find((tile) => tile.index === selectedTileIndex) ?? null;
  }, [selectedTileIndex, tmpDocument]);

  const handleZoomIn = useCallback((): void => {
    setZoom((previous) => Math.min(MAX_ZOOM, Math.round((previous + 1) * 2) / 2));
  }, []);

  const handleZoomOut = useCallback((): void => {
    setZoom((previous) => Math.max(MIN_ZOOM, Math.round((previous - 1) * 2) / 2));
  }, []);

  const handleResetView = useCallback((): void => {
    setZoom(DEFAULT_ZOOM);
    setPanResetToken((previous) => previous + 1);
  }, []);

  const handleLoadPaletteFromDisk = useCallback(async (): Promise<void> => {
    const selected = await openFileDialog({
      title: t("tmpViewer.dialogs.loadPaletteTitle"),
      filters: [{ name: t("tmpViewer.dialogs.paletteFilterName"), extensions: ["pal"] }],
    });
    if (typeof selected === "string") await loadPaletteFile(selected);
  }, [loadPaletteFile, t]);

  if (!tmpDocument) {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        {t("tmpViewer.notFound", { tmpId })}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-zinc-950">
      {/* main tmp viewport column - section */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* tmp toolbar - component */}
        <TmpToolbar
          fileName={tmpDocument.name}
          filePath={tmpDocument.path}
          blocksX={tmpDocument.blocksX}
          blocksY={tmpDocument.blocksY}
          tileWidth={tmpDocument.tileWidth}
          tileHeight={tmpDocument.tileHeight}
          zoom={zoom}
          includeExtra={includeExtra}
          showZ={showZ}
          showGrid={showGrid}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetView={handleResetView}
          onToggleExtra={() => setIncludeExtra((previous) => !previous)}
          onToggleZ={() => setShowZ((previous) => !previous)}
          onToggleGrid={() => setShowGrid((previous) => !previous)}
        />

        {/* isometric 2d canvas - component */}
        <TmpViewportCanvas
          tmpInfo={tmpDocument}
          renderResult={renderResult}
          isRendering={isRendering}
          renderError={renderError}
          zoom={zoom}
          showGrid={showGrid}
          selectedTileIndex={selectedTileIndex}
          panResetToken={panResetToken}
          onZoomChange={setZoom}
          onSelectTile={setSelectedTileIndex}
        />
      </div>

      {/* contextual inspector (4th zone) - component */}
      <TmpInspector
        tmpInfo={tmpDocument}
        selectedTile={selectedTile}
        palettes={palettes}
        activePalette={activePalette}
        onSelectTile={setSelectedTileIndex}
        onSelectPalette={(palId) => void selectPalette(palId)}
        onLoadPaletteFromDisk={() => void handleLoadPaletteFromDisk()}
      />
    </div>
  );
}
