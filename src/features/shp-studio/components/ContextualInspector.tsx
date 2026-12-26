import { ChevronDown, ChevronRight, FolderOpen, ImagePlus, Palette, Play, Pause, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useTranslation } from '../../../i18n';
import type { TranslationKey } from '../../../i18n';
import {
  CAMEO_HEIGHT,
  CAMEO_WIDTH,
  applyCameoTemplate,
  importAndQuantizeCameoImage,
} from '../utils/cameoTemplates';
import type { CameoBadgeStyle, CameoTemplateOptions } from '../utils/cameoTemplates';
import {
  REMAP_PRESETS,
  drawBackdropOnCanvas,
  renderIndicesToRgba,
  rgbToHex,
} from '../utils/pixelTools';
import type { PreviewBackground } from '../utils/pixelTools';

/** Props for the 4th-zone Contextual Inspector on the right side of SHP Studio. */
export interface ContextualInspectorProps {
  width: number;
  height: number;
  frameCount: number;
  activeFrameIndex: number;
  hasPairedShadows: boolean;
  livePixels: Uint8Array | null;
  liveRevision: number;
  frameBuffers: ReadonlyMap<number, Uint8Array>;
  paletteName: string;
  paletteColors: readonly [number, number, number][];
  paletteRgba: Uint8ClampedArray;
  remapRgb: readonly [number, number, number] | null;
  primaryColorIndex: number;
  secondaryColorIndex: number;
  background: PreviewBackground;
  fps: number;
  onBackgroundChange: (background: PreviewBackground) => void;
  onRemapChange: (rgb: [number, number, number] | null) => void;
  onSelectPrimaryColor: (index: number) => void;
  onSelectSecondaryColor: (index: number) => void;
  onLoadPaletteFile: () => void;
  onApplyCameoPixels: (nextPixels: Uint8Array) => void;
  onRequestFrameLoad: (frameIndex: number) => void;
}

const BACKGROUND_OPTIONS: readonly { id: PreviewBackground; labelKey: TranslationKey }[] = [
  { id: 'checker', labelKey: 'shpStudio.backgrounds.checker' },
  { id: 'black', labelKey: 'shpStudio.backgrounds.black' },
  { id: 'temperate', labelKey: 'shpStudio.backgrounds.temperate' },
  { id: 'snow', labelKey: 'shpStudio.backgrounds.snow' },
];

const REMAP_PRESET_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  original: 'shpStudio.remapPresets.original',
  'gdi-gold': 'shpStudio.remapPresets.gdiGold',
  'nod-red': 'shpStudio.remapPresets.nodRed',
  blue: 'shpStudio.remapPresets.blue',
  green: 'shpStudio.remapPresets.green',
};

/**
 * Right-side Contextual Inspector (4th Workbench zone) for SHP Studio.
 * - Card 1: Real-time Live Preview (1:1 / 2:1) updating on every painted pixel, with independent animation toggle,
 *   isometric terrain backdrops, and faction house-remap selector.
 * - Card 2: Interactive 256-color palette (16x16 grid) highlighting index 0 (transparent) and 16..31 (remap).
 * - Card 3: Cameo Studio with native TS presets (bevel, text bar, bitmap text, veteran/elite badge) and PNG import.
 */
