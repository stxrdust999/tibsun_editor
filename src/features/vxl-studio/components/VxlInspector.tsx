import {
  Box,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Layers,
  Palette,
  Pause,
  Play,
  SkipBack,
} from 'lucide-react';
import { useState } from 'react';
import { type TranslationKey, useTranslation } from '../../../i18n';
import { REMAP_PRESETS } from '../../../stores/usePaletteStore';
import type {
  PaletteSummaryDto,
  RgbTuple,
  VxlSectionMetaDto,
} from '../../../types/ipc';
import { resolveVoxelRgb, rgbToHex } from '../utils/tsNormals';

/** Props for the 4th-zone Contextual Inspector on the right side of Voxel Studio 3D. */
export interface VxlInspectorProps {
  sections: readonly VxlSectionMetaDto[];
  activeSectionIndex: number;
  hiddenSections: ReadonlySet<number>;
  hasHva: boolean;
  hvaFrameCount: number;
  hvaFrame: number;
  isPlayingHva: boolean;
  hvaFps: number;
  palettes: readonly PaletteSummaryDto[];
  activePaletteId: number | null;
  paletteName: string;
  paletteColors: readonly RgbTuple[];
  remapColor: RgbTuple | null;
  selectedColorIndex: number;
  onSelectSection: (sectionIndex: number) => void;
  onToggleSectionVisibility: (sectionIndex: number) => void;
  onTogglePlayHva: () => void;
  onChangeHvaFrame: (frameIndex: number) => void;
  onChangeHvaFps: (fps: number) => void;
  onLoadHva: () => void;
  onSelectPalette: (palId: number) => void;
  onLoadPaletteFile: () => void;
  onSelectRemap: (rgb: RgbTuple | null) => void;
  onSelectColorIndex: (colorIndex: number) => void;
}

/** Maps `REMAP_PRESETS` identifiers to their localized VXL Studio translation keys. */
const REMAP_PRESET_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  original: 'vxlStudio.remapPresets.original',
  'gdi-gold': 'vxlStudio.remapPresets.gdiGold',
  'nod-red': 'vxlStudio.remapPresets.nodRed',
  blue: 'vxlStudio.remapPresets.blue',
  green: 'vxlStudio.remapPresets.green',
};

/** Swatch preview hex colors aligned with `REMAP_PRESETS` from `usePaletteStore`. */
function getRemapSwatchHex(rgb: RgbTuple | null): string {
  if (rgb === null) return '#94a3b8';
  return rgbToHex(rgb);
}

/**
 * Right-side Contextual Inspector (4th Workbench zone) for Voxel Studio 3D.
 * - Card 1: Model sections list with dimensions, voxel counts, active selection, and visibility toggle.
 * - Card 2: Skeletal `.hva` animation player with Play/Pause, frame scrubber, FPS selector, and `.hva` loader.
 * - Card 3: 256-color palette grid (16x16) and Tiberian Sun faction remap (`16..31`) with real-time 3D preview.
 */
