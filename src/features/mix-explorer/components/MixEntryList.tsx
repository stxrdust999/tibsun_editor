import {
  ClipboardCopy,
  CornerLeftUp,
  Download,
  ExternalLink,
  FolderDown,
  FolderInput,
  Hash,
  Palette,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import type { MixEntryDto } from "../../../types/ipc";
import {
  formatByteSize,
  formatEntryHexId,
  getEntryDisplayName,
  getSuggestedExtractFilename,
} from "../utils/mixHelpers";
import { MixEntryIcon } from "./MixEntryIcon";
import {
  endExplorerDrag,
  type ExplorerDragPayload,
  startExplorerDrag,
} from "./WindowsFolderPane";

interface MixEntryListProps {
  mixId: number;
  entries: MixEntryDto[];
  selectedEntryIds: ReadonlySet<number>;
  parentArchiveName: string | null;
  canDeleteEntries?: boolean;
  onNavigateUp: () => void;
  onRowClick: (entry: MixEntryDto, event: React.MouseEvent<HTMLDivElement>) => void;
  onContextMenuEntry?: (entry: MixEntryDto) => void;
  onSelectAll?: () => void;
  onActivateEntry: (entry: MixEntryDto) => void;
  onExtractEntry: (entry: MixEntryDto) => void;
  onExtractEntries?: (entries: MixEntryDto[]) => void;
  onDeleteEntries?: (entries: MixEntryDto[]) => void;
}

/** Returns the primary context-menu label for a MIX entry, or `null` when it has no viewer. */
function getPrimaryActionLabel(entry: MixEntryDto): string | null {
  if (entry.kind === "mix") return "Entrar no MIX";
  if (entry.kind === "pal") return "Ativar Paleta";
  if (
    entry.kind === "shp" ||
    entry.kind === "ini" ||
    entry.kind === "vxl" ||
    entry.kind === "tmp"
  )
    return "Abrir no Estúdio";
  return null;
}

/**
 * Dense list view for entries inside a MIX archive.
 * - Pins a `..` parent-navigation row at the top when browsing inside a nested MIX.
 * - Supports multi-selection (`Ctrl+Click`, `Shift+Click`, `Ctrl+A`), batch ContextMenu actions,
 *   and dragging single or multiple selected entries onto Windows folder panes.
 */
export function MixEntryList({
  mixId,
  entries,
  selectedEntryIds,
  parentArchiveName,
  canDeleteEntries = true,
  onNavigateUp,
  onRowClick,
  onContextMenuEntry,
  onSelectAll,
  onActivateEntry,
  onExtractEntry,
  onExtractEntries,
  onDeleteEntries,
}: MixEntryListProps) {
  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedEntryIds.has(entry.id)),
    [entries, selectedEntryIds],
  );

  /** Serializes all selected entries (or the dragged entry alone) for extraction onto a Windows pane. */
  function handleDragStart(entry: MixEntryDto, event: React.DragEvent<HTMLDivElement>) {
    const draggedEntries =
      selectedEntryIds.has(entry.id) && selectedEntries.length > 0 ? selectedEntries : [entry];

    const payload: ExplorerDragPayload = {
      source: "mix",
      mixId,
      entries: draggedEntries.map((item) => ({
        entryId: item.id,
        name: getSuggestedExtractFilename(item),
      })),
    };
    startExplorerDrag(payload, event.dataTransfer);
  }

  /** Handles `Ctrl+A` / `Cmd+A` keyboard shortcut to select every visible entry. */
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      if (!onSelectAll) return;
      event.preventDefault();
      onSelectAll();
    }
  }

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex-1 overflow-y-auto focus:outline-none"
      role="listbox"
      aria-multiselectable="true"
      aria-label="Entradas do arquivo MIX"
    >
      <div className="divide-y divide-zinc-800/60">
        {/* parent archive navigation - action */}
        {parentArchiveName !== null && (
          <button
            type="button"
            onClick={onNavigateUp}
            onDoubleClick={onNavigateUp}
            title={`Voltar para ${parentArchiveName}`}
            className="flex w-full cursor-pointer items-center gap-2 bg-zinc-900/70 px-2.5 py-1.5 text-left text-xs text-sky-300 transition-colors hover:bg-zinc-800/80 hover:text-amber-300"
          >
            <CornerLeftUp className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="font-mono font-semibold text-zinc-200">..</span>
            <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">
              Voltar para {parentArchiveName}
            </span>
          </button>
        )}

        {entries.length === 0 ? (
          <div className="flex items-center justify-center p-6 text-center text-xs text-zinc-500">
            Nenhuma entrada encontrada para os filtros atuais.
          </div>
        ) : (
          entries.map((entry) => {
            const isSelected = selectedEntryIds.has(entry.id);
            const isBatchContext = isSelected && selectedEntries.length > 1;
            const isNestedMix = entry.kind === "mix";
            const displayName = getEntryDisplayName(entry);
            const hexId = formatEntryHexId(entry.idHex);
            const isUnresolved = entry.name === null;
            const primaryActionLabel = getPrimaryActionLabel(entry);

            return (
              <ContextMenu key={entry.id}>
                <ContextMenuTrigger>
                  <div
                    role="option"
                    aria-selected={isSelected}
                    draggable
                    onDragStart={(event) => handleDragStart(entry, event)}
                    onDragEnd={endExplorerDrag}
                    onClick={(event) => onRowClick(entry, event)}
                    onDoubleClick={() => onActivateEntry(entry)}
                    onContextMenu={() => onContextMenuEntry?.(entry)}
                    title={
                      isNestedMix
                        ? `${displayName} — MIX aninhado (duplo clique para entrar)`
                        : `${displayName} (ID: ${hexId} · ${formatByteSize(entry.size)})`
                    }
                    className={`flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs select-none transition-colors ${
                      isSelected
                        ? "bg-amber-500/15 text-amber-100"
                        : isNestedMix
                          ? "bg-sky-500/[0.04] text-sky-100 hover:bg-sky-500/10"
                          : "text-zinc-300 hover:bg-zinc-800/70"
                    }`}
                  >
                    {/* entry icon - component */}
                    <MixEntryIcon kind={entry.kind} />

                    {/* entry name - field */}
                    <span
                      className={`min-w-0 flex-1 truncate ${
                        isUnresolved ? "font-mono text-[11px] text-zinc-400" : "font-medium"
                      }`}
                    >
                      {displayName}
                    </span>

                    {/* nested mix badge or file size - component */}
                    {isNestedMix ? (
                      <span className="shrink-0 rounded bg-sky-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-sky-300">
                        MIX
                      </span>
                    ) : (
                      <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                        {formatByteSize(entry.size)}
                      </span>
                    )}
                  </div>
                </ContextMenuTrigger>

                <ContextMenuContent>
                  {isBatchContext ? (
                    <>
                      {onExtractEntries && (
                        <ContextMenuItem onClick={() => onExtractEntries(selectedEntries)}>
                          <FolderDown className="h-3.5 w-3.5 text-amber-400" />
                          <span>
                            Extrair {selectedEntries.length} selecionado(s) para pasta...
                          </span>
                        </ContextMenuItem>
                      )}
                      {onDeleteEntries && canDeleteEntries && (
                        <ContextMenuItem
                          variant="destructive"
                          onClick={() => onDeleteEntries(selectedEntries)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Excluir {selectedEntries.length} selecionado(s) do .mix</span>
                        </ContextMenuItem>
                      )}
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onClick={() =>
                          void navigator.clipboard.writeText(
                            selectedEntries.map((item) => getEntryDisplayName(item)).join("\n"),
                          )
                        }
                      >
                        <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Copiar nomes</span>
                      </ContextMenuItem>
                    </>
                  ) : (
                    <>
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
                        <span>Extrair / Salvar como...</span>
                      </ContextMenuItem>
                      {onDeleteEntries && canDeleteEntries && (
                        <ContextMenuItem
                          variant="destructive"
                          onClick={() => onDeleteEntries([entry])}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Excluir do .mix</span>
                        </ContextMenuItem>
                      )}
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onClick={() => void navigator.clipboard.writeText(displayName)}
                      >
                        <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Copiar nome</span>
                      </ContextMenuItem>
                      <ContextMenuItem onClick={() => void navigator.clipboard.writeText(hexId)}>
                        <Hash className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Copiar ID Hex</span>
                      </ContextMenuItem>
                    </>
                  )}
                </ContextMenuContent>
              </ContextMenu>
            );
          })
        )}
      </div>
    </div>
  );
}