export function ContextualInspector({
  width,
  height,
  frameCount,
  activeFrameIndex,
  hasPairedShadows,
  livePixels,
  liveRevision,
  frameBuffers,
  paletteName,
  paletteColors,
  paletteRgba,
  remapRgb,
  primaryColorIndex,
  secondaryColorIndex,
  background,
  fps,
  onBackgroundChange,
  onRemapChange,
  onSelectPrimaryColor,
  onSelectSecondaryColor,
  onLoadPaletteFile,
  onApplyCameoPixels,
  onRequestFrameLoad,
}: ContextualInspectorProps) {
  const { t } = useTranslation();
  const isCameoDimension = width === CAMEO_WIDTH && height === CAMEO_HEIGHT;

  const [previewScale, setPreviewScale] = useState<1 | 2>(2);
  const [animateInPreview, setAnimateInPreview] = useState(false);
  const [previewAnimFrame, setPreviewAnimFrame] = useState(activeFrameIndex);
  const [hoveredPaletteIndex, setHoveredPaletteIndex] = useState<number | null>(null);

  const [cameoExpanded, setCameoExpanded] = useState(isCameoDimension);
  const [cameoOptions, setCameoOptions] = useState<CameoTemplateOptions>({
    bevel: true,
    textBar: true,
    labelText: 'TITAN',
    badge: 'none',
  });
  const [lockRemapOnImport, setLockRemapOnImport] = useState(true);
  const [cameoStatus, setCameoStatus] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const cameoFileInputRef = useRef<HTMLInputElement | null>(null);

  /** Auto-expands Cameo Studio whenever the opened SHP matches the 60x48 cameo standard. */
  useEffect(() => {
    if (isCameoDimension) setCameoExpanded(true);
  }, [isCameoDimension]);

  /** Independent preview animation loop so the user can inspect motion while painting a static frame. */
  useEffect(() => {
    if (!animateInPreview || frameCount <= 1) return;
    const spriteLimit = hasPairedShadows ? Math.max(1, Math.floor(frameCount / 2)) : frameCount;
    const intervalMs = Math.max(33, Math.round(1000 / Math.max(1, fps)));

    const timerId = window.setInterval(() => {
      setPreviewAnimFrame((previous) => {
        const nextFrame = (previous + 1) % spriteLimit;
        if (!frameBuffers.has(nextFrame)) onRequestFrameLoad(nextFrame);
        return nextFrame;
      });
    }, intervalMs);

    return () => window.clearInterval(timerId);
  }, [animateInPreview, fps, frameBuffers, frameCount, hasPairedShadows, onRequestFrameLoad]);

  /** Renders the Live Preview 1:1 or 2:1 canvas synchronously whenever pixels or preview settings change. */
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (canvas === null || width <= 0 || height <= 0) return;

    const scaledWidth = width * previewScale;
    const scaledHeight = height * previewScale;
    const viewportWidth = Math.max(120, scaledWidth + 16);
    const viewportHeight = Math.max(96, scaledHeight + 16);

    if (canvas.width !== viewportWidth) canvas.width = viewportWidth;
    if (canvas.height !== viewportHeight) canvas.height = viewportHeight;

    const context = canvas.getContext('2d');
    if (context === null) return;

    context.imageSmoothingEnabled = false;
    drawBackdropOnCanvas(context, viewportWidth, viewportHeight, background);

    const sourceBuffer = animateInPreview
      ? frameBuffers.get(previewAnimFrame) ?? livePixels
      : livePixels;

    if (sourceBuffer === null || sourceBuffer.length !== width * height) return;

    if (offscreenPreviewRef.current === null) {
      offscreenPreviewRef.current = document.createElement('canvas');
    }
    const offscreen = offscreenPreviewRef.current;
    if (offscreen.width !== width) offscreen.width = width;
    if (offscreen.height !== height) offscreen.height = height;

    const offscreenContext = offscreen.getContext('2d');
    if (offscreenContext === null) return;

    const rgba = renderIndicesToRgba(sourceBuffer, paletteRgba);
    const imageData = new ImageData(new Uint8ClampedArray(rgba), width, height);
    offscreenContext.putImageData(imageData, 0, 0);

    const drawX = Math.floor((viewportWidth - scaledWidth) / 2);
    const drawY = Math.floor((viewportHeight - scaledHeight) / 2);
    context.drawImage(offscreen, drawX, drawY, scaledWidth, scaledHeight);
  }, [
    animateInPreview,
    background,
    frameBuffers,
    height,
    livePixels,
    liveRevision,
    paletteRgba,
    previewAnimFrame,
    previewScale,
    width,
  ]);

  const handleApplyCameoTemplate = (): void => {
    if (livePixels === null) return;
    const composited = applyCameoTemplate(livePixels, width, height, paletteColors, cameoOptions);
    onApplyCameoPixels(composited);
    setCameoStatus(t('shpStudio.cameo.statusTemplateApplied'));
  };

  const handleCameoImageImport = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const selectedFile = event.target.files?.[0];
    event.target.value = '';
    if (!selectedFile) return;

    try {
      setCameoStatus(t('shpStudio.cameo.statusQuantizing'));
      const quantized = await importAndQuantizeCameoImage(
        selectedFile,
        width,
        height,
        paletteColors,
        lockRemapOnImport,
      );
      const composited = applyCameoTemplate(quantized, width, height, paletteColors, cameoOptions);
      onApplyCameoPixels(composited);
      setCameoStatus(
        t('shpStudio.cameo.statusBackgroundApplied', {
          fileName: selectedFile.name,
          width,
          height,
        }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setCameoStatus(t('shpStudio.cameo.statusImportError', { message }));
    }
  };

  const inspectedIndex = hoveredPaletteIndex ?? primaryColorIndex;
  const inspectedColor = paletteColors[inspectedIndex] ?? [0, 0, 0];
  const inspectedHex = rgbToHex(inspectedColor);

  const isRemapSelected = (presetRgb: [number, number, number] | null): boolean => {
    if (presetRgb === null) return remapRgb === null;
    if (remapRgb === null) return false;
    return (
      presetRgb[0] === remapRgb[0] &&
      presetRgb[1] === remapRgb[1] &&
      presetRgb[2] === remapRgb[2]
    );
  };

  return (
    <aside className="flex w-80 shrink-0 flex-col gap-2.5 overflow-y-auto border-l border-zinc-800 bg-zinc-900/95 p-2.5 text-xs text-zinc-200 select-none">
      {/* live preview - section */}
      <section className="rounded-md border border-zinc-800 bg-zinc-950/90 p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
            {t('shpStudio.inspector.livePreview', { scale: previewScale })}
          </h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPreviewScale(1)}
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                previewScale === 1
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                  : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              1×
            </button>
            <button
              type="button"
              onClick={() => setPreviewScale(2)}
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                previewScale === 2
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                  : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              2×
            </button>
            <button
              type="button"
              disabled={frameCount <= 1}
              onClick={() => setAnimateInPreview((previous) => !previous)}
              title={t('shpStudio.inspector.animateTitle')}
              className={`ml-1 flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] disabled:opacity-40 ${
                animateInPreview
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                  : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {animateInPreview ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{t('shpStudio.inspector.animateLabel')}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-center overflow-hidden rounded border border-zinc-800 bg-zinc-900">
          <canvas
            ref={previewCanvasRef}
            style={{ imageRendering: 'pixelated' }}
            className="max-h-48 max-w-full"
          />
        </div>

        {/* backdrop selector - section */}
        <div className="mt-2 flex items-center justify-between gap-1">
          <span className="text-[10px] text-zinc-400">{t('shpStudio.inspector.backgroundLabel')}</span>
          <div className="flex flex-wrap gap-1">
            {BACKGROUND_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onBackgroundChange(option.id)}
                className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                  background === option.id
                    ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                    : 'bg-zinc-800/80 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t(option.labelKey)}
              </button>
            ))}
          </div>
        </div>

        {/* faction remap selector - section */}
        <div className="mt-2 border-t border-zinc-800/80 pt-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] text-zinc-400">
              {t('shpStudio.inspector.factionRemapLabel')}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {REMAP_PRESETS.map((preset) => {
              const selected = isRemapSelected(preset.rgb);
              const presetLabelKey = REMAP_PRESET_LABEL_KEYS[preset.id];
              const presetLabel = presetLabelKey ? t(presetLabelKey) : preset.label;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={presetLabel}
                  onClick={() => onRemapChange(preset.rgb)}
                  className={`flex flex-col items-center gap-0.5 rounded border p-1 text-[9px] transition-colors ${
                    selected
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600'
                  }`}
                >
                  <span
                    className="h-2.5 w-full rounded-xs border border-black/40"
                    style={{ backgroundColor: preset.swatchHex }}
                  />
                  <span className="truncate">{presetLabel.split(' ')[0]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* palette 256 colors - section */}
      <section className="rounded-md border border-zinc-800 bg-zinc-950/90 p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5 truncate">
            <Palette className="h-3.5 w-3.5 text-amber-400" />
            <h3 className="truncate text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
              {t('shpStudio.inspector.paletteTitle', { name: paletteName })}
            </h3>
          </div>
          <button
            type="button"
            onClick={onLoadPaletteFile}
            title={t('shpStudio.inspector.loadPaletteTitle')}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700"
          >
            <FolderOpen className="h-3 w-3" />
            <span>{t('shpStudio.inspector.loadPaletteLabel')}</span>
          </button>
        </div>

        {/* primary and secondary swatch readout - section */}
        <div className="mb-2 flex items-center justify-between rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 font-mono text-[10px]">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1" title={t('shpStudio.inspector.primaryColorTitle')}>
              <span
                className="inline-block h-3.5 w-3.5 rounded-xs border border-zinc-400"
                style={{
                  backgroundColor:
                    primaryColorIndex === 0
                      ? 'transparent'
                      : rgbToHex(paletteColors[primaryColorIndex] ?? [0, 0, 0]),
                }}
              />
              <span>P:{primaryColorIndex}</span>
            </span>
            <span className="flex items-center gap-1" title={t('shpStudio.inspector.secondaryColorTitle')}>
              <span
                className="inline-block h-3.5 w-3.5 rounded-xs border border-zinc-500"
                style={{
                  backgroundColor:
                    secondaryColorIndex === 0
                      ? 'transparent'
                      : rgbToHex(paletteColors[secondaryColorIndex] ?? [0, 0, 0]),
                }}
              />
              <span>S:{secondaryColorIndex}</span>
            </span>
          </div>
          <div className="text-right text-zinc-400">
            #{inspectedIndex} {inspectedIndex === 0 ? 'TRANSP' : inspectedHex}
            {inspectedIndex >= 16 && inspectedIndex <= 31 && (
              <span className="ml-1 text-amber-400">[REMAP]</span>
            )}
          </div>
        </div>

        {/* 16x16 palette grid - component */}
        <div
          className="grid grid-cols-16 gap-px rounded border border-zinc-800 bg-zinc-900 p-1"
          onMouseLeave={() => setHoveredPaletteIndex(null)}
        >
          {Array.from({ length: 256 }, (_, colorIndex) => {
            const rgb = paletteColors[colorIndex] ?? [0, 0, 0];
            const hex = rgbToHex(rgb);
            const isPrimary = colorIndex === primaryColorIndex;
            const isSecondary = colorIndex === secondaryColorIndex;
            const isRemapRange = colorIndex >= 16 && colorIndex <= 31;
            const isTransparent = colorIndex === 0;

            return (
              <button
                key={colorIndex}
                type="button"
                title={
                  isTransparent
                    ? t('shpStudio.inspector.paletteIndexTransparent')
                    : `${t('shpStudio.inspector.paletteIndexTooltip', { index: colorIndex, hex })}${
                        isRemapRange ? t('shpStudio.inspector.paletteIndexRemapSuffix') : ''
                      }`
                }
                onMouseEnter={() => setHoveredPaletteIndex(colorIndex)}
                onClick={() => onSelectPrimaryColor(colorIndex)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onSelectSecondaryColor(colorIndex);
                }}
                style={{
                  backgroundColor: isTransparent ? '#18181b' : hex,
                }}
                className={`relative aspect-square w-full transition-transform hover:z-10 hover:scale-125 ${
                  isPrimary
                    ? 'z-10 ring-2 ring-white'
                    : isSecondary
                      ? 'z-10 ring-1 ring-sky-400'
                      : isRemapRange
                        ? 'ring-1 ring-amber-400/70'
                        : ''
                }`}
              >
                {isTransparent && (
                  <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]" />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-1.5 flex items-center justify-between text-[10px] text-zinc-500">
          <span>{t('shpStudio.inspector.legendTransparent')}</span>
          <span className="text-amber-400/80">{t('shpStudio.inspector.legendRemap')}</span>
        </div>
      </section>

      {/* cameo studio - section */}
      <section
        className={`rounded-md border p-2.5 ${
          isCameoDimension
            ? 'border-amber-500/50 bg-amber-950/15'
            : 'border-zinc-800 bg-zinc-950/90'
        }`}
      >
        <button
          type="button"
          onClick={() => setCameoExpanded((previous) => !previous)}
          className="flex w-full items-center justify-between text-left"
        >
          <div className="flex items-center gap-1.5">
            {cameoExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            <h3 className="text-[11px] font-semibold tracking-wide text-zinc-200 uppercase">
              {t('shpStudio.cameo.title')}
            </h3>
          </div>
          {isCameoDimension && (
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
              60×48 TS
            </span>
          )}
        </button>

        {cameoExpanded && (
          <div className="mt-2.5 space-y-2 border-t border-zinc-800/80 pt-2">
            {/* cameo toggles - section */}
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cameoOptions.bevel}
                  onChange={(event) =>
                    setCameoOptions((previous) => ({ ...previous, bevel: event.target.checked }))
                  }
                  className="accent-amber-500"
                />
                <span>{t('shpStudio.cameo.bevel')}</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cameoOptions.textBar}
                  onChange={(event) =>
                    setCameoOptions((previous) => ({ ...previous, textBar: event.target.checked }))
                  }
                  className="accent-amber-500"
                />
                <span>{t('shpStudio.cameo.textBar')}</span>
              </label>
            </div>

            {/* cameo label text - field */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] text-zinc-400">
                {t('shpStudio.cameo.labelText')}
              </label>
              <input
                type="text"
                maxLength={14}
                value={cameoOptions.labelText}
                onChange={(event) =>
                  setCameoOptions((previous) => ({
                    ...previous,
                    labelText: event.target.value.toUpperCase(),
                  }))
                }
                placeholder={t('shpStudio.cameo.labelPlaceholder')}
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100 uppercase focus:border-amber-500 focus:outline-none"
              />
            </div>

            {/* cameo badge selector - field */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-zinc-400">{t('shpStudio.cameo.badgeLabel')}</span>
              <select
                value={cameoOptions.badge}
                onChange={(event) =>
                  setCameoOptions((previous) => ({
                    ...previous,
                    badge: event.target.value as CameoBadgeStyle,
                  }))
                }
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="none">{t('common.none')}</option>
                <option value="veteran">{t('shpStudio.cameo.badgeVeteran')}</option>
                <option value="elite">{t('shpStudio.cameo.badgeElite')}</option>
              </select>
            </div>

            {/* cameo actions - section */}
            <div className="flex flex-col gap-1.5 pt-1">
              <button
                type="button"
                onClick={handleApplyCameoTemplate}
                className="w-full rounded bg-amber-600/90 px-2.5 py-1.5 text-[11px] font-medium text-zinc-950 hover:bg-amber-500"
              >
                {t('shpStudio.cameo.applyTemplate')}
              </button>

              <label className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                <input
                  type="checkbox"
                  checked={lockRemapOnImport}
                  onChange={(event) => setLockRemapOnImport(event.target.checked)}
                  className="accent-amber-500"
                />
                <span>{t('shpStudio.cameo.lockRemapOnImport')}</span>
              </label>

              <input
                ref={cameoFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleCameoImageImport}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => cameoFileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
              >
                <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
                <span>{t('shpStudio.cameo.importBackground', { width, height })}</span>
              </button>
            </div>

            {cameoStatus !== null && (
              <p className="rounded bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300">
                {cameoStatus}
              </p>
            )}
          </div>
        )}
      </section>
    </aside>
  );
}