export function VxlInspector({
  sections,
  activeSectionIndex,
  hiddenSections,
  hasHva,
  hvaFrameCount,
  hvaFrame,
  isPlayingHva,
  hvaFps,
  palettes,
  activePaletteId,
  paletteName,
  paletteColors,
  remapColor,
  selectedColorIndex,
  onSelectSection,
  onToggleSectionVisibility,
  onTogglePlayHva,
  onChangeHvaFrame,
  onChangeHvaFps,
  onLoadHva,
  onSelectPalette,
  onLoadPaletteFile,
  onSelectRemap,
  onSelectColorIndex,
}: VxlInspectorProps) {
  const { t, locale } = useTranslation();
  const [hoveredPaletteIndex, setHoveredPaletteIndex] = useState<number | null>(null);

  const inspectedIndex = hoveredPaletteIndex ?? selectedColorIndex;
  const inspectedRgb = resolveVoxelRgb(inspectedIndex, paletteColors, remapColor);
  const inspectedHex = rgbToHex(inspectedRgb);

  const isRemapSelected = (presetRgb: RgbTuple | null): boolean => {
    if (presetRgb === null) return remapColor === null;
    if (remapColor === null) return false;
    return (
      presetRgb[0] === remapColor[0] &&
      presetRgb[1] === remapColor[1] &&
      presetRgb[2] === remapColor[2]
    );
  };

  return (
    <aside className="flex w-80 shrink-0 flex-col gap-2.5 overflow-y-auto border-l border-zinc-800 bg-zinc-900/95 p-2.5 text-xs text-zinc-200 select-none">
      {/* model sections - section */}
      <section className="rounded-md border border-zinc-800 bg-zinc-950/90 p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-amber-400" />
            <h3 className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
              {t('vxlStudio.inspector.sectionsTitle', { count: sections.length })}
            </h3>
          </div>
        </div>

        <div className="flex max-h-44 flex-col gap-1 overflow-y-auto pr-0.5">
          {sections.map((section) => {
            const isActive = section.index === activeSectionIndex;
            const isHidden = hiddenSections.has(section.index);
            return (
              <div
                key={section.index}
                className={`flex items-center justify-between gap-1.5 rounded border px-2 py-1.5 transition-colors ${
                  isActive
                    ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                    : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSection(section.index)}
                  className="flex min-w-0 flex-1 flex-col text-left"
                >
                  <span className="flex items-center gap-1.5 truncate font-medium">
                    <Box className="h-3 w-3 shrink-0 text-amber-400/80" />
                    <span className="truncate">
                      {section.name || t('vxlStudio.inspector.sectionFallback', { index: section.index })}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {t('vxlStudio.inspector.sectionMeta', {
                      cx: section.cx,
                      cy: section.cy,
                      cz: section.cz,
                      voxels: section.voxelCount.toLocaleString(locale),
                    })}
                  </span>
                </button>

                <button
                  type="button"
                  title={
                    isHidden
                      ? t('vxlStudio.inspector.showSectionTitle')
                      : t('vxlStudio.inspector.hideSectionTitle')
                  }
                  onClick={() => onToggleSectionVisibility(section.index)}
                  className={`rounded p-1 transition-colors ${
                    isHidden
                      ? 'text-zinc-600 hover:bg-zinc-800 hover:text-zinc-300'
                      : 'text-zinc-300 hover:bg-zinc-800 hover:text-amber-300'
                  }`}
                >
                  {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* hva skeletal animation player - section */}
      <section className="rounded-md border border-zinc-800 bg-zinc-950/90 p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Film className="h-3.5 w-3.5 text-emerald-400" />
            <h3 className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
              {t('vxlStudio.inspector.hvaTitle')}
            </h3>
          </div>
          {hasHva && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
              {hvaFrame + 1}/{Math.max(1, hvaFrameCount)}
            </span>
          )}
        </div>

        {hasHva && hvaFrameCount > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={hvaFrameCount <= 1}
                onClick={onTogglePlayHva}
                className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                  isPlayingHva
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                }`}
              >
                {isPlayingHva ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{isPlayingHva ? t('vxlStudio.inspector.pause') : t('vxlStudio.inspector.play')}</span>
              </button>

              <button
                type="button"
                title={t('vxlStudio.inspector.resetFrameTitle')}
                onClick={() => onChangeHvaFrame(0)}
                className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>

              <select
                aria-label={t('vxlStudio.inspector.hvaFpsAria')}
                value={hvaFps}
                onChange={(event) => onChangeHvaFps(Number(event.target.value))}
                className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 font-mono text-[10px] text-zinc-200 focus:border-amber-500 focus:outline-none"
              >
                <option value={8}>8 FPS</option>
                <option value={12}>12 FPS</option>
                <option value={15}>15 FPS</option>
                <option value={24}>24 FPS</option>
              </select>
            </div>

            {/* frame scrubber - field */}
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={Math.max(0, hvaFrameCount - 1)}
                value={Math.min(hvaFrame, Math.max(0, hvaFrameCount - 1))}
                onChange={(event) => onChangeHvaFrame(Number(event.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>

            <button
              type="button"
              onClick={onLoadHva}
              className="flex w-full items-center justify-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            >
              <FolderOpen className="h-3 w-3" />
              <span>{t('vxlStudio.inspector.changeHva')}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] leading-relaxed text-zinc-400">
              {t('vxlStudio.inspector.noHvaPrefix')}{' '}
              <span className="font-mono text-zinc-300">.hva</span>{' '}
              {t('vxlStudio.inspector.noHvaSuffix')}
            </p>
            <button
              type="button"
              onClick={onLoadHva}
              className="flex w-full items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
            >
              <Film className="h-3.5 w-3.5 text-emerald-400" />
              <span>{t('vxlStudio.inspector.loadHva')}</span>
            </button>
          </div>
        )}
      </section>

      {/* palette 256 colors and faction remap - section */}
      <section className="rounded-md border border-zinc-800 bg-zinc-950/90 p-2.5">
        <div className="mb-2 flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 truncate">
            <Palette className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <h3 className="truncate text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
              {t('vxlStudio.inspector.paletteTitle', { name: paletteName })}
            </h3>
          </div>
          <button
            type="button"
            onClick={onLoadPaletteFile}
            title={t('vxlStudio.inspector.loadPaletteTitle')}
            className="flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700"
          >
            <FolderOpen className="h-3 w-3" />
            <span>.pal</span>
          </button>
        </div>

        {/* loaded palettes dropdown - field */}
        {palettes.length > 1 && (
          <div className="mb-2">
            <select
              aria-label={t('vxlStudio.inspector.selectPaletteAria')}
              value={activePaletteId ?? ''}
              onChange={(event) => {
                const parsedId = Number(event.target.value);
                if (!Number.isNaN(parsedId)) onSelectPalette(parsedId);
              }}
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              {palettes.map((palette) => (
                <option key={palette.palId} value={palette.palId}>
                  {palette.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* faction remap selector - section */}
        <div className="mb-2 border-b border-zinc-800/80 pb-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] text-zinc-400">{t('vxlStudio.inspector.remapLabel')}</span>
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
                  onClick={() => onSelectRemap(preset.rgb)}
                  className={`flex flex-col items-center gap-0.5 rounded border p-1 text-[9px] transition-colors ${
                    selected
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600'
                  }`}
                >
                  <span
                    className="h-2.5 w-full rounded-xs border border-black/40"
                    style={{ backgroundColor: getRemapSwatchHex(preset.rgb) }}
                  />
                  <span className="truncate">{presetLabel.split(' ')[0]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* active color readout - section */}
        <div className="mb-2 flex items-center justify-between rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 font-mono text-[10px]">
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-3.5 w-3.5 rounded-xs border border-zinc-400"
              style={{
                backgroundColor:
                  selectedColorIndex === 0
                    ? 'transparent'
                    : rgbToHex(resolveVoxelRgb(selectedColorIndex, paletteColors, remapColor)),
              }}
            />
            <span>{t('vxlStudio.inspector.selectedColor', { index: selectedColorIndex })}</span>
          </span>
          <span className="text-zinc-400">
            #{inspectedIndex} {inspectedIndex === 0 ? t('vxlStudio.inspector.emptyColor') : inspectedHex}
            {inspectedIndex >= 16 && inspectedIndex <= 31 && (
              <span className="ml-1 text-amber-400">{t('vxlStudio.inspector.remapBadge')}</span>
            )}
          </span>
        </div>

        {/* 16x16 palette grid - component */}
        <div
          className="grid grid-cols-16 gap-px rounded border border-zinc-800 bg-zinc-900 p-1"
          onMouseLeave={() => setHoveredPaletteIndex(null)}
        >
          {Array.from({ length: 256 }, (_, colorIndex) => {
            const effectiveRgb = resolveVoxelRgb(colorIndex, paletteColors, remapColor);
            const hex = rgbToHex(effectiveRgb);
            const isSelected = colorIndex === selectedColorIndex;
            const isRemapRange = colorIndex >= 16 && colorIndex <= 31;
            const isTransparent = colorIndex === 0;

            return (
              <button
                key={colorIndex}
                type="button"
                disabled={isTransparent}
                title={
                  isTransparent
                    ? t('vxlStudio.inspector.transparentTooltip')
                    : isRemapRange
                      ? t('vxlStudio.inspector.colorTooltipRemap', { index: colorIndex, hex })
                      : t('vxlStudio.inspector.colorTooltip', { index: colorIndex, hex })
                }
                onMouseEnter={() => setHoveredPaletteIndex(colorIndex)}
                onClick={() => {
                  if (!isTransparent) onSelectColorIndex(colorIndex);
                }}
                style={{
                  backgroundColor: isTransparent ? '#18181b' : hex,
                }}
                className={`relative aspect-square w-full transition-transform hover:z-10 hover:scale-125 disabled:cursor-not-allowed ${
                  isSelected
                    ? 'z-10 ring-2 ring-white'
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
          <span>{t('vxlStudio.inspector.legendReserved')}</span>
          <span className="text-amber-400/80">{t('vxlStudio.inspector.legendRemap')}</span>
        </div>
      </section>
    </aside>
  );
}
