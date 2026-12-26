import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react';
import { useTranslation } from '../../../i18n';
import {
  drawBackdropOnCanvas,
  drawLineOnBuffer,
  drawRectangleOnBuffer,
  floodFillBuffer,
  renderIndicesToRgba,
  setPixelIndex,
} from '../utils/pixelTools';
import type { DrawingTool, PreviewBackground } from '../utils/pixelTools';

/** Props for the interactive 2D pixel-perfect SHP editing canvas. */
export interface PixelCanvasProps {
  width: number;
  height: number;
  pixels: Uint8Array | null;
  previousFramePixels: Uint8Array | null;
  pairedShadowPixels: Uint8Array | null;
  paletteRgba: Uint8ClampedArray;
  activeTool: DrawingTool;
  primaryColorIndex: number;
  secondaryColorIndex: number;
  zoom: number;
  showGrid: boolean;
  onionSkin: boolean;
  showPairedShadow: boolean;
  background: PreviewBackground;
  onZoomChange: (nextZoom: number) => void;
  onPickColor: (colorIndex: number, isSecondary: boolean) => void;
  onLivePixelsChange: (liveBuffer: Uint8Array) => void;
  onCommitStroke: (previousPixels: Uint8Array, nextPixels: Uint8Array) => void;
}

interface Point2D {
  x: number;
  y: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 32;

/**
 * Pixel-perfect 2D editing viewport operating directly on a palette-indexed `Uint8Array`.
 * - Zero-latency painting via direct ImageData blitting with `imageSmoothingEnabled = false`.
 * - Supports Space+drag or middle-mouse pan, wheel zoom (100%..3200%), auto pixel grid, onion skin, and paired shadow overlay.
 */
export function PixelCanvas({
  width,
  height,
  pixels,
  previousFramePixels,
  pairedShadowPixels,
  paletteRgba,
  activeTool,
  primaryColorIndex,
  secondaryColorIndex,
  zoom,
  showGrid,
  onionSkin,
  showPairedShadow,
  background,
  onZoomChange,
  onPickColor,
  onLivePixelsChange,
  onCommitStroke,
}: PixelCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  /** Offscreen sprite canvases reused across renders to keep pointermove painting allocation-free. */
  const spriteOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const overlayOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const rgbaScratchRef = useRef<Uint8ClampedArray | undefined>(undefined);

  /** Mutable stroke state tracked in refs for synchronous pointermove updates. */
  const isDrawingRef = useRef(false);
  const strokeStartBufferRef = useRef<Uint8Array | null>(null);
  const workingBufferRef = useRef<Uint8Array | null>(null);
  const strokeOriginRef = useRef<Point2D | null>(null);
  const lastPointRef = useRef<Point2D | null>(null);
  const activePaintIndexRef = useRef<number>(primaryColorIndex);
  const strokeChangedRef = useRef(false);

  const [panOffset, setPanOffset] = useState<Point2D>({ x: 0, y: 0 });
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ pointerX: number; pointerY: number; originX: number; originY: number } | null>(null);
  const [hoverPixel, setHoverPixel] = useState<Point2D | null>(null);
  const [renderRevision, setRenderRevision] = useState(0);

