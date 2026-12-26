import {
  Download,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  FolderInput,
  Ghost,
  Grid3X3,
  Layers,
  Minus,
  PaintBucket,
  Pencil,
  Pipette,
  Redo2,
  Save,
  Square,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from '../../../i18n';
import type { TranslationKey } from '../../../i18n';
import type { DrawingTool, ShpCompressionMode } from '../utils/pixelTools';

/** Props for the top SHP Studio editing and viewport toolbar. */
export interface StudioToolbarProps {
  activeTool: DrawingTool;
  zoom: number;
  showGrid: boolean;
  onionSkin: boolean;
  showPairedShadow: boolean;
  hasPairedShadows: boolean;
  canUndo: boolean;
  canRedo: boolean;
  compression: ShpCompressionMode;
  isSaving: boolean;
  onSelectTool: (tool: DrawingTool) => void;
  onMirrorHorizontal: () => void;
  onMirrorVertical: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCompressionChange: (mode: ShpCompressionMode) => void;
  onSave: () => void;
  onSaveAs: () => void;
  onImportPng: () => void;
  onExportPng: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onToggleGrid: () => void;
  onToggleOnionSkin: () => void;
  onTogglePairedShadow: () => void;
}

interface ToolButtonDefinition {
  id: DrawingTool;
  labelKey: TranslationKey;
  shortcut: string;
  icon: ReactNode;
}

const TOOL_BUTTONS: readonly ToolButtonDefinition[] = [
  { id: 'pencil', labelKey: 'shpStudio.tools.pencil', shortcut: 'B', icon: <Pencil className="h-3.5 w-3.5" /> },
  { id: 'eraser', labelKey: 'shpStudio.tools.eraser', shortcut: 'E', icon: <Eraser className="h-3.5 w-3.5" /> },
  { id: 'fill', labelKey: 'shpStudio.tools.fill', shortcut: 'G', icon: <PaintBucket className="h-3.5 w-3.5" /> },
  { id: 'eyedropper', labelKey: 'shpStudio.tools.eyedropper', shortcut: 'I', icon: <Pipette className="h-3.5 w-3.5" /> },
  { id: 'line', labelKey: 'shpStudio.tools.line', shortcut: 'L', icon: <Minus className="h-3.5 w-3.5 -rotate-45" /> },
  { id: 'rectangle', labelKey: 'shpStudio.tools.rectangle', shortcut: 'R', icon: <Square className="h-3.5 w-3.5" /> },
];

/**
 * Top toolbar for SHP Studio.
 * - Exposes pixel-art drawing tools, quick frame transforms, undo/redo, file I/O, and viewport overlays.
 */
export function StudioToolbar({
  activeTool,
  zoom,
  showGrid,
  onionSkin,
  showPairedShadow,
  hasPairedShadows,
  canUndo,
  canRedo,
  compression,
  isSaving,
  onSelectTool,
  onMirrorHorizontal,
  onMirrorVertical,
  onUndo,
  onRedo,
  onCompressionChange,
  onSave,
  onSaveAs,
  onImportPng,
  onExportPng,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onToggleGrid,
  onToggleOnionSkin,
  onTogglePairedShadow,
}: StudioToolbarProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/95 px-2.5 py-1.5 text-xs text-zinc-200 select-none">
      {/* drawing tools - section */}
      <div className="flex items-center gap-1">
        <div className="flex items-center rounded border border-zinc-800 bg-zinc-950 p-0.5">
          {TOOL_BUTTONS.map((toolDefinition) => {
            const isActive = activeTool === toolDefinition.id;
            return (
              <button
                key={toolDefinition.id}
                type="button"
                title={`${t(toolDefinition.labelKey)} (${toolDefinition.shortcut})`}
                onClick={() => onSelectTool(toolDefinition.id)}
                className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
                  isActive
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/50'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                }`}
              >
                {toolDefinition.icon}
              </button>
            );
          })}
        </div>

        <div className="mx-1 h-4 w-px bg-zinc-800" />

        {/* frame transforms and history - section */}
        <button
          type="button"
          title={t('shpStudio.toolbar.mirrorHorizontal')}
          onClick={onMirrorHorizontal}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <FlipHorizontal2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={t('shpStudio.toolbar.mirrorVertical')}
          onClick={onMirrorVertical}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <FlipVertical2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={t('shpStudio.toolbar.undo')}
          disabled={!canUndo}
          onClick={onUndo}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={t('shpStudio.toolbar.redo')}
          disabled={!canRedo}
          onClick={onRedo}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-zinc-800" />

        {/* viewport overlays and zoom - section */}
        <div className="flex items-center gap-0.5 rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5">
          <button
            type="button"
            title={t('shpStudio.toolbar.zoomOut')}
            onClick={onZoomOut}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t('shpStudio.toolbar.zoomReset')}
            onClick={onZoomReset}
            className="min-w-[46px] rounded px-1 py-0.5 text-center font-mono text-[11px] text-zinc-200 hover:bg-zinc-800"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            title={t('shpStudio.toolbar.zoomIn')}
            onClick={onZoomIn}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          title={t('shpStudio.toolbar.gridTitle')}
          onClick={onToggleGrid}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            showGrid
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Grid3X3 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t('shpStudio.toolbar.gridLabel')}</span>
        </button>

        <button
          type="button"
          title={t('shpStudio.toolbar.onionSkinTitle')}
          onClick={onToggleOnionSkin}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            onionSkin
              ? 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Ghost className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t('shpStudio.toolbar.onionSkinLabel')}</span>
        </button>

        <button
          type="button"
          title={t('shpStudio.toolbar.pairedShadowTitle')}
          disabled={!hasPairedShadows}
          onClick={onTogglePairedShadow}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors disabled:opacity-35 ${
            showPairedShadow && hasPairedShadows
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t('shpStudio.toolbar.pairedShadowLabel')}</span>
        </button>
      </div>

      {/* file actions - section */}
      <div className="flex items-center gap-1.5">
        <select
          aria-label={t('shpStudio.toolbar.compressionAria')}
          value={compression}
          onChange={(event) => onCompressionChange(event.target.value as ShpCompressionMode)}
          className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
        >
          <option value="rle">RLE-Zero</option>
          <option value="scanline">Scanline</option>
          <option value="raw">Raw</option>
        </select>

        <button
          type="button"
          title={t('shpStudio.toolbar.saveTitle')}
          disabled={isSaving}
          onClick={onSave}
          className="flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 font-medium text-zinc-950 hover:bg-amber-500 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{isSaving ? t('common.saving') : t('shpStudio.toolbar.saveLabel')}</span>
        </button>

        <button
          type="button"
          title={t('shpStudio.toolbar.saveAsTitle')}
          disabled={isSaving}
          onClick={onSaveAs}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden lg:inline">{t('common.saveAs')}</span>
        </button>

        <button
          type="button"
          title={t('shpStudio.toolbar.importPngTitle')}
          onClick={onImportPng}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
        >
          <FolderInput className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">{t('shpStudio.toolbar.importPngLabel')}</span>
        </button>

        <button
          type="button"
          title={t('shpStudio.toolbar.exportPngTitle')}
          onClick={onExportPng}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">{t('shpStudio.toolbar.exportPngLabel')}</span>
        </button>
      </div>
    </div>
  );
}
