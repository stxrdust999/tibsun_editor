import { Copy, Pause, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from '../../../i18n';
import { renderIndicesToRgba } from '../utils/pixelTools';

/** Props for the bottom frame timeline strip and animation controls. */
export interface FrameTimelineProps {
  frameCount: number;
  activeFrameIndex: number;
  width: number;
  height: number;
  hasPairedShadows: boolean;
  frameBuffers: ReadonlyMap<number, Uint8Array>;
  paletteRgba: Uint8ClampedArray;
  isPlaying: boolean;
  fps: number;
  isBusy: boolean;
  onSelectFrame: (frameIndex: number) => void;
  onTogglePlay: () => void;
  onFpsChange: (nextFps: number) => void;
  onAddFrame: () => void;
  onDuplicateFrame: () => void;
  onDeleteFrame: () => void;
  onGenerateAutoShadow: () => void;
}

interface FrameThumbCanvasProps {
  width: number;
  height: number;
  pixels: Uint8Array | undefined;
  paletteRgba: Uint8ClampedArray;
}

/** Renders a single pixel-perfect mini thumbnail for a timeline frame card. */
function FrameThumbCanvas({ width, height, pixels, paletteRgba }: FrameThumbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || width <= 0 || height <= 0) return;

    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (context === null) return;

    context.clearRect(0, 0, width, height);
    if (pixels === undefined || pixels.length !== width * height) return;

    const rgba = renderIndicesToRgba(pixels, paletteRgba);
    const imageData = new ImageData(new Uint8ClampedArray(rgba), width, height);
    context.putImageData(imageData, 0, 0);
  }, [height, paletteRgba, pixels, width]);

  return (
    <canvas
      ref={canvasRef}
      style={{ imageRendering: 'pixelated' }}
      className="max-h-10 max-w-12 object-contain"
    />
  );
}

/**
 * Bottom timeline strip for SHP Studio.
 * - Provides playback controls (Play/Pause + FPS 1..30), scrubber, frame CRUD, auto-shadow generation,
 *   and clear sprite vs. paired-shadow segmentation when `hasPairedShadows` is active.
 */
export function FrameTimeline({
  frameCount,
  activeFrameIndex,
  width,
  height,
  hasPairedShadows,
  frameBuffers,
  paletteRgba,
  isPlaying,
  fps,
  isBusy,
  onSelectFrame,
  onTogglePlay,
  onFpsChange,
  onAddFrame,
  onDuplicateFrame,
  onDeleteFrame,
  onGenerateAutoShadow,
}: FrameTimelineProps) {
  const { t } = useTranslation();
  const shadowSplitIndex = hasPairedShadows ? Math.floor(frameCount / 2) : frameCount;
  const canGenerateShadow = !hasPairedShadows || activeFrameIndex < shadowSplitIndex;

  return (
    <div className="flex flex-col border-t border-zinc-800 bg-zinc-900/95 text-xs text-zinc-200 select-none">
      {/* timeline controls - section */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-2.5 py-1.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            title={isPlaying ? t('shpStudio.timeline.pauseTitle') : t('shpStudio.timeline.playTitle')}
            onClick={onTogglePlay}
            disabled={frameCount <= 1}
            className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors disabled:opacity-40 ${
              isPlaying
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? t('shpStudio.timeline.pause') : t('shpStudio.timeline.play')}</span>
          </button>

          <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <span>FPS</span>
            <input
              type="range"
              min={1}
              max={30}
              value={fps}
              onChange={(event) => onFpsChange(Number(event.target.value))}
              className="w-20 accent-amber-500"
            />
            <span className="w-5 text-right font-mono text-zinc-200">{fps}</span>
          </label>

          <div className="mx-1 h-4 w-px bg-zinc-800" />

          {/* frame scrubber - field */}
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-zinc-400">
              {t('shpStudio.timeline.frameCounter', {
                current: activeFrameIndex + 1,
                total: frameCount,
              })}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(0, frameCount - 1)}
              value={activeFrameIndex}
              onChange={(event) => onSelectFrame(Number(event.target.value))}
              className="w-28 accent-amber-500 sm:w-40"
            />
          </div>

          {hasPairedShadows && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
              {t('shpStudio.timeline.pairedShadows', {
                sprites: shadowSplitIndex,
                shadows: frameCount - shadowSplitIndex,
              })}
            </span>
          )}
        </div>

        {/* frame operations - section */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={onAddFrame}
            title={t('shpStudio.timeline.addFrameTitle')}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] hover:bg-zinc-700 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('common.new')}</span>
          </button>
          <button
            type="button"
            disabled={isBusy || frameCount === 0}
            onClick={onDuplicateFrame}
            title={t('shpStudio.timeline.duplicateFrameTitle')}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] hover:bg-zinc-700 disabled:opacity-40"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{t('common.duplicate')}</span>
          </button>
          <button
            type="button"
            disabled={isBusy || frameCount <= 1}
            onClick={onDeleteFrame}
            title={t('shpStudio.timeline.deleteFrameTitle')}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-red-300 hover:bg-red-950/60 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('common.delete')}</span>
          </button>
          <button
            type="button"
            disabled={isBusy || !canGenerateShadow}
            onClick={onGenerateAutoShadow}
            title={t('shpStudio.timeline.autoShadowTitle')}
            className="flex items-center gap-1 rounded border border-emerald-700/60 bg-emerald-950/50 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-900/50 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('shpStudio.timeline.autoShadowLabel')}</span>
          </button>
        </div>
      </div>

      {/* frame mini-cards strip - section */}
      <div className="flex items-center gap-1.5 overflow-x-auto px-2.5 py-2">
        {Array.from({ length: frameCount }, (_, frameIndex) => {
          const isSelected = frameIndex === activeFrameIndex;
          const isShadowFrame = hasPairedShadows && frameIndex >= shadowSplitIndex;
          const isShadowBoundary = hasPairedShadows && frameIndex === shadowSplitIndex;

          return (
            <div key={frameIndex} className="flex items-center gap-1.5">
              {isShadowBoundary && (
                <div className="flex h-14 flex-col items-center justify-center px-1 text-[9px] font-semibold tracking-wider text-emerald-400 uppercase">
                  <div className="h-full w-px bg-emerald-500/40" />
                </div>
              )}

              <button
                type="button"
                onClick={() => onSelectFrame(frameIndex)}
                className={`group relative flex h-16 w-16 shrink-0 flex-col items-center justify-between rounded border p-1 transition-all ${
                  isSelected
                    ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50'
                    : isShadowFrame
                      ? 'border-emerald-900/70 bg-zinc-950/80 hover:border-emerald-600/70'
                      : 'border-zinc-800 bg-zinc-950 hover:border-zinc-600'
                }`}
              >
                <div className="flex flex-1 items-center justify-center overflow-hidden">
                  <FrameThumbCanvas
                    width={width}
                    height={height}
                    pixels={frameBuffers.get(frameIndex)}
                    paletteRgba={paletteRgba}
                  />
                </div>
                <div className="flex w-full items-center justify-between px-0.5 font-mono text-[9px]">
                  <span className={isSelected ? 'text-amber-300' : 'text-zinc-400'}>
                    #{frameIndex}
                  </span>
                  {hasPairedShadows && (
                    <span
                      className={`rounded px-1 text-[8px] font-semibold uppercase ${
                        isShadowFrame
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {isShadowFrame ? 'SHD' : 'SPR'}
                    </span>
                  )}
                </div>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
