import {
  AlertCircle,
  Box,
  ExternalLink,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useTranslation } from "../../../i18n";
import {
  shpClose,
  shpOpenFile,
  shpOpenFromMix,
  shpRenderFrame,
  vxlClose,
  vxlGetSectionVoxels,
  vxlOpenFile,
  vxlOpenFromMix,
} from "../../../services/tauri/commands";
import {
  type DualPreviewAsset,
  type ShpPreviewBackgroundMode,
  type ShpPreviewScaleMode,
  useMixStore,
} from "../../../stores/useMixStore";
import { usePaletteStore } from "../../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../../stores/useWorkbenchStore";
import type { RgbTuple, ShpInfoDto, VxlInfoDto } from "../../../types/ipc";
import {
  computeTsNormalLighting,
  decodeVoxelBuffer,
  resolveVoxelRgb,
  type VoxelCellData,
} from "../../vxl-studio/utils/tsNormals";
import { formatByteSize } from "../utils/mixHelpers";

const SHP_ZOOM_STEPS = [0.5, 1, 1.5, 2, 3, 4, 6, 8] as const;

interface LoadedSectionVoxels {
  index: number;
  cx: number;
  cy: number;
  cz: number;
  cells: VoxelCellData[];
}

interface DualAssetPreviewPaneProps {
  asset: DualPreviewAsset | null;
}

const DEFAULT_FALLBACK_PALETTE_COLORS: readonly RgbTuple[] = [];
const PREVIEW_FRAME_INTERVAL_MS = 140;

/** Finds the index in `SHP_ZOOM_STEPS` closest to the provided scale factor. */
function resolveNearestZoomStepIndex(scale: number): number {
  let nearestIndex = 0;
  let smallestDelta = Math.abs(SHP_ZOOM_STEPS[0] - scale);

  for (let index = 1; index < SHP_ZOOM_STEPS.length; index += 1) {
    const delta = Math.abs(SHP_ZOOM_STEPS[index] - scale);
    if (delta < smallestDelta) {
      smallestDelta = delta;
      nearestIndex = index;
    }
  }

  return nearestIndex;
}

/** Builds inline background style for the SHP canvas container. */
function getCanvasBackgroundStyle(backgroundMode: ShpPreviewBackgroundMode): CSSProperties {
  if (backgroundMode === "temperate") {
    return {
      backgroundColor: "#4b5d3f",
      backgroundImage:
        "linear-gradient(45deg, rgba(255,255,255,0.04) 25%, transparent 25%), " +
        "linear-gradient(-45deg, rgba(255,255,255,0.04) 25%, transparent 25%), " +
        "linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.04) 75%), " +
        "linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.04) 75%)",
      backgroundSize: "16px 16px",
      backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
    };
  }

  if (backgroundMode === "checker") {
    return {
      backgroundColor: "#26282e",
      backgroundImage:
        "linear-gradient(45deg, #32353e 25%, transparent 25%), " +
        "linear-gradient(-45deg, #32353e 25%, transparent 25%), " +
        "linear-gradient(45deg, transparent 75%, #32353e 75%), " +
        "linear-gradient(-45deg, transparent 75%, #32353e 75%)",
      backgroundSize: "12px 12px",
      backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0",
    };
  }

  return { backgroundColor: "#090a0c" };
}

/** Builds a stable identity key for a preview asset selection. */
function getAssetKey(asset: DualPreviewAsset): string {
  if (asset.source === "mix") return `mix:${asset.mixId}:${asset.entryId}:${asset.kind}`;
  return `file:${asset.path}:${asset.kind}`;
}

/** Renders the sidebar preview pane for `.shp` sprites and `.vxl` 3D voxel models selected in Dual Explorer. */
export function DualAssetPreviewPane({ asset }: DualAssetPreviewPaneProps) {
  const { t } = useTranslation();

  if (asset === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-4 text-center">
        <Layers className="mb-2 h-7 w-7 text-[var(--color-text-muted)] opacity-50" />
        <p className="text-xs leading-relaxed text-[var(--color-text-muted)]">
          {t("mixExplorer.empty.noAssetSelectedDescription")}
        </p>
      </div>
    );
  }

  const assetKey = getAssetKey(asset);
  if (asset.kind === "shp") return <ShpAssetPreview key={assetKey} asset={asset} />;
  return <VxlAssetPreview key={assetKey} asset={asset} />;
}

