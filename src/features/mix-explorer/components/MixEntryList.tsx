import { ChevronRight, CornerLeftUp, Download } from "lucide-react";
import type { MixEntryDto } from "../../../types/ipc";
import { formatByteSize, formatEntryHexId, getEntryDisplayName } from "../utils/mixHelpers";
import { MixEntryIcon } from "./MixEntryIcon";

interface MixEntryListProps {
  entries: MixEntryDto[];
  selectedEntryId: number | null;
  parentArchiveName: string | null;
  onNavigateUp: () => void;
  onSelectEntry: (entry: MixEntryDto) => void;
  onActivateEntry: (entry: MixEntryDto) => void;
  onExtractEntry: (entry: MixEntryDto) => void;
}

/**
 * Dense list view for entries inside the active MIX archive.
 * - Pins a `..` parent-navigation row at the top when browsing inside a nested MIX.
 * - Highlights nested `.mix` containers with a `MIX` badge, hover hint, and chevron action.
 * - Single click selects an entry; double click opens SHP, PAL, or nested MIX entries.
 */
export function MixEntryList({
  entries,
  selectedEntryId,
  parentArchiveName,
  onNavigateUp,
  onSelectEntry,
  onActivateEntry,
  onExtractEntry,
}: MixEntryListProps) {
  return (
    <div className="flex-1 overflow-y-auto" role="listbox" aria-label="Entradas do arquivo MIX">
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
            const isSelected = selectedEntryId === entry.id;
            const isNestedMix = entry.kind === "mix";
            const displayName = getEntryDisplayName(entry);
            const isUnresolved = entry.name === null;

            return (
              <div
                key={entry.id}
                role="option"
                aria-selected={isSelected}
                onClick={() => onSelectEntry(entry)}
                onDoubleClick={() => onActivateEntry(entry)}
                title={
                  isNestedMix
                    ? `${displayName} — MIX aninhado (duplo clique ou seta para entrar)`
                    : `${displayName} (ID: ${formatEntryHexId(entry.idHex)} · ${formatByteSize(entry.size)})`
                }
                className={`group flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs select-none transition-colors ${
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

                {/* nested mix indicator & enter action - component */}
                {isNestedMix ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="rounded bg-sky-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-sky-300">
                      MIX
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onActivateEntry(entry);
                      }}
                      onDoubleClick={(event) => event.stopPropagation()}
                      title={`Entrar em ${displayName}`}
                      aria-label={`Entrar em ${displayName}`}
                      className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-sky-200"
                    >
                      <span className="hidden group-hover:inline">Entrar</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                    {formatByteSize(entry.size)}
                  </span>
                )}

                {/* quick extract - action */}
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onExtractEntry(entry);
                  }}
                  onDoubleClick={(event) => event.stopPropagation()}
                  title="Extrair arquivo"
                  aria-label={`Extrair ${displayName}`}
                  className="shrink-0 rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover:opacity-100 focus:opacity-100"
                >
                  <Download className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
