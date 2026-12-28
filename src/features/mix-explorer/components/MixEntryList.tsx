import {
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  CopyPlus,
  CornerLeftUp,
  Download,
  ExternalLink,
  FolderDown,
  FolderInput,
  Hash,
  Palette,
  Pencil,
  Replace,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Kbd } from "@/components/ui/kbd";
import { type TranslationKey, useTranslation } from "../../../i18n";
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
  canPaste?: boolean;
  canReplaceInPlace?: boolean;
  replaceSourceName?: string | null;
  initialScrollTop?: number;
  onScrollTopChange?: (scrollTop: number) => void;
  onNavigateUp: () => void;
  onRowClick: (entry: MixEntryDto, event: React.MouseEvent<HTMLDivElement>) => void;
  onNavigateSelection?: (entry: MixEntryDto, extendRange: boolean) => void;
  onContextMenuEntry?: (entry: MixEntryDto) => void;
  onSelectAll?: () => void;
  onActivateEntry: (entry: MixEntryDto) => void;
  onExtractEntry: (entry: MixEntryDto) => void;
  onExtractEntries?: (entries: MixEntryDto[]) => void;
  onDeleteEntries?: (entries: MixEntryDto[]) => void;
  onCopyEntries?: (entries: MixEntryDto[]) => void;
  onPaste?: () => void;
  onReplaceEntryContent?: (entry: MixEntryDto) => void;
  onDuplicateEntries?: (entries: MixEntryDto[]) => void;
  onRenameEntry?: (entry: MixEntryDto) => void;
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
  canPaste = false,
  canReplaceInPlace = false,
  replaceSourceName = null,
  initialScrollTop,
  onScrollTopChange,
  onNavigateUp,
  onRowClick,
  onNavigateSelection,
  onContextMenuEntry,
  onSelectAll,
  onActivateEntry,
  onExtractEntry,
  onExtractEntries,
  onDeleteEntries,
  onCopyEntries,
  onPaste,
  onReplaceEntryContent,
  onDuplicateEntries,
  onRenameEntry,
}: MixEntryListProps) {
  const { t } = useTranslation();
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const focusedEntryIdRef = useRef<number | null>(null);
  const initialScrollTopRef = useRef<number | undefined>(initialScrollTop);
  initialScrollTopRef.current = initialScrollTop;

  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedEntryIds.has(entry.id)),
    [entries, selectedEntryIds],
  );

  /** Restores the persisted scroll offset whenever the active MIX archive changes. */
  useEffect(() => {
    const container = listContainerRef.current;
    if (!container || initialScrollTopRef.current === undefined) return;
    container.scrollTop = initialScrollTopRef.current;
  }, [mixId]);

  /** Scrolls the target entry row into view smoothly inside the list container. */
  function scrollEntryIntoView(entryId: number) {
    const rowElement = listContainerRef.current?.querySelector<HTMLElement>(
      `[data-entry-id="${entryId}"]`,
    );
    rowElement?.scrollIntoView({ block: "nearest" });
  }

  /** Resolves the current focused entry index for keyboard navigation. */
  function resolveCurrentEntryIndex(): number {
    if (focusedEntryIdRef.current !== null) {
      const focusedIndex = entries.findIndex((item) => item.id === focusedEntryIdRef.current);
      if (focusedIndex >= 0) return focusedIndex;
    }
    if (selectedEntries.length > 0) {
      const lastSelected = selectedEntries[selectedEntries.length - 1];
      return entries.findIndex((item) => item.id === lastSelected.id);
    }
    return -1;
  }

  /** Computes the number of visible rows to jump on `PageUp` / `PageDown`. */
  function resolvePageStep(): number {
    const container = listContainerRef.current;
    if (!container) return 12;
    const firstRow = container.querySelector<HTMLElement>("[data-entry-id]");
    const rowHeight = firstRow?.offsetHeight ?? 28;
    return Math.max(1, Math.floor(container.clientHeight / Math.max(1, rowHeight)) - 1);
  }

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

  /** Handles keyboard navigation and shortcuts on the MIX entry list. */
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const targetTag = (event.target as HTMLElement | null)?.tagName;
    if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") return;

    const isModifier = event.ctrlKey || event.metaKey;
    const lowerKey = event.key.toLowerCase();

    if (
      !isModifier &&
      (event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Home" ||
        event.key === "End" ||
        event.key === "PageDown" ||
        event.key === "PageUp")
    ) {
      if (entries.length === 0) return;
      event.preventDefault();

      const currentIndex = resolveCurrentEntryIndex();
      let nextIndex = 0;

      if (event.key === "ArrowDown")
        nextIndex = currentIndex < 0 ? 0 : Math.min(entries.length - 1, currentIndex + 1);
      else if (event.key === "ArrowUp")
        nextIndex = currentIndex < 0 ? entries.length - 1 : Math.max(0, currentIndex - 1);
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = entries.length - 1;
      else if (event.key === "PageDown") {
        const baseIndex = currentIndex < 0 ? 0 : currentIndex;
        nextIndex = Math.min(entries.length - 1, baseIndex + resolvePageStep());
      } else if (event.key === "PageUp") {
        const baseIndex = currentIndex < 0 ? 0 : currentIndex;
        nextIndex = Math.max(0, baseIndex - resolvePageStep());
      }

      const targetEntry = entries[nextIndex];
      if (!targetEntry) return;
      focusedEntryIdRef.current = targetEntry.id;
      onNavigateSelection?.(targetEntry, event.shiftKey);
      scrollEntryIntoView(targetEntry.id);
      return;
    }

    if (!isModifier && event.key === "Enter") {
      if (selectedEntries.length !== 1) return;
      event.preventDefault();
      onActivateEntry(selectedEntries[0]);
      return;
    }

    if (!isModifier && event.key === "Backspace") {
      if (parentArchiveName === null) return;
      event.preventDefault();
      onNavigateUp();
      return;
    }

    if (isModifier && lowerKey === "a") {
      if (!onSelectAll) return;
      event.preventDefault();
      onSelectAll();
      return;
    }

    if (isModifier && lowerKey === "c") {
      if (!onCopyEntries || selectedEntries.length === 0) return;
      event.preventDefault();
      onCopyEntries(selectedEntries);
      return;
    }

    if (isModifier && event.shiftKey && lowerKey === "v") {
      if (!onReplaceEntryContent || !canReplaceInPlace || selectedEntries.length !== 1) return;
      event.preventDefault();
      onReplaceEntryContent(selectedEntries[0]);
      return;
    }

    if (isModifier && lowerKey === "v") {
      if (!onPaste || !canPaste) return;
      event.preventDefault();
      onPaste();
      return;
    }

    if (isModifier && lowerKey === "d") {
      if (!onDuplicateEntries || !canDeleteEntries || selectedEntries.length === 0) return;
      event.preventDefault();
      onDuplicateEntries(selectedEntries);
      return;
    }

    if (event.key === "F2") {
      if (!onRenameEntry || !canDeleteEntries || selectedEntries.length !== 1) return;
      event.preventDefault();
      onRenameEntry(selectedEntries[0]);
      return;
    }

    if (event.key === "Delete") {
      if (!onDeleteEntries || !canDeleteEntries || selectedEntries.length === 0) return;
      event.preventDefault();
      onDeleteEntries(selectedEntries);
    }
  }

  const listContent = (
    <div className="divide-y divide-zinc-800/60">
      {/* parent archive navigation - action */}
      {parentArchiveName !== null && (
        <button
          type="button"
          onClick={onNavigateUp}
          onDoubleClick={onNavigateUp}
          title={t("mixExplorer.entryList.backToParent", { name: parentArchiveName })}
          className="flex w-full cursor-pointer items-center gap-2 bg-zinc-900/70 px-2.5 py-1.5 text-left text-xs text-sky-300 transition-colors hover:bg-zinc-800/80 hover:text-amber-300"
        >
          <CornerLeftUp className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="font-mono font-semibold text-zinc-200">..</span>
          <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">
            {t("mixExplorer.entryList.backToParent", { name: parentArchiveName })}
          </span>
        </button>
      )}

      {entries.length === 0 ? (
        <div className="flex items-center justify-center p-6 text-center text-xs text-zinc-500">
          {t("mixExplorer.entryList.emptyFiltered")}
        </div>
      ) : (
        entries.map((entry) => {
          const isSelected = selectedEntryIds.has(entry.id);
          const isBatchContext = isSelected && selectedEntries.length > 1;
          const isNestedMix = entry.kind === "mix";
          const displayName = getEntryDisplayName(entry);
          const hexId = formatEntryHexId(entry.idHex);
          const isUnresolved = entry.name === null;
          const primaryActionKey = getPrimaryActionKey(entry);
          const primaryActionLabel = primaryActionKey ? t(primaryActionKey) : null;

          return (
            <ContextMenu key={entry.id}>
              <ContextMenuTrigger onContextMenu={(event) => event.stopPropagation()}>
                <div
                  role="option"
                  aria-selected={isSelected}
                  data-entry-id={entry.id}
                  draggable
                  onDragStart={(event) => handleDragStart(entry, event)}
                  onDragEnd={endExplorerDrag}
                  onClick={(event) => {
                    focusedEntryIdRef.current = entry.id;
                    onRowClick(entry, event);
                  }}
                  onDoubleClick={() => onActivateEntry(entry)}
                  onContextMenu={() => {
                    focusedEntryIdRef.current = entry.id;
                    onContextMenuEntry?.(entry);
                  }}
                  title={
                    isNestedMix
                      ? t("mixExplorer.entryList.nestedMixTooltip", { name: displayName })
                      : t("mixExplorer.entryList.entryTooltip", {
                          name: displayName,
                          hexId,
                          size: formatByteSize(entry.size),
                        })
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
                          {t("mixExplorer.entryList.extractSelectedToFolder", {
                            count: selectedEntries.length,
                          })}
                        </span>
                      </ContextMenuItem>
                    )}
                    {(onCopyEntries || onPaste || (onDuplicateEntries && canDeleteEntries)) && (
                      <ContextMenuSeparator />
                    )}
                    {onCopyEntries && (
                      <ContextMenuItem onClick={() => onCopyEntries(selectedEntries)}>
                        <Copy className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t("common.copy")}</span>
                        <Kbd className="ml-auto">Ctrl+C</Kbd>
                      </ContextMenuItem>
                    )}
                    {onPaste && (
                      <ContextMenuItem disabled={!canPaste} onClick={onPaste}>
                        <ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t("common.paste")}</span>
                        <Kbd className="ml-auto">Ctrl+V</Kbd>
                      </ContextMenuItem>
                    )}
                    {onDuplicateEntries && canDeleteEntries && (
                      <ContextMenuItem onClick={() => onDuplicateEntries(selectedEntries)}>
                        <CopyPlus className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t("mixExplorer.entryList.makeCopy")}</span>
                        <Kbd className="ml-auto">Ctrl+D</Kbd>
                      </ContextMenuItem>
                    )}
                    {onDeleteEntries && canDeleteEntries && (
                      <ContextMenuItem
                        variant="destructive"
                        onClick={() => onDeleteEntries(selectedEntries)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>
                          {t("mixExplorer.entryList.deleteSelectedFromMix", {
                            count: selectedEntries.length,
                          })}
                        </span>
                        <Kbd className="ml-auto">Del</Kbd>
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
                      <span>{t("mixExplorer.entryList.copyNames")}</span>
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
                      <span>{t("mixExplorer.entryList.extractSaveAs")}</span>
                    </ContextMenuItem>
                    {(onCopyEntries ||
                      onPaste ||
                      (onReplaceEntryContent && canDeleteEntries) ||
                      (onDuplicateEntries && canDeleteEntries) ||
                      (onRenameEntry && canDeleteEntries)) && <ContextMenuSeparator />}
                    {onCopyEntries && (
                      <ContextMenuItem onClick={() => onCopyEntries([entry])}>
                        <Copy className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t("common.copy")}</span>
                        <Kbd className="ml-auto">Ctrl+C</Kbd>
                      </ContextMenuItem>
                    )}
                    {onPaste && (
                      <ContextMenuItem disabled={!canPaste} onClick={onPaste}>
                        <ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t("common.paste")}</span>
                        <Kbd className="ml-auto">Ctrl+V</Kbd>
                      </ContextMenuItem>
                    )}
                    {onReplaceEntryContent && canDeleteEntries && (
                      <ContextMenuItem
                        disabled={!canReplaceInPlace}
                        title={
                          canReplaceInPlace && replaceSourceName
                            ? t("mixExplorer.entryList.replaceContentWithSource", {
                                sourceName: replaceSourceName,
                              })
                            : undefined
                        }
                        onClick={() => onReplaceEntryContent(entry)}
                      >
                        <Replace className="h-3.5 w-3.5 text-amber-400" />
                        <span>{t("mixExplorer.entryList.replaceContentWithCopied")}</span>
                        <Kbd className="ml-auto">Ctrl+Shift+V</Kbd>
                      </ContextMenuItem>
                    )}
                    {onDuplicateEntries && canDeleteEntries && (
                      <ContextMenuItem onClick={() => onDuplicateEntries([entry])}>
                        <CopyPlus className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t("mixExplorer.entryList.makeCopy")}</span>
                        <Kbd className="ml-auto">Ctrl+D</Kbd>
                      </ContextMenuItem>
                    )}
                    {onRenameEntry && canDeleteEntries && (
                      <ContextMenuItem onClick={() => onRenameEntry(entry)}>
                        <Pencil className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t("mixExplorer.entryList.renameEllipsis")}</span>
                        <Kbd className="ml-auto">F2</Kbd>
                      </ContextMenuItem>
                    )}
                    {onDeleteEntries && canDeleteEntries && (
                      <ContextMenuItem
                        variant="destructive"
                        onClick={() => onDeleteEntries([entry])}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t("mixExplorer.entryList.deleteFromMix")}</span>
                        <Kbd className="ml-auto">Del</Kbd>
                      </ContextMenuItem>
                    )}
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onClick={() => void navigator.clipboard.writeText(displayName)}
                    >
                      <ClipboardCopy className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{t("mixExplorer.entryList.copyName")}</span>
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => void navigator.clipboard.writeText(hexId)}>
                      <Hash className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{t("mixExplorer.entryList.copyHexId")}</span>
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuContent>
            </ContextMenu>
          );
        })
      )}
    </div>
  );

  return (
    <div
      ref={listContainerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onScroll={(event) => onScrollTopChange?.(event.currentTarget.scrollTop)}
      className="flex-1 overflow-y-auto focus:outline-none"
      role="listbox"
      aria-multiselectable="true"
      aria-label={t("mixExplorer.entryList.listAria")}
    >
      {onPaste ? (
        <ContextMenu>
          <ContextMenuTrigger className="flex min-h-full flex-col">
            {listContent}
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem disabled={!canPaste} onClick={onPaste}>
              <ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" />
              <span>{t("common.paste")}</span>
              <Kbd className="ml-auto">Ctrl+V</Kbd>
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ) : (
        listContent
      )}
    </div>
  );
}
