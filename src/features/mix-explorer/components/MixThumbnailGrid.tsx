import {
  ClipboardCopy,
  Download,
  ExternalLink,
  FolderInput,
  Hash,
  Loader2,
  Palette,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { type TranslationKey, useTranslation } from "../../../i18n";
import type { MixEntryDto, ShpThumbnailResult } from "../../../types/ipc";
import {
  formatByteSize,
  formatEntryHexId,
  getEntryDisplayName,
  getSuggestedExtractFilename,
} from "../utils/mixHelpers";
import { fetchShpThumbnailCached, getCachedShpThumbnail } from "../utils/thumbnailCache";
import { MixEntryIcon } from "./MixEntryIcon";
import {
  endExplorerDrag,
  type ExplorerDragPayload,
  startExplorerDrag,
} from "./WindowsFolderPane";

interface MixThumbnailGridProps {
  mixId: number;
  entries: MixEntryDto[];
  activePaletteId: number | null;
  selectedEntryId: number | null;
  onSelectEntry: (entry: MixEntryDto) => void;
  onActivateEntry: (entry: MixEntryDto) => void;
  onExtractEntry: (entry: MixEntryDto) => void;
}

interface ThumbnailCardProps {
  mixId: number;
  entry: MixEntryDto;
  activePaletteId: number | null;
  isSelected: boolean;
  onSelectEntry: (entry: MixEntryDto) => void;
  onActivateEntry: (entry: MixEntryDto) => void;
  onExtractEntry: (entry: MixEntryDto) => void;
}

/** Returns the primary context-menu translation key for a MIX entry, or `null` when it has no viewer. */
function getPrimaryActionKey(entry: MixEntryDto): TranslationKey | null {
  if (entry.kind === "mix") return "mixExplorer.entryList.enterMix";
  if (entry.kind === "pal") return "mixExplorer.entryList.activatePalette";
  if (
    entry.kind === "shp" ||
    entry.kind === "ini" ||
    entry.kind === "vxl" ||
    entry.kind === "tmp"
  )
    return "mixExplorer.entryList.openInStudio";
  return null;
}

/**
 * Renders a single entry card in the grid, lazily fetching and painting SHP thumbnails
 * onto an integer-pixel `<canvas>` only when the card scrolls near the viewport.
 */
function MixThumbnailCard({
  mixId,
  entry,
  activePaletteId,
  isSelected,
  onSelectEntry,
  onActivateEntry,
  onExtractEntry,
}: ThumbnailCardProps) {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isShp = entry.kind === "shp";

  const [isVisible, setIsVisible] = useState(false);
  const [thumbnail, setThumbnail] = useState<ShpThumbnailResult | null>(() =>
    isShp && activePaletteId !== null
      ? getCachedShpThumbnail(mixId, entry.id, activePaletteId)
      : null,
  );
  const [isLoadingThumbnail, setIsLoadingThumbnail] = useState(false);
  const [hasThumbnailError, setHasThumbnailError] = useState(false);

  const displayName = getEntryDisplayName(entry);
  const hexId = formatEntryHexId(entry.idHex);
  const primaryActionKey = getPrimaryActionKey(entry);
  const primaryActionLabel = primaryActionKey ? t(primaryActionKey) : null;

  /** Defers IPC thumbnail decoding until the card enters or approaches the visible scrollport. */
  useEffect(() => {
    if (!isShp) return;
    const element = cardRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      (observerEntries) => {
        if (observerEntries.some((item) => item.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [isShp]);

  /** Fetches the SHP thumbnail from cache or backend when visible and palette changes. */
  useEffect(() => {
    if (!isShp || !isVisible || activePaletteId === null) return;

    const cachedThumbnail = getCachedShpThumbnail(mixId, entry.id, activePaletteId);
    if (cachedThumbnail) {
      setThumbnail(cachedThumbnail);
      setHasThumbnailError(false);
      setIsLoadingThumbnail(false);
      return;
    }

    let isCancelled = false;
    setIsLoadingThumbnail(true);
    setHasThumbnailError(false);

    fetchShpThumbnailCached(mixId, entry.id, activePaletteId)
      .then((result) => {
        if (isCancelled) return;
        setThumbnail(result);
        setIsLoadingThumbnail(false);
      })
      .catch(() => {
        if (isCancelled) return;
        setThumbnail(null);
        setHasThumbnailError(true);
        setIsLoadingThumbnail(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [isShp, isVisible, mixId, entry.id, activePaletteId]);

  /** Paints decoded RGBA bytes onto the card canvas without interpolation blur. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !thumbnail) return;
    if (thumbnail.width === 0 || thumbnail.height === 0) return;

    const expectedByteLength = thumbnail.width * thumbnail.height * 4;
    if (thumbnail.rgba.byteLength < expectedByteLength) return;

    canvas.width = thumbnail.width;
    canvas.height = thumbnail.height;

    const context = canvas.getContext("2d");
    if (!context) return;

    context.imageSmoothingEnabled = false;
    const pixelCopy = new Uint8ClampedArray(expectedByteLength);
    pixelCopy.set(thumbnail.rgba.subarray(0, expectedByteLength));
    context.putImageData(new ImageData(pixelCopy, thumbnail.width, thumbnail.height), 0, 0);
  }, [thumbnail]);

  /** Serializes this MIX entry when dragged onto a Windows folder pane. */
  function handleDragStart(event: React.DragEvent<HTMLDivElement>) {
    const payload: ExplorerDragPayload = {
      source: "mix",
      mixId,
      entryId: entry.id,
      name: getSuggestedExtractFilename(entry),
    };
    startExplorerDrag(payload, event.dataTransfer);
  }

  const hasValidBitmap =
    thumbnail !== null &&
    thumbnail.width > 0 &&
    thumbnail.height > 0 &&
    thumbnail.rgba.byteLength >= thumbnail.width * thumbnail.height * 4;

  return (
    <ContextMenu>
      <ContextMenuTrigger>
        <div
          ref={cardRef}
          role="option"
          aria-selected={isSelected}
          draggable
          onDragStart={handleDragStart}
          onDragEnd={endExplorerDrag}
          onClick={() => onSelectEntry(entry)}
          onDoubleClick={() => onActivateEntry(entry)}
          onContextMenu={() => onSelectEntry(entry)}
          title={t("mixExplorer.entryList.entryTooltip", {
            name: displayName,
            hexId,
            size: formatByteSize(entry.size),
          })}
          className={`relative flex cursor-pointer flex-col overflow-hidden rounded border transition-colors select-none ${
            isSelected
              ? "border-amber-500/80 bg-amber-500/10"
              : "border-zinc-800 bg-zinc-900/70 hover:border-zinc-700 hover:bg-zinc-800/70"
          }`}
        >
          {/* thumbnail viewport - section */}
          <div
            className="flex h-20 w-full items-center justify-center overflow-hidden border-b border-zinc-800/80 p-1.5"
            style={{
              backgroundImage:
                "linear-gradient(45deg, #18181b 25%, transparent 25%), linear-gradient(-45deg, #18181b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #18181b 75%), linear-gradient(-45deg, transparent 75%, #18181b 75%)",
              backgroundSize: "10px 10px",
              backgroundPosition: "0 0, 0 5px, 5px -5px, -5px 0",
              backgroundColor: "#0f0f12",
            }}
          >
            {isShp && activePaletteId !== null ? (
              hasValidBitmap ? (
                <canvas
                  ref={canvasRef}
                  className="max-h-full max-w-full object-contain"
                  style={{ imageRendering: "pixelated" }}
                />
              ) : isLoadingThumbnail ? (
                <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
              ) : (
                <div className="flex flex-col items-center gap-1 text-[10px] text-zinc-500">
                  <MixEntryIcon kind={entry.kind} className="h-5 w-5" />
                  {hasThumbnailError && <span>{t("mixExplorer.entryList.noPreview")}</span>}
                </div>
              )
            ) : (
              <div className="flex flex-col items-center gap-1 text-[10px] text-zinc-500">
                <MixEntryIcon kind={entry.kind} className="h-5 w-5" />
                {isShp && activePaletteId === null && (
                  <span>{t("mixExplorer.entryList.noPalette")}</span>
                )}
              </div>
            )}
          </div>

          {/* card metadata - section */}
          <div className="flex flex-col gap-0.5 px-2 py-1.5">
            <span
              className={`truncate text-[11px] leading-tight ${
                entry.name === null
                  ? "font-mono text-zinc-400"
                  : isSelected
                    ? "font-semibold text-amber-100"
                    : "font-medium text-zinc-200"
              }`}
            >
              {displayName}
            </span>
            <div className="flex items-center justify-between text-[10px] text-zinc-500">
              <span className="uppercase">{entry.kind}</span>
              <span className="font-mono">{formatByteSize(entry.size)}</span>
            </div>
          </div>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent>
        {primaryActionLabel && (
          <ContextMenuItem onClick={() => onActivateEntry(entry)}>
            {entry.kind === "mix" ? (
              <FolderInput className="h-3.5 w-3.5 text-sky-400" />
            ) : entry.kind === "pal" ? (
              <Palette className="h-3.5 w-3.5 text-fuchsia-400" />
            ) : (
              <ExternalLink className="h-3.5 w-3.5 text-amber-400" />
            )}
            <span>{primaryActionLabel}</span>
          </ContextMenuItem>
        )}
        <ContextMenuItem onClick={() => onExtractEntry(entry)}>
          <Download className="h-3.5 w-3.5 text-zinc-400" />
          <span>{t("mixExplorer.entryList.extractSaveAs")}</span>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => void navigator.clipboard.writeText(displayName)}>
          <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
          <span>{t("mixExplorer.entryList.copyName")}</span>
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void navigator.clipboard.writeText(hexId)}>
          <Hash className="h-3.5 w-3.5 text-zinc-400" />
          <span>{t("mixExplorer.entryList.copyHexId")}</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * Responsive thumbnail grid for MIX archive entries with lazy SHP sprite decoding,
 * right-click ContextMenu actions, and drag-to-extract support.
 */
export function MixThumbnailGrid({
  mixId,
  entries,
  activePaletteId,
  selectedEntryId,
  onSelectEntry,
  onActivateEntry,
  onExtractEntry,
}: MixThumbnailGridProps) {
  const { t } = useTranslation();

  if (entries.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-zinc-500">
        {t("mixExplorer.entryList.emptyFiltered")}
      </div>
    );
  }

  return (
    <div
      className="flex-1 overflow-y-auto p-2"
      role="listbox"
      aria-label={t("mixExplorer.entryList.gridAria")}
    >
      <div className="grid grid-cols-2 gap-2">
        {entries.map((entry) => (
          <MixThumbnailCard
            key={`${mixId}-${entry.id}`}
            mixId={mixId}
            entry={entry}
            activePaletteId={activePaletteId}
            isSelected={selectedEntryId === entry.id}
            onSelectEntry={onSelectEntry}
            onActivateEntry={onActivateEntry}
            onExtractEntry={onExtractEntry}
          />
        ))}
      </div>
    </div>
  );
}
