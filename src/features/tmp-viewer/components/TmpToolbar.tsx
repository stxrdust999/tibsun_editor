import {
  Grid3x3,
  Layers,
  Map,
  Mountain,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useTranslation } from "../../../i18n";

/** Props for the top TMP Viewer toolbar. */
export interface TmpToolbarProps {
  fileName: string;
  filePath: string | null;
  blocksX: number;
  blocksY: number;
  tileWidth: number;
  tileHeight: number;
  zoom: number;
  includeExtra: boolean;
  showZ: boolean;
  showGrid: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  onToggleExtra: () => void;
  onToggleZ: () => void;
  onToggleGrid: () => void;
}

/**
 * Top action bar for the TMP Isometric Viewer.
 * - Shows file identity, block/tile dimensions, zoom controls (`100%`–`800%` + reset),
 *   and layer toggles (`ExtraData`, `Z-Buffer`, and `Grade de Sub-tiles`).
 */
export function TmpToolbar({
  fileName,
  filePath,
  blocksX,
  blocksY,
  tileWidth,
  tileHeight,
  zoom,
  includeExtra,
  showZ,
  showGrid,
  onZoomIn,
  onZoomOut,
  onResetView,
  onToggleExtra,
  onToggleZ,
  onToggleGrid,
}: TmpToolbarProps) {
  const { t } = useTranslation();
  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-900/90 px-3">
      {/* file identity & dimensions - section */}
      <div className="flex min-w-0 items-center gap-2">
        <Map className="h-4 w-4 shrink-0 text-emerald-400" />
        <span className="truncate font-mono text-xs font-semibold text-zinc-100">
          {fileName}
        </span>
        <span className="shrink-0 rounded border border-zinc-800 bg-zinc-950/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
          {t("tmpViewer.toolbar.dimensions", {
            blocksX,
            blocksY,
            tileWidth,
            tileHeight,
          })}
        </span>
        {filePath && (
          <span
            className="hidden truncate text-[11px] text-zinc-500 xl:inline"
            title={filePath}
          >
            {filePath}
          </span>
        )}
      </div>

      {/* layer toggles & zoom controls - section */}
      <div className="flex shrink-0 items-center gap-2">
        {/* layer toggles - section */}
        <div className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950/70 p-0.5">
          {/* extra data toggle - action */}
          <button
            type="button"
            onClick={onToggleExtra}
            className={`inline-flex h-6 items-center gap-1.5 rounded px-2 text-[11px] font-medium transition-colors ${
              includeExtra
                ? "bg-emerald-500/20 text-emerald-300"
                : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
            }`}
            title={t("tmpViewer.toolbar.extraDataTitle")}
          >
            <Layers className="h-3.5 w-3.5" />
            ExtraData
          </button>

          {/* z-buffer toggle - action */}
          <button
            type="button"
            onClick={onToggleZ}
            className={`inline-flex h-6 items-center gap-1.5 rounded px-2 text-[11px] font-medium transition-colors ${
              showZ
                ? "bg-sky-500/20 text-sky-300"
                : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
            }`}
            title={t("tmpViewer.toolbar.zBufferTitle")}
          >
            <Mountain className="h-3.5 w-3.5" />
            Z-Buffer
          </button>

          {/* subtile grid toggle - action */}
          <button
            type="button"
            onClick={onToggleGrid}
            className={`inline-flex h-6 items-center gap-1.5 rounded px-2 text-[11px] font-medium transition-colors ${
              showGrid
                ? "bg-amber-500/20 text-amber-300"
                : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
            }`}
            title={t("tmpViewer.toolbar.subtileGridTitle")}
          >
            <Grid3x3 className="h-3.5 w-3.5" />
            {t("tmpViewer.toolbar.subtileGridLabel")}
          </button>
        </div>

        {/* zoom controls - section */}
        <div className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950/70 p-0.5">
          <button
            type="button"
            onClick={onZoomOut}
            disabled={zoom <= 1}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-zinc-300 transition-colors hover:bg-zinc-800 disabled:opacity-40"
            title={t("tmpViewer.toolbar.zoomOut")}
            aria-label={t("tmpViewer.toolbar.zoomOut")}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[3.25rem] text-center font-mono text-[11px] font-medium text-zinc-200">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={onZoomIn}
            disabled={zoom >= 8}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-zinc-300 transition-colors hover:bg-zinc-800 disabled:opacity-40"
            title={t("tmpViewer.toolbar.zoomIn")}
            aria-label={t("tmpViewer.toolbar.zoomIn")}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onResetView}
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            title={t("tmpViewer.toolbar.resetViewTitle")}
          >
            <RotateCcw className="h-3 w-3" />
            {t("tmpViewer.toolbar.resetLabel")}
          </button>
        </div>
      </div>
    </div>
  );
}
