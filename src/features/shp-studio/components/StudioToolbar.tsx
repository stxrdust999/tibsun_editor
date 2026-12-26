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
  label: string;
  shortcut: string;
  icon: ReactNode;
}

const TOOL_BUTTONS: readonly ToolButtonDefinition[] = [
  { id: 'pencil', label: 'Lápis', shortcut: 'B', icon: <Pencil className="h-3.5 w-3.5" /> },
  { id: 'eraser', label: 'Borracha (Índice 0)', shortcut: 'E', icon: <Eraser className="h-3.5 w-3.5" /> },
  { id: 'fill', label: 'Balde (Flood Fill)', shortcut: 'G', icon: <PaintBucket className="h-3.5 w-3.5" /> },
  { id: 'eyedropper', label: 'Conta-gotas', shortcut: 'I', icon: <Pipette className="h-3.5 w-3.5" /> },
  { id: 'line', label: 'Linha', shortcut: 'L', icon: <Minus className="h-3.5 w-3.5 -rotate-45" /> },
  { id: 'rectangle', label: 'Retângulo', shortcut: 'R', icon: <Square className="h-3.5 w-3.5" /> },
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
                title={`${toolDefinition.label} (${toolDefinition.shortcut})`}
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
          title="Espelhar Horizontal"
          onClick={onMirrorHorizontal}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <FlipHorizontal2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Espelhar Vertical"
          onClick={onMirrorVertical}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <FlipVertical2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Desfazer (Ctrl+Z)"
          disabled={!canUndo}
          onClick={onUndo}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Refazer (Ctrl+Y)"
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
            title="Diminuir Zoom"
            onClick={onZoomOut}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Resetar Zoom"
            onClick={onZoomReset}
            className="min-w-[46px] rounded px-1 py-0.5 text-center font-mono text-[11px] text-zinc-200 hover:bg-zinc-800"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            title="Aumentar Zoom"
            onClick={onZoomIn}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          title="Grid de Pixels (auto-ativo ≥ 400%)"
          onClick={onToggleGrid}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            showGrid
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Grid3X3 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Grid</span>
        </button>

        <button
          type="button"
          title="Onion Skin (frame anterior translúcido)"
          onClick={onToggleOnionSkin}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            onionSkin
              ? 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Ghost className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Onion</span>
        </button>

        <button
          type="button"
          title="Overlay Sombra Pareada (frame + N/2)"
          disabled={!hasPairedShadows}
          onClick={onTogglePairedShadow}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors disabled:opacity-35 ${
            showPairedShadow && hasPairedShadows
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Sombra</span>
        </button>
      </div>

      {/* file actions - section */}
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Compressão SHP"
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
          title="Salvar SHP (Ctrl+S)"
          disabled={isSaving}
          onClick={onSave}
          className="flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 font-medium text-zinc-950 hover:bg-amber-500 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{isSaving ? 'Salvando...' : 'Salvar .shp'}</span>
        </button>

        <button
          type="button"
          title="Salvar SHP como novo arquivo em disco (Ctrl+Shift+S)"
          disabled={isSaving}
          onClick={onSaveAs}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden lg:inline">Salvar Como...</span>
        </button>

        <button
          type="button"
          title="Importar PNGs como novo SHP"
          onClick={onImportPng}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
        >
          <FolderInput className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Importar PNG</span>
        </button>

        <button
          type="button"
          title="Exportar frames como PNGs"
          onClick={onExportPng}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Exportar PNGs</span>
        </button>
      </div>
    </div>
  );
}