  /** Tracks Spacebar state globally for Photoshop/Aseprite-style hand panning. */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      event.preventDefault();
      setIsSpacePressed(true);
    };

    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') setIsSpacePressed(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  /** Renders an indexed buffer into an offscreen 1:1 canvas for crisp scaled blitting. */
  const blitIndexedToOffscreen = useCallback(
    (
      buffer: Uint8Array,
      targetRef: { current: HTMLCanvasElement | null },
      customPaletteRgba?: Uint8ClampedArray,
    ): HTMLCanvasElement | null => {
      if (width <= 0 || height <= 0) return null;
      if (targetRef.current === null) targetRef.current = document.createElement('canvas');
      const offscreen = targetRef.current;
      if (offscreen.width !== width) offscreen.width = width;
      if (offscreen.height !== height) offscreen.height = height;

      const offscreenContext = offscreen.getContext('2d');
      if (offscreenContext === null) return null;

      const paletteToUse = customPaletteRgba ?? paletteRgba;
      const rgba = renderIndicesToRgba(buffer, paletteToUse, rgbaScratchRef.current);
      rgbaScratchRef.current = rgba;
      const imageData = new ImageData(new Uint8ClampedArray(rgba), width, height);
      offscreenContext.putImageData(imageData, 0, 0);
      return offscreen;
    },
    [height, paletteRgba, width],
  );

  /** Redraws the scaled main viewport whenever pixels, overlays, zoom, or hover change. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || width <= 0 || height <= 0) return;

    const scaledWidth = Math.max(1, Math.round(width * zoom));
    const scaledHeight = Math.max(1, Math.round(height * zoom));
    if (canvas.width !== scaledWidth) canvas.width = scaledWidth;
    if (canvas.height !== scaledHeight) canvas.height = scaledHeight;

    const context = canvas.getContext('2d');
    if (context === null) return;

    context.imageSmoothingEnabled = false;
    drawBackdropOnCanvas(context, scaledWidth, scaledHeight, background);

    /** Draws paired shadow overlay (frame + N/2) in translucent dark tint behind the active sprite. */
    if (showPairedShadow && pairedShadowPixels !== null) {
      const shadowCanvas = blitIndexedToOffscreen(pairedShadowPixels, overlayOffscreenRef);
      if (shadowCanvas !== null) {
        context.save();
        context.globalAlpha = 0.45;
        context.drawImage(shadowCanvas, 0, 0, scaledWidth, scaledHeight);
        context.restore();
      }
    }

    /** Draws onion skin (previous frame) in translucent ghost tint for animation alignment. */
    if (onionSkin && previousFramePixels !== null) {
      const onionCanvas = blitIndexedToOffscreen(previousFramePixels, overlayOffscreenRef);
      if (onionCanvas !== null) {
        context.save();
        context.globalAlpha = 0.32;
        context.drawImage(onionCanvas, 0, 0, scaledWidth, scaledHeight);
        context.restore();
      }
    }

    /** Draws the active frame (or live stroke working buffer during pointermove). */
    const activeBuffer = isDrawingRef.current ? workingBufferRef.current : pixels;
    if (activeBuffer !== null) {
      const spriteCanvas = blitIndexedToOffscreen(activeBuffer, spriteOffscreenRef);
      if (spriteCanvas !== null) {
        context.drawImage(spriteCanvas, 0, 0, scaledWidth, scaledHeight);
      }
    }

    /** Draws 1px pixel grid overlay when enabled and zoom makes cells distinguishable. */
    if (showGrid && zoom >= 4) {
      context.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      context.lineWidth = 1;
      context.beginPath();
      for (let x = 1; x < width; x += 1) {
        const lineX = Math.floor(x * zoom) + 0.5;
        context.moveTo(lineX, 0);
        context.lineTo(lineX, scaledHeight);
      }
      for (let y = 1; y < height; y += 1) {
        const lineY = Math.floor(y * zoom) + 0.5;
        context.moveTo(0, lineY);
        context.lineTo(scaledWidth, lineY);
      }
      context.stroke();
    }

    /** Highlights hovered pixel cell with a crisp 1px outline. */
    if (hoverPixel !== null && !isSpacePressed && !isPanning) {
      context.strokeStyle = 'rgba(251, 191, 36, 0.9)';
      context.lineWidth = 1;
      context.strokeRect(
        Math.floor(hoverPixel.x * zoom) + 0.5,
        Math.floor(hoverPixel.y * zoom) + 0.5,
        Math.max(1, Math.floor(zoom) - 1),
        Math.max(1, Math.floor(zoom) - 1),
      );
    }
  }, [
    background,
    blitIndexedToOffscreen,
    height,
    hoverPixel,
    isPanning,
    isSpacePressed,
    onionSkin,
    pairedShadowPixels,
    pixels,
    previousFramePixels,
    renderRevision,
    showGrid,
    showPairedShadow,
    width,
    zoom,
  ]);

  /** Maps a pointer event to integer sprite pixel coordinates `(x, y)`. */
  const resolvePixelCoords = (event: ReactPointerEvent<HTMLCanvasElement>): Point2D | null => {
    const canvas = canvasRef.current;
    if (canvas === null || width <= 0 || height <= 0) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * width);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * height);
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return { x, y };
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.25 : 0.8;
    const rawNext = zoom * factor;
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(rawNext * 10) / 10));
    onZoomChange(clamped);
  };

  const handleContainerPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button === 1 || (isSpacePressed && event.button === 0)) {
      event.preventDefault();
      setIsPanning(true);
      panStartRef.current = {
        pointerX: event.clientX,
        pointerY: event.clientY,
        originX: panOffset.x,
        originY: panOffset.y,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const handleContainerPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!isPanning || panStartRef.current === null) return;
    const deltaX = event.clientX - panStartRef.current.pointerX;
    const deltaY = event.clientY - panStartRef.current.pointerY;
    setPanOffset({
      x: panStartRef.current.originX + deltaX,
      y: panStartRef.current.originY + deltaY,
    });
  };

  const handleContainerPointerUp = (): void => {
    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
    }
  };

  const handleCanvasPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (isSpacePressed || event.button === 1 || pixels === null) return;
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault();

    const coords = resolvePixelCoords(event);
    if (coords === null) return;

    const isSecondary = event.button === 2;

    if (activeTool === 'eyedropper') {
      const pickedIndex = pixels[coords.y * width + coords.x];
      onPickColor(pickedIndex, isSecondary);
      return;
    }

    const paintIndex =
      activeTool === 'eraser' ? 0 : isSecondary ? secondaryColorIndex : primaryColorIndex;

    if (activeTool === 'fill') {
      const before = new Uint8Array(pixels);
      const after = new Uint8Array(pixels);
      const changed = floodFillBuffer(after, width, height, coords.x, coords.y, paintIndex);
      if (changed) {
        onLivePixelsChange(after);
        onCommitStroke(before, after);
      }
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    const snapshot = new Uint8Array(pixels);
    const working = new Uint8Array(pixels);

    isDrawingRef.current = true;
    strokeStartBufferRef.current = snapshot;
    workingBufferRef.current = working;
    strokeOriginRef.current = coords;
    lastPointRef.current = coords;
    activePaintIndexRef.current = paintIndex;
    strokeChangedRef.current = false;

    if (activeTool === 'pencil' || activeTool === 'eraser') {
      const modified = setPixelIndex(working, width, height, coords.x, coords.y, paintIndex);
      if (modified) strokeChangedRef.current = true;
    } else if (activeTool === 'line' || activeTool === 'rectangle') {
      setPixelIndex(working, width, height, coords.x, coords.y, paintIndex);
      strokeChangedRef.current = true;
    }

    onLivePixelsChange(working);
    setRenderRevision((previous) => previous + 1);
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const coords = resolvePixelCoords(event);
    setHoverPixel(coords);

    if (!isDrawingRef.current || coords === null || workingBufferRef.current === null) return;

    const paintIndex = activePaintIndexRef.current;

    if (activeTool === 'pencil' || activeTool === 'eraser') {
      const previousPoint = lastPointRef.current ?? coords;
      drawLineOnBuffer(
        workingBufferRef.current,
        width,
        height,
        previousPoint.x,
        previousPoint.y,
        coords.x,
        coords.y,
        paintIndex,
      );
      lastPointRef.current = coords;
      strokeChangedRef.current = true;
    } else if (
      (activeTool === 'line' || activeTool === 'rectangle') &&
      strokeStartBufferRef.current !== null &&
      strokeOriginRef.current !== null
    ) {
      /** Restores the clean pre-stroke snapshot before rasterizing the live geometric preview. */
      workingBufferRef.current.set(strokeStartBufferRef.current);
      if (activeTool === 'line') {
        drawLineOnBuffer(
          workingBufferRef.current,
          width,
          height,
          strokeOriginRef.current.x,
          strokeOriginRef.current.y,
          coords.x,
          coords.y,
          paintIndex,
        );
      } else {
        drawRectangleOnBuffer(
          workingBufferRef.current,
          width,
          height,
          strokeOriginRef.current.x,
          strokeOriginRef.current.y,
          coords.x,
          coords.y,
          paintIndex,
          event.shiftKey,
        );
      }
      strokeChangedRef.current = true;
    }

    onLivePixelsChange(workingBufferRef.current);
    setRenderRevision((previous) => previous + 1);
  };

  const handleCanvasPointerUp = (): void => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    const before = strokeStartBufferRef.current;
    const after = workingBufferRef.current;
    const didChange = strokeChangedRef.current;

    strokeStartBufferRef.current = null;
    workingBufferRef.current = null;
    strokeOriginRef.current = null;
    lastPointRef.current = null;
    strokeChangedRef.current = false;

    if (didChange && before !== null && after !== null) {
      onCommitStroke(before, new Uint8Array(after));
    }
    setRenderRevision((previous) => previous + 1);
  };

  const hoveredIndex =
    hoverPixel !== null && pixels !== null ? pixels[hoverPixel.y * width + hoverPixel.x] : null;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handleContainerPointerDown}
      onPointerMove={handleContainerPointerMove}
      onPointerUp={handleContainerPointerUp}
      className={`relative flex flex-1 items-center justify-center overflow-hidden bg-zinc-950 select-none ${
        isPanning ? 'cursor-grabbing' : isSpacePressed ? 'cursor-grab' : 'cursor-crosshair'
      }`}
    >
      {/* pixel viewport - section */}
      <div
        style={{ transform: `translate(${panOffset.x}px, ${panOffset.y}px)` }}
        className="relative shadow-2xl ring-1 ring-zinc-700/80"
      >
        <canvas
          ref={canvasRef}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerLeave={() => setHoverPixel(null)}
          style={{ imageRendering: 'pixelated' }}
          className="block"
        />
      </div>

      {/* cursor telemetry - section */}
      <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-3 rounded border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 font-mono text-[11px] text-zinc-400">
        <span>
          {width}×{height}px
        </span>
        {hoverPixel !== null && (
          <span>
            X:{hoverPixel.x} Y:{hoverPixel.y}
          </span>
        )}
        {hoveredIndex !== null && (
          <span>{t('shpStudio.canvas.indexLabel', { index: hoveredIndex })}</span>
        )}
        <span className="text-zinc-500">{t('shpStudio.canvas.panZoomHint')}</span>
      </div>
    </div>
  );
}