/** Self-contained SHP sprite preview with animation controls and studio handoff. */
function ShpAssetPreview({ asset }: { asset: DualPreviewAsset }) {
  const { t } = useTranslation();
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const remapColor = usePaletteStore((state) => state.remapColor);
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const scaleMode = useMixStore((state) => state.shpPreviewScaleMode);
  const setScaleMode = useMixStore((state) => state.setShpPreviewScaleMode);
  const backgroundMode = useMixStore((state) => state.shpPreviewBackgroundMode);
  const setBackgroundMode = useMixStore((state) => state.setShpPreviewBackgroundMode);
  const dualPreviewRevision = useMixStore((state) => state.dualPreviewRevision);

  const [shpInfo, setShpInfo] = useState<ShpInfoDto | null>(null);
  const [frameIndex, setFrameIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const transferredToTabRef = useRef(false);

  /** Loads the SHP document on mount and closes it on unmount unless opened in a tab. */
  useEffect(() => {
    let cancelled = false;
    let loadedShpId: number | null = null;
    transferredToTabRef.current = false;

    async function loadDocument() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const openedInfo =
          asset.source === "mix"
            ? await shpOpenFromMix(asset.mixId, asset.entryId)
            : await shpOpenFile(asset.path);

        if (cancelled) {
          void shpClose(openedInfo.shpId);
          return;
        }

        loadedShpId = openedInfo.shpId;
        setShpInfo(openedInfo);
        setFrameIndex(0);
        setIsPlaying(false);
      } catch (error) {
        if (!cancelled)
          setErrorMessage(t("mixExplorer.preview.loadShpError", { error: String(error) }));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      if (loadedShpId !== null && !transferredToTabRef.current) void shpClose(loadedShpId);
    };
  }, [asset, dualPreviewRevision, t]);

  /** Advances the active frame index when playback is enabled. */
  useEffect(() => {
    if (!isPlaying || !shpInfo || shpInfo.frameCount <= 1) return;

    const timerId = window.setInterval(() => {
      setFrameIndex((previousIndex) => (previousIndex + 1) % shpInfo.frameCount);
    }, PREVIEW_FRAME_INTERVAL_MS);

    return () => window.clearInterval(timerId);
  }, [isPlaying, shpInfo]);

  /** Renders the active SHP frame onto the pixel-perfect canvas whenever frame, palette, or remap changes. */
  useEffect(() => {
    if (!shpInfo || activePaletteId === null) return;
    let cancelled = false;

    async function renderActiveFrame() {
      if (!shpInfo || activePaletteId === null) return;
      try {
        const rgbaBytes = await shpRenderFrame(
          shpInfo.shpId,
          frameIndex,
          activePaletteId,
          remapColor,
        );
        if (cancelled) return;

        const canvasElement = canvasRef.current;
        if (!canvasElement) return;

        canvasElement.width = shpInfo.width;
        canvasElement.height = shpInfo.height;

        const context = canvasElement.getContext("2d");
        if (!context) return;

        context.imageSmoothingEnabled = false;
        const imageData = new ImageData(
          new Uint8ClampedArray(rgbaBytes),
          shpInfo.width,
          shpInfo.height,
        );
        context.putImageData(imageData, 0, 0);
      } catch (error) {
        if (!cancelled)
          setErrorMessage(t("mixExplorer.preview.renderFrameError", { error: String(error) }));
      }
    }

    void renderActiveFrame();

    return () => {
      cancelled = true;
    };
  }, [shpInfo, frameIndex, activePaletteId, remapColor, t]);

  /** Intercepts mouse wheel on the SHP viewport to step zoom without scrolling the sidebar. */
  useEffect(() => {
    const viewportElement = viewportRef.current;
    if (!viewportElement) return;

    const resolveCurrentScale = (mode: ShpPreviewScaleMode): number => {
      if (typeof mode === "number") return mode;
      if (!canvasRef.current || !shpInfo || shpInfo.width <= 0) return 1;
      const renderedWidth = canvasRef.current.getBoundingClientRect().width;
      return renderedWidth > 0 ? renderedWidth / shpInfo.width : 1;
    };

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.deltaY === 0) return;

      const direction = event.deltaY < 0 ? 1 : -1;
      const previousMode = useMixStore.getState().shpPreviewScaleMode;
      const nearestIndex = resolveNearestZoomStepIndex(resolveCurrentScale(previousMode));
      const nextIndex = Math.min(
        SHP_ZOOM_STEPS.length - 1,
        Math.max(0, nearestIndex + direction),
      );
      setScaleMode(SHP_ZOOM_STEPS[nextIndex]);
    };

    viewportElement.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewportElement.removeEventListener("wheel", handleWheel);
  }, [setScaleMode, shpInfo]);

  /** Resets SHP preview zoom back to `"auto"` on `Ctrl+0`. */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const targetTag = (event.target as HTMLElement | null)?.tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") return;
      if ((event.ctrlKey || event.metaKey) && event.key === "0") {
        event.preventDefault();
        setScaleMode("auto");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [setScaleMode]);

  const handleOpenInStudio = useCallback(() => {
    if (!shpInfo) return;
    transferredToTabRef.current = true;
    const source =
      asset.source === "mix" ? { mixId: asset.mixId, entryId: asset.entryId } : undefined;
    openShpTab(shpInfo, source);
  }, [asset, openShpTab, shpInfo]);

  const canvasDimensionStyle = useMemo<CSSProperties>(() => {
    if (!shpInfo) return { imageRendering: "pixelated" };
    if (typeof scaleMode === "number") {
      return {
        imageRendering: "pixelated",
        width: `${Math.round(shpInfo.width * scaleMode)}px`,
        height: `${Math.round(shpInfo.height * scaleMode)}px`,
        flexShrink: 0,
      };
    }
    return {
      imageRendering: "pixelated",
      maxWidth: "100%",
      maxHeight: "100%",
      objectFit: "contain",
    };
  }, [scaleMode, shpInfo]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* controls - toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--color-border)] px-2.5 py-1.5">
        <div className="flex items-center gap-1">
          <div className="flex items-center gap-0.5 rounded bg-[var(--color-bg-panel)] p-0.5">
            {(
              [
                [1, "1×"],
                [2, "2×"],
                ["auto", t("mixExplorer.preview.scaleAuto")],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={String(mode)}
                type="button"
                onClick={() => setScaleMode(mode)}
                title={mode === "auto" ? t("mixExplorer.preview.scaleAutoTitle") : undefined}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                  scaleMode === mode
                    ? "bg-[var(--color-accent)] text-white"
                    : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {scaleMode !== "auto" && (
            <span className="rounded bg-[var(--color-accent)]/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--color-accent)]">
              {scaleMode}×
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 rounded bg-[var(--color-bg-panel)] p-0.5">
          {(
            [
              ["temperate", t("mixExplorer.preview.bgTemperate")],
              ["checker", t("mixExplorer.preview.bgChecker")],
              ["black", t("mixExplorer.preview.bgBlack")],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setBackgroundMode(mode)}
              className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                backgroundMode === mode
                  ? "bg-[var(--color-bg-hover)] text-[var(--color-text-primary)] font-medium"
                  : "text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* viewport - canvas */}
      <div
        ref={viewportRef}
        className="relative flex min-h-0 flex-1 overflow-hidden"
        style={getCanvasBackgroundStyle(backgroundMode)}
      >
        <div className="flex h-full w-full items-center justify-center overflow-auto p-3">
          {isLoading && (
            <div className="flex items-center gap-1.5 rounded bg-black/60 px-2.5 py-1.5 text-xs text-white">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t("mixExplorer.preview.loadingShp")}</span>
            </div>
          )}

          {!isLoading && errorMessage && (
            <div className="flex max-w-full flex-col items-center gap-1 rounded border border-red-500/40 bg-red-950/70 p-2.5 text-center text-xs text-red-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="break-words">{errorMessage}</span>
            </div>
          )}

          {!isLoading && !errorMessage && shpInfo && (
            <canvas ref={canvasRef} style={canvasDimensionStyle} />
          )}
        </div>

        <span className="pointer-events-none absolute right-2 bottom-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[9px] text-white/75">
          {t("mixExplorer.preview.scrollZoomHint")}
        </span>
      </div>

      {/* playback - bar */}
      {shpInfo && shpInfo.frameCount > 1 && (
        <div className="flex items-center gap-2 border-t border-[var(--color-border)] bg-[var(--color-bg-panel)] px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setIsPlaying((previous) => !previous)}
            title={
              isPlaying
                ? t("mixExplorer.preview.pauseAnimation")
                : t("mixExplorer.preview.playAnimation")
            }
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]"
          >
            {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          </button>
          <input
            type="range"
            min={0}
            max={shpInfo.frameCount - 1}
            value={frameIndex}
            onChange={(event) => {
              setIsPlaying(false);
              setFrameIndex(Number(event.target.value));
            }}
            className="h-1 flex-1 accent-[var(--color-accent)]"
          />
          <span className="shrink-0 font-mono text-[10px] text-[var(--color-text-secondary)]">
            #{frameIndex + 1}/{shpInfo.frameCount}
          </span>
        </div>
      )}

      {/* metadata - footer */}
      <div className="space-y-2 border-t border-[var(--color-border)] bg-[var(--color-bg-sidebar)] p-2.5">
        <div className="space-y-1 text-[11px]">
          <p className="truncate font-medium text-[var(--color-text-primary)]" title={asset.name}>
            {asset.name}
          </p>
          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[var(--color-text-secondary)]">
            {shpInfo && (
              <>
                <span>
                  {shpInfo.width}×{shpInfo.height}
                </span>
                <span>{t("mixExplorer.preview.framesCount", { count: shpInfo.frameCount })}</span>
                {shpInfo.hasPairedShadows && (
                  <span className="text-[var(--color-accent)]">
                    {t("mixExplorer.preview.pairedShadows")}
                  </span>
                )}
              </>
            )}
            <span>{formatByteSize(asset.size)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={!shpInfo || isLoading}
          onClick={handleOpenInStudio}
          className="flex w-full items-center justify-center gap-1.5 rounded bg-[var(--color-accent)] px-2.5 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{t("mixExplorer.preview.openInShpStudio")}</span>
        </button>
      </div>
    </div>
  );
}

/** Self-contained Three.js Voxel 3D preview with OrbitControls and studio handoff. */
function VxlAssetPreview({ asset }: { asset: DualPreviewAsset }) {
  const { t, locale } = useTranslation();
  const activePalette = usePaletteStore((state) => state.activePalette);
  const remapColor = usePaletteStore((state) => state.remapColor);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const dualPreviewRevision = useMixStore((state) => state.dualPreviewRevision);

  const [vxlInfo, setVxlInfo] = useState<VxlInfoDto | null>(null);
  const [sectionsData, setSectionsData] = useState<LoadedSectionVoxels[]>([]);
  const [autoRotate, setAutoRotate] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const transferredToTabRef = useRef(false);
  const autoRotateRef = useRef(autoRotate);
  const resetCameraFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  /** Loads the VXL document and all section voxel buffers, closing on unmount unless transferred. */
  useEffect(() => {
    let cancelled = false;
    let loadedVxlId: number | null = null;
    transferredToTabRef.current = false;

    async function loadDocument() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const openedInfo =
          asset.source === "mix"
            ? await vxlOpenFromMix(asset.mixId, asset.entryId)
            : await vxlOpenFile(asset.path);

        if (cancelled) {
          void vxlClose(openedInfo.vxlId);
          return;
        }

        loadedVxlId = openedInfo.vxlId;
        const loadedSections: LoadedSectionVoxels[] = [];

        for (const section of openedInfo.sections) {
          const packedBytes = await vxlGetSectionVoxels(openedInfo.vxlId, section.index);
          if (cancelled) {
            void vxlClose(openedInfo.vxlId);
            return;
          }

          loadedSections.push({
            index: section.index,
            cx: section.cx,
            cy: section.cy,
            cz: section.cz,
            cells: decodeVoxelBuffer(packedBytes),
          });
        }

        setVxlInfo(openedInfo);
        setSectionsData(loadedSections);
      } catch (error) {
        if (!cancelled)
          setErrorMessage(t("mixExplorer.preview.loadVxlError", { error: String(error) }));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      if (loadedVxlId !== null && !transferredToTabRef.current) void vxlClose(loadedVxlId);
    };
  }, [asset, dualPreviewRevision, t]);

  /** Builds and runs the Three.js scene whenever voxel data, palette, or remap color changes. */
  useEffect(() => {
    const containerElement = containerRef.current;
    if (!containerElement || sectionsData.length === 0) return;

    const paletteColors = activePalette?.colors ?? DEFAULT_FALLBACK_PALETTE_COLORS;
    const width = Math.max(1, containerElement.clientWidth);
    const height = Math.max(1, containerElement.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x161920);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 2000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    containerElement.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enableZoom = true;
    controls.zoomSpeed = 1.1;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 2.0;

    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    const disposables: Array<{ dispose: () => void }> = [geometry, material];
    const bounds = new THREE.Box3();
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();

    let totalRendered = 0;
    for (const section of sectionsData) {
      totalRendered += section.cells.length;
    }

    if (totalRendered > 0) {
      const instancedMesh = new THREE.InstancedMesh(geometry, material, totalRendered);
      let instanceIndex = 0;

      for (const section of sectionsData) {
        const halfX = section.cx / 2;
        const halfY = section.cy / 2;
        const halfZ = section.cz / 2;

        for (const cell of section.cells) {
          /** Map VXL Z-up coordinates to Three.js Y-up space centered around origin. */
          const posX = cell.x - halfX + 0.5;
          const posY = cell.z - halfZ + 0.5;
          const posZ = cell.y - halfY + 0.5;

          matrix.makeTranslation(posX, posY, posZ);
          instancedMesh.setMatrixAt(instanceIndex, matrix);

          const baseRgb = resolveVoxelRgb(cell.color, paletteColors, remapColor);
          const lightFactor = computeTsNormalLighting(cell.normal);
          color.setRGB(
            Math.min(1, (baseRgb[0] / 255) * lightFactor),
            Math.min(1, (baseRgb[1] / 255) * lightFactor),
            Math.min(1, (baseRgb[2] / 255) * lightFactor),
          );
          instancedMesh.setColorAt(instanceIndex, color);

          bounds.expandByPoint(new THREE.Vector3(posX, posY, posZ));
          instanceIndex += 1;
        }
      }

      instancedMesh.instanceMatrix.needsUpdate = true;
      if (instancedMesh.instanceColor) instancedMesh.instanceColor.needsUpdate = true;
      scene.add(instancedMesh);
    }

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    if (!bounds.isEmpty()) {
      bounds.getCenter(center);
      bounds.getSize(size);
    }

    const maxExtent = Math.max(size.x, size.y, size.z, 8);
    controls.minDistance = Math.max(2, maxExtent * 0.45);
    controls.maxDistance = maxExtent * 8;
    camera.far = Math.max(2000, maxExtent * 20);
    camera.updateProjectionMatrix();

    const applyDefaultCamera = () => {
      controls.target.copy(center);
      camera.position.set(
        center.x + maxExtent * 1.4,
        center.y + maxExtent * 1.05,
        center.z + maxExtent * 1.4,
      );
      controls.update();
    };

    applyDefaultCamera();
    resetCameraFnRef.current = applyDefaultCamera;

    /** Prevents wheel zoom on the 3D viewport from scrolling the parent sidebar. */
    const handleViewportWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    containerElement.addEventListener("wheel", handleViewportWheel, { passive: false });

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.max(1, Math.floor(entry.contentRect.width));
      const nextHeight = Math.max(1, Math.floor(entry.contentRect.height));
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
    });
    resizeObserver.observe(containerElement);

    let animationFrameId = 0;
    const animate = () => {
      animationFrameId = window.requestAnimationFrame(animate);
      controls.autoRotate = autoRotateRef.current;
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      containerElement.removeEventListener("wheel", handleViewportWheel);
      resizeObserver.disconnect();
      resetCameraFnRef.current = null;
      controls.dispose();
      for (const item of disposables) item.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === containerElement)
        containerElement.removeChild(renderer.domElement);
    };
  }, [sectionsData, activePalette, remapColor]);

  const totalVoxelCount = useMemo(() => {
    if (!vxlInfo) return 0;
    return vxlInfo.sections.reduce((accumulator, section) => accumulator + section.voxelCount, 0);
  }, [vxlInfo]);

  const handleOpenInStudio = useCallback(() => {
    if (!vxlInfo) return;
    transferredToTabRef.current = true;
    const source =
      asset.source === "mix" ? { mixId: asset.mixId, entryId: asset.entryId } : undefined;
    openVxlTab(vxlInfo, source);
  }, [asset, openVxlTab, vxlInfo]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* controls - toolbar */}
      <div className="flex items-center justify-between gap-1.5 border-b border-[var(--color-border)] px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => setAutoRotate((previous) => !previous)}
          className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
            autoRotate
              ? "bg-[var(--color-accent)] text-white"
              : "bg-[var(--color-bg-panel)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
          }`}
        >
          <RefreshCw className="h-3 w-3" />
          <span>{t("mixExplorer.preview.autoRotate")}</span>
        </button>

        <button
          type="button"
          onClick={() => resetCameraFnRef.current?.()}
          title={t("mixExplorer.preview.resetCameraTitle")}
          className="flex items-center gap-1 rounded bg-[var(--color-bg-panel)] px-2 py-0.5 text-[10px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
        >
          <RotateCcw className="h-3 w-3" />
          <span>{t("mixExplorer.preview.resetCameraLabel")}</span>
        </button>
      </div>

      {/* viewport - 3d */}
      <div className="relative min-h-0 flex-1 bg-[#161920]">
        <div ref={containerRef} className="h-full w-full" />

        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <div className="flex items-center gap-1.5 rounded bg-black/70 px-2.5 py-1.5 text-xs text-white">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t("mixExplorer.preview.loadingVxl")}</span>
            </div>
          </div>
        )}

        {!isLoading && errorMessage && (
          <div className="absolute inset-0 flex items-center justify-center p-3">
            <div className="flex max-w-full flex-col items-center gap-1 rounded border border-red-500/40 bg-red-950/80 p-2.5 text-center text-xs text-red-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="break-words">{errorMessage}</span>
            </div>
          </div>
        )}

        {!isLoading && !errorMessage && vxlInfo && totalVoxelCount === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-[var(--color-text-muted)]">
            <Box className="h-6 w-6 opacity-50" />
            <span>{t("mixExplorer.preview.noVoxels")}</span>
          </div>
        )}

        <span className="pointer-events-none absolute right-2 bottom-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[9px] text-white/75">
          {t("mixExplorer.preview.scrollZoomHint")}
        </span>
      </div>

      {/* metadata - footer */}
      <div className="space-y-2 border-t border-[var(--color-border)] bg-[var(--color-bg-sidebar)] p-2.5">
        <div className="space-y-1 text-[11px]">
          <p className="truncate font-medium text-[var(--color-text-primary)]" title={asset.name}>
            {asset.name}
          </p>
          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[var(--color-text-secondary)]">
            {vxlInfo && (
              <>
                <span>
                  {t("mixExplorer.preview.sectionsCount", { count: vxlInfo.sections.length })}
                </span>
                <span>
                  {t("mixExplorer.preview.voxelsCount", {
                    count: totalVoxelCount.toLocaleString(locale),
                  })}
                </span>
                {vxlInfo.hasHva && <span className="text-[var(--color-accent)]">HVA</span>}
              </>
            )}
            <span>{formatByteSize(asset.size)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={!vxlInfo || isLoading}
          onClick={handleOpenInStudio}
          className="flex w-full items-center justify-center gap-1.5 rounded bg-[var(--color-accent)] px-2.5 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{t("mixExplorer.preview.openInVxlStudio")}</span>
        </button>
      </div>
    </div>
  );
}
