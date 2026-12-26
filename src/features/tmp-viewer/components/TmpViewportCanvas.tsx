import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import { useTranslation } from "../../../i18n";
import type { TmpInfoDto, TmpRenderResult } from "../../../types/ipc";
import { hitTestTmpTile, projectTmpTiles } from "../utils/tmpGeometry";
import type { TmpPoint2D, TmpProjectedTile } from "../utils/tmpGeometry";

/** Props for the interactive 2D pixel-perfect TMP isometric viewport canvas. */
export interface TmpViewportCanvasProps {
  tmpInfo: TmpInfoDto;
  renderResult: TmpRenderResult | null;
  isRendering: boolean;
  renderError: string | null;
  zoom: number;
  showGrid: boolean;
  selectedTileIndex: number | null;
  panResetToken: number;
  onZoomChange: (nextZoom: number) => void;
  onSelectTile: (tileIndex: number | null) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const DRAG_THRESHOLD_PX = 4;

/** Draws a subtle dark checkerboard backdrop so transparent isometric edges stay clearly visible. */
function drawCheckerBackdrop(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  cellSize: number,
): void {
  context.fillStyle = "#141418";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#1c1c22";

  for (let y = 0; y < height; y += cellSize) {
    const rowParity = Math.floor(y / cellSize) % 2;
    for (let x = rowParity * cellSize; x < width; x += cellSize * 2) {
      context.fillRect(x, y, cellSize, cellSize);
    }
  }
}

/** Traces an isometric diamond path scaled by `zoom` for a single projected sub-tile. */
function traceDiamondPath(
  context: CanvasRenderingContext2D,
  projected: TmpProjectedTile,
  zoom: number,
): void {
  const topX = projected.centerX * zoom;
  const topY = projected.top * zoom;
  const rightX = (projected.left + projected.width) * zoom;
  const rightY = projected.centerY * zoom;
  const bottomX = projected.centerX * zoom;
  const bottomY = (projected.top + projected.height) * zoom;
  const leftX = projected.left * zoom;
  const leftY = projected.centerY * zoom;

  context.beginPath();
  context.moveTo(topX, topY);
  context.lineTo(rightX, rightY);
  context.lineTo(bottomX, bottomY);
  context.lineTo(leftX, leftY);
  context.closePath();
}

/**
 * Pixel-perfect 2D Canvas viewport for Tiberian Sun `.tmp` isometric terrain tiles.
 * - Blits binary RGBA buffers from `tmpRender` with `imageSmoothingEnabled = false`.
 * - Supports drag panning, wheel zoom (`100%`–`800%`), sub-tile isometric grid overlay,
 *   and direct click selection/highlighting of sub-tiles.
 */
export function TmpViewportCanvas({
  tmpInfo,
  renderResult,
  isRendering,
  renderError,
  zoom,
  showGrid,
  selectedTileIndex,
  panResetToken,
  onZoomChange,
  onSelectTile,
}: TmpViewportCanvasProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [panOffset, setPanOffset] = useState<TmpPoint2D>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredTileIndex, setHoveredTileIndex] = useState<number | null>(null);

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    didDrag: boolean;
  } | null>(null);

  /** Resets pan offset whenever the user resets the view or switches to another TMP document. */
  useEffect(() => {
    setPanOffset({ x: 0, y: 0 });
  }, [panResetToken, tmpInfo.tmpId]);

  const projectedTiles = useMemo(() => {
    if (!renderResult || renderResult.width <= 0 || renderResult.height <= 0) return [];
    return projectTmpTiles(tmpInfo, renderResult.width, renderResult.height);
  }, [renderResult, tmpInfo]);

  /** Redraws the pixel-perfect composite, sub-tile grid, and selection highlight. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || renderResult === null) return;
    if (renderResult.width <= 0 || renderResult.height <= 0) return;

    const scaledWidth = Math.max(1, Math.round(renderResult.width * zoom));
    const scaledHeight = Math.max(1, Math.round(renderResult.height * zoom));
    if (canvas.width !== scaledWidth) canvas.width = scaledWidth;
    if (canvas.height !== scaledHeight) canvas.height = scaledHeight;

    const context = canvas.getContext("2d");
    if (context === null) return;

    context.imageSmoothingEnabled = false;
    drawCheckerBackdrop(context, scaledWidth, scaledHeight, Math.max(8, Math.round(8 * zoom)));

    /** Uploads raw RGBA pixels to a 1:1 offscreen canvas so nearest-neighbor scaling stays crisp. */
    if (offscreenRef.current === null) offscreenRef.current = document.createElement("canvas");
    const offscreen = offscreenRef.current;
    if (offscreen.width !== renderResult.width) offscreen.width = renderResult.width;
    if (offscreen.height !== renderResult.height) offscreen.height = renderResult.height;

    const offscreenContext = offscreen.getContext("2d");
    if (offscreenContext !== null) {
      const expectedBytes = renderResult.width * renderResult.height * 4;
      if (renderResult.rgba.byteLength >= expectedBytes) {
        const clampedCopy = new Uint8ClampedArray(expectedBytes);
        clampedCopy.set(renderResult.rgba.subarray(0, expectedBytes));
        const imageData = new ImageData(clampedCopy, renderResult.width, renderResult.height);
        offscreenContext.putImageData(imageData, 0, 0);
        context.drawImage(offscreen, 0, 0, scaledWidth, scaledHeight);
      }
    }

    /** Draws subtle isometric diamond outlines for every valid sub-tile when the grid is active. */
    if (showGrid && projectedTiles.length > 0) {
      context.save();
      context.strokeStyle = "rgba(255, 255, 255, 0.28)";
      context.lineWidth = 1;
      for (const projected of projectedTiles) {
        traceDiamondPath(context, projected, zoom);
        context.stroke();
      }

      if (zoom >= 2) {
        context.font = `${Math.max(9, Math.min(13, Math.round(4.5 * zoom)))}px ui-monospace, monospace`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        for (const projected of projectedTiles) {
          const cx = projected.centerX * zoom;
          const cy = projected.centerY * zoom;
          context.fillStyle = "rgba(9, 9, 11, 0.75)";
          context.fillText(`#${projected.tile.index}`, cx + 1, cy + 1);
          context.fillStyle = "rgba(244, 244, 245, 0.85)";
          context.fillText(`#${projected.tile.index}`, cx, cy);
        }
      }
      context.restore();
    }

    /** Highlights hovered sub-tile subtly when not dragging. */
    if (hoveredTileIndex !== null && hoveredTileIndex !== selectedTileIndex && !isPanning) {
      const hovered = projectedTiles.find((item) => item.tile.index === hoveredTileIndex);
      if (hovered) {
        context.save();
        traceDiamondPath(context, hovered, zoom);
        context.fillStyle = "rgba(56, 189, 248, 0.14)";
        context.fill();
        context.strokeStyle = "rgba(56, 189, 248, 0.85)";
        context.lineWidth = 1.5;
        context.stroke();
        context.restore();
      }
    }

    /** Highlights the inspected/selected sub-tile with an amber diamond outline. */
    if (selectedTileIndex !== null) {
      const selected = projectedTiles.find((item) => item.tile.index === selectedTileIndex);
      if (selected) {
        context.save();
        traceDiamondPath(context, selected, zoom);
        context.fillStyle = "rgba(251, 191, 36, 0.18)";
        context.fill();
        context.strokeStyle = "rgba(251, 191, 36, 0.98)";
        context.lineWidth = 2;
        context.stroke();
        context.restore();
      }
    }
  }, [hoveredTileIndex, isPanning, projectedTiles, renderResult, selectedTileIndex, showGrid, zoom]);

  /** Maps a pointer event's client coordinates to unscaled rendered image pixel coordinates. */
  const resolveImageCoords = (clientX: number, clientY: number): TmpPoint2D | null => {
    const canvas = canvasRef.current;
    if (canvas === null || renderResult === null) return null;
    if (renderResult.width <= 0 || renderResult.height <= 0) return null;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const x = ((clientX - rect.left) / rect.width) * renderResult.width;
    const y = ((clientY - rect.top) / rect.height) * renderResult.height;
    if (x < 0 || y < 0 || x >= renderResult.width || y >= renderResult.height) return null;
    return { x, y };
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const step = event.deltaY < 0 ? 0.5 : -0.5;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round((zoom + step) * 2) / 2));
    if (nextZoom !== zoom) onZoomChange(nextZoom);
  };

  const handleViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 && event.button !== 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originPanX: panOffset.x,
      originPanY: panOffset.y,
      didDrag: event.button === 1,
    };
    if (event.button === 1) setIsPanning(true);
  };

  const handleViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragStateRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.didDrag && Math.hypot(deltaX, deltaY) >= DRAG_THRESHOLD_PX) {
      drag.didDrag = true;
      setIsPanning(true);
    }

    if (drag.didDrag)
      setPanOffset({ x: drag.originPanX + deltaX, y: drag.originPanY + deltaY });
  };

  const handleViewportPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragStateRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);

    const wasClick = !drag.didDrag && event.button === 0;
    dragStateRef.current = null;
    setIsPanning(false);

    if (!wasClick) return;
    const coords = resolveImageCoords(event.clientX, event.clientY);
    if (!coords) return;
    const hit = hitTestTmpTile(projectedTiles, coords.x, coords.y);
    if (hit) onSelectTile(hit.index);
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (isPanning) return;
    const coords = resolveImageCoords(event.clientX, event.clientY);
    if (!coords) {
      setHoveredTileIndex(null);
      return;
    }
    const hit = hitTestTmpTile(projectedTiles, coords.x, coords.y);
    setHoveredTileIndex(hit ? hit.index : null);
  };

  return (
    <div
      className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-zinc-950 select-none ${
        isPanning ? "cursor-grabbing" : "cursor-grab"
      }`}
      onWheel={handleWheel}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={handleViewportPointerUp}
      onPointerCancel={handleViewportPointerUp}
    >
      {/* rendered canvas surface - component */}
      {renderResult && renderResult.width > 0 && renderResult.height > 0 ? (
        <div
          style={{
            transform: `translate(${panOffset.x}px, ${panOffset.y}px)`,
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerMove={handleCanvasPointerMove}
            onPointerLeave={() => setHoveredTileIndex(null)}
            className="block rounded border border-zinc-800 shadow-2xl"
            style={{ imageRendering: "pixelated" }}
          />
        </div>
      ) : !isRendering && !renderError ? (
        <div className="text-xs text-zinc-500">
          {t("tmpViewer.viewport.noVisualData")}
        </div>
      ) : null}

      {/* loading overlay - component */}
      {isRendering && (
        <div className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300 shadow">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
          {t("tmpViewer.viewport.rendering")}
        </div>
      )}

      {/* error banner - component */}
      {renderError && (
        <div className="absolute top-3 right-3 max-w-sm rounded border border-red-500/40 bg-red-950/90 px-3 py-2 text-xs text-red-200 shadow">
          {t("tmpViewer.viewport.renderFailed", { error: renderError })}
        </div>
      )}

      {/* bottom viewport telemetry - section */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex items-center justify-between text-[11px] text-zinc-500">
        <span className="rounded border border-zinc-800/80 bg-zinc-950/85 px-2 py-0.5 font-mono">
          {renderResult ? `${renderResult.width}×${renderResult.height}px` : "—"} ·{" "}
          {Math.round(zoom * 100)}%
          {hoveredTileIndex !== null
            ? ` · ${t("tmpViewer.viewport.subtileHover", { index: hoveredTileIndex })}`
            : ""}
        </span>
        <span className="hidden rounded border border-zinc-800/80 bg-zinc-950/85 px-2 py-0.5 md:inline">
          {t("tmpViewer.viewport.controlsHint")}
        </span>
      </div>
    </div>
  );
}
