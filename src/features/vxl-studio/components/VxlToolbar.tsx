import {
  Box,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  FolderInput,
  Grid3X3,
  Paintbrush,
  Pipette,
  Redo2,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { VoxelTool } from '../utils/tsNormals';

/** Props for the top Voxel Studio 3D toolbar. */
export interface VxlToolbarProps {
  activeTool: VoxelTool;
  showGrid: boolean;
  symmetryX: boolean;
  symmetryY: boolean;
  autoNormals: boolean;
  canUndo: boolean;
  canRedo: boolean;
  isBusy: boolean;
  isSaving: boolean;
  onSelectTool: (tool: VoxelTool) => void;
  onToggleGrid: () => void;
  onToggleSymmetryX: () => void;
  onToggleSymmetryY: () => void;
  onToggleAutoNormals: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onRecalculateNormals: () => void;
  onImportExternal: () => void;
  onLoadHva: () => void;
  onSave: () => void;
  onSaveAs: () => void;
}

interface VoxelToolDefinition {
  id: VoxelTool;
  label: string;
  shortcut: string;
  icon: ReactNode;
}

const VOXEL_TOOL_BUTTONS: readonly VoxelToolDefinition[] = [
  { id: 'add', label: 'Empilhar', shortcut: 'A', icon: <Box className="h-3.5 w-3.5" /> },
  { id: 'remove', label: 'Remover', shortcut: 'X', icon: <Trash2 className="h-3.5 w-3.5" /> },
  { id: 'paint', label: 'Pintar', shortcut: 'P', icon: <Paintbrush className="h-3.5 w-3.5" /> },
  { id: 'eyedropper', label: 'Conta-gotas', shortcut: 'I', icon: <Pipette className="h-3.5 w-3.5" /> },
];

/**
 * Top toolbar for Voxel Studio 3D.
 * - Exposes direct 3D block-building tools, foundation grid and symmetry toggles,
 *   history controls, TS normal recalculation, external `.vox`/`.obj` import, `.hva` loading, and `.vxl` saving.
 */
export function VxlToolbar({
  activeTool,
  showGrid,
  symmetryX,
  symmetryY,
  autoNormals,
  canUndo,
  canRedo,
  isBusy,
  isSaving,
  onSelectTool,
  onToggleGrid,
  onToggleSymmetryX,
  onToggleSymmetryY,
  onToggleAutoNormals,
  onUndo,
  onRedo,
  onRecalculateNormals,
  onImportExternal,
  onLoadHva,
  onSave,
  onSaveAs,
}: VxlToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/95 px-2.5 py-1.5 text-xs text-zinc-200 select-none">
      {/* voxel editing tools and toggles - section */}
      <div className="flex flex-wrap items-center gap-1">
        <div className="flex items-center rounded border border-zinc-800 bg-zinc-950 p-0.5">
          {VOXEL_TOOL_BUTTONS.map((toolDefinition) => {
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
                <span className="hidden lg:inline">{toolDefinition.label}</span>
                <span className="hidden font-mono text-[10px] opacity-60 xl:inline">
                  ({toolDefinition.shortcut})
                </span>
              </button>
            );
          })}
        </div>

        <div className="mx-1 h-4 w-px bg-zinc-800" />

        {/* undo and redo - section */}
        <button
          type="button"
          title="Desfazer (Ctrl+Z)"
          disabled={!canUndo || isBusy}
          onClick={onUndo}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Refazer (Ctrl+Y)"
          disabled={!canRedo || isBusy}
          onClick={onRedo}
          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-zinc-800" />

        {/* grid, symmetry and normals toggles - section */}
        <button
          type="button"
          title="Alternar Fundação Grid 3D (chão z=0)"
          onClick={onToggleGrid}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            showGrid
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Grid3X3 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Fundação Grid</span>
        </button>

        <button
          type="button"
          title="Espelhar edições automaticamente no eixo X"
          onClick={onToggleSymmetryX}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            symmetryX
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <FlipHorizontal2 className="h-3.5 w-3.5" />
          <span>Simetria X</span>
        </button>

        <button
          type="button"
          title="Espelhar edições automaticamente no eixo Y"
          onClick={onToggleSymmetryY}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            symmetryY
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <FlipVertical2 className="h-3.5 w-3.5" />
          <span>Simetria Y</span>
        </button>

        <button
          type="button"
          title="Recalcular automaticamente as 36 normais TS a cada edição"
          onClick={onToggleAutoNormals}
          className={`flex items-center gap-1 rounded px-2 py-1 transition-colors ${
            autoNormals
              ? 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Auto-Normais TS</span>
        </button>
      </div>

      {/* model actions - section */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={isBusy}
          title="Recalcular normais TS da seção ativa via vizinhança 3×3×3"
          onClick={onRecalculateNormals}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-45"
        >
          <RefreshCw className="h-3.5 w-3.5 text-violet-400" />
          <span className="hidden xl:inline">Recalcular Normais</span>
        </button>

        <button
          type="button"
          disabled={isBusy}
          title="Importar modelo MagicaVoxel (.vox) ou Wavefront (.obj)"
          onClick={onImportExternal}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-45"
        >
          <FolderInput className="h-3.5 w-3.5 text-sky-400" />
          <span className="hidden lg:inline">Importar .vox/.obj</span>
        </button>

        <button
          type="button"
          disabled={isBusy}
          title="Carregar animação esquelética .hva para este VXL"
          onClick={onLoadHva}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-45"
        >
          <Film className="h-3.5 w-3.5 text-emerald-400" />
          <span className="hidden lg:inline">Carregar .hva</span>
        </button>

        <button
          type="button"
          title="Salvar Modelo VXL (Ctrl+S)"
          disabled={isSaving || isBusy}
          onClick={onSave}
          className="flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 font-medium text-zinc-950 hover:bg-amber-500 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{isSaving ? 'Salvando...' : 'Salvar .vxl'}</span>
        </button>

        <button
          type="button"
          title="Salvar Modelo VXL como novo arquivo em disco (Ctrl+Shift+S)"
          disabled={isSaving || isBusy}
          onClick={onSaveAs}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden lg:inline">Salvar Como...</span>
        </button>
      </div>
    </div>
  );
}
