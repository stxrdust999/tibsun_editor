import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Folder,
  FolderOpen,
  Pencil,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useTranslation } from "../../../i18n";
import { openDirectoryDialog, openFileDialog } from "../../../services/tauri/commands";
import { type QuickShortcutItem, useMixStore } from "../../../stores/useMixStore";

/** Custom MIME type used to reorder quick shortcuts strictly inside this toolbar. */
const QUICK_SHORTCUT_DND_MIME = "application/x-tibsun-quick-shortcut";

/** Props for the customizable quick-shortcuts strip inside the Dual Explorer toolbar. */
export interface ExplorerQuickShortcutsBarProps {
  onSelectFolder: (folderPath: string) => void;
  onSelectMix: (mixPath: string) => void | Promise<void>;
  disabled?: boolean;
}

/** Extracts the trailing path segment to prefill a concise shortcut label. */
function deriveShortcutLabel(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const segments = trimmed.split(/[\\/]/).filter((segment) => segment.length > 0);
  return segments[segments.length - 1] ?? trimmed;
}

/**
 * Customizable quick-shortcut buttons appended inline to the Explorer toolbar.
 * - Starts empty with only a vertical divider and a `+` creation trigger.
 * - Supports drag-and-drop reordering, context-menu movement, renaming, and removal.
 * - Allows creating shortcuts from host folders, `.mix` files, or existing favorites.
 */
export function ExplorerQuickShortcutsBar({
  onSelectFolder,
  onSelectMix,
  disabled = false,
}: ExplorerQuickShortcutsBarProps): React.JSX.Element {
  const { t } = useTranslation();
  const quickShortcuts = useMixStore((state) => state.quickShortcuts);
  const favoriteFolders = useMixStore((state) => state.favoriteFolders);
  const addQuickShortcut = useMixStore((state) => state.addQuickShortcut);
  const removeQuickShortcut = useMixStore((state) => state.removeQuickShortcut);
  const updateQuickShortcut = useMixStore((state) => state.updateQuickShortcut);
  const reorderQuickShortcuts = useMixStore((state) => state.reorderQuickShortcuts);

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [draftPath, setDraftPath] = useState("");
  const [draftKind, setDraftKind] = useState<"folder" | "mix">("folder");
  const [draftLabel, setDraftLabel] = useState("");

  const [renamingShortcut, setRenamingShortcut] = useState<QuickShortcutItem | null>(null);
  const [renameLabel, setRenameLabel] = useState("");

  /** Resets creation draft fields and closes the add-shortcut dialog. */
  function closeCreateModal() {
    setIsCreateModalOpen(false);
    setDraftPath("");
    setDraftKind("folder");
    setDraftLabel("");
  }

  /** Prompts for a host directory and populates the shortcut creation draft. */
  async function handleChooseFolderTarget() {
    const selectedDirectory = await openDirectoryDialog({
      title: t("mixExplorer.shortcuts.chooseFolderDialogTitle"),
    });
    if (!selectedDirectory) return;
    setDraftPath(selectedDirectory);
    setDraftKind("folder");
    setDraftLabel(deriveShortcutLabel(selectedDirectory));
  }

  /** Prompts for a `.mix` archive and populates the shortcut creation draft. */
  async function handleChooseMixTarget() {
    const selectedResult = await openFileDialog({
      title: t("mixExplorer.shortcuts.chooseMixDialogTitle"),
      multiple: false,
      filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
    });
    if (!selectedResult) return;
    const selectedPath = Array.isArray(selectedResult) ? selectedResult[0] : selectedResult;
    if (!selectedPath) return;
    setDraftPath(selectedPath);
    setDraftKind("mix");
    setDraftLabel(deriveShortcutLabel(selectedPath));
  }

  /** Persists the configured shortcut draft into `useMixStore`. */
  function handleSubmitCreateShortcut(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedPath = draftPath.trim();
    if (!trimmedPath) return;
    const resolvedLabel = draftLabel.trim() || deriveShortcutLabel(trimmedPath);
    addQuickShortcut({
      path: trimmedPath,
      label: resolvedLabel,
      kind: draftKind,
    });
    closeCreateModal();
  }

  /** Opens the rename dialog prefilled with the selected shortcut's label. */
  function handleStartRename(shortcut: QuickShortcutItem) {
    setRenamingShortcut(shortcut);
    setRenameLabel(shortcut.label);
  }

  /** Commits the edited shortcut label and closes the rename dialog. */
  function handleSubmitRenameShortcut(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renamingShortcut) return;
    const trimmedLabel = renameLabel.trim();
    if (!trimmedLabel) return;
    updateQuickShortcut(renamingShortcut.id, { label: trimmedLabel });
    setRenamingShortcut(null);
    setRenameLabel("");
  }

  /** Triggers navigation to the shortcut's target folder or `.mix` archive. */
  function handleActivateShortcut(shortcut: QuickShortcutItem) {
    if (disabled) return;
    if (shortcut.kind === "mix") {
      void onSelectMix(shortcut.path);
      return;
    }
    onSelectFolder(shortcut.path);
  }

  /** Begins a toolbar-local reorder drag for the shortcut at `index`. */
  function handleShortcutDragStart(
    event: React.DragEvent<HTMLButtonElement>,
    index: number,
  ) {
    setDraggedIndex(index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(QUICK_SHORTCUT_DND_MIME, String(index));
  }

  /** Accepts reorder drags originating from another quick shortcut button. */
  function handleShortcutDragOver(
    event: React.DragEvent<HTMLButtonElement>,
    index: number,
  ) {
    const hasShortcutPayload =
      draggedIndex !== null || event.dataTransfer.types.includes(QUICK_SHORTCUT_DND_MIME);
    if (!hasShortcutPayload) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverIndex !== index) setDragOverIndex(index);
  }

  /** Clears the drop indicator when leaving a shortcut button. */
  function handleShortcutDragLeave(index: number) {
    if (dragOverIndex === index) setDragOverIndex(null);
  }

  /** Reorders the dragged shortcut into the target button slot. */
  function handleShortcutDrop(
    event: React.DragEvent<HTMLButtonElement>,
    targetIndex: number,
  ) {
    event.preventDefault();
    const rawSourceIndex = event.dataTransfer.getData(QUICK_SHORTCUT_DND_MIME);
    const parsedSourceIndex =
      draggedIndex !== null ? draggedIndex : Number.parseInt(rawSourceIndex, 10);

    setDraggedIndex(null);
    setDragOverIndex(null);

    if (!Number.isInteger(parsedSourceIndex) || parsedSourceIndex === targetIndex) return;
    reorderQuickShortcuts(parsedSourceIndex, targetIndex);
  }

  /** Cleans up drag state when a reorder drag finishes or is cancelled. */
  function handleShortcutDragEnd() {
    setDraggedIndex(null);
    setDragOverIndex(null);
  }

  return (
    <>
      {/* toolbar divider - component */}
      <div aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-zinc-700/80" />

      {/* quick shortcuts list - section */}
      {quickShortcuts.map((shortcut, index) => {
        const isBeingDragged = draggedIndex === index;
        const isDropTarget = dragOverIndex === index && draggedIndex !== index;

        return (
          <ContextMenu key={shortcut.id}>
            <ContextMenuTrigger className="inline-flex shrink-0">
              <button
                type="button"
                draggable={!disabled}
                disabled={disabled}
                title={shortcut.path}
                onClick={() => handleActivateShortcut(shortcut)}
                onDragStart={(event) => handleShortcutDragStart(event, index)}
                onDragOver={(event) => handleShortcutDragOver(event, index)}
                onDragLeave={() => handleShortcutDragLeave(index)}
                onDrop={(event) => handleShortcutDrop(event, index)}
                onDragEnd={handleShortcutDragEnd}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  isDropTarget
                    ? "border-amber-500/80 bg-amber-500/15 text-amber-200"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-amber-300"
                } ${isBeingDragged ? "opacity-50" : ""}`}
              >
                {shortcut.kind === "mix" ? (
                  <Archive className="h-3 w-3 shrink-0 text-sky-400" />
                ) : (
                  <Folder className="h-3 w-3 shrink-0 text-amber-400" />
                )}
                <span className="max-w-28 truncate">{shortcut.label}</span>
              </button>
            </ContextMenuTrigger>

            <ContextMenuContent>
              <ContextMenuItem
                disabled={index === 0}
                onClick={() => reorderQuickShortcuts(index, index - 1)}
              >
                <ArrowLeft className="h-3.5 w-3.5 text-zinc-400" />
                <span>{t("mixExplorer.shortcuts.moveLeft")}</span>
              </ContextMenuItem>
              <ContextMenuItem
                disabled={index === quickShortcuts.length - 1}
                onClick={() => reorderQuickShortcuts(index, index + 1)}
              >
                <ArrowRight className="h-3.5 w-3.5 text-zinc-400" />
                <span>{t("mixExplorer.shortcuts.moveRight")}</span>
              </ContextMenuItem>
              <ContextMenuItem onClick={() => handleStartRename(shortcut)}>
                <Pencil className="h-3.5 w-3.5 text-zinc-400" />
                <span>{t("mixExplorer.shortcuts.renameShortcutMenu")}</span>
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant="destructive"
                onClick={() => removeQuickShortcut(shortcut.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t("mixExplorer.shortcuts.removeShortcutMenu")}</span>
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        );
      })}

      {/* add shortcut button - action */}
      <button
        type="button"
        onClick={() => setIsCreateModalOpen(true)}
        disabled={disabled}
        title={t("mixExplorer.shortcuts.addTitle")}
        aria-label={t("mixExplorer.shortcuts.addTitle")}
        className="inline-flex shrink-0 items-center justify-center rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-amber-300 disabled:opacity-50"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      {/* create quick shortcut modal - component */}
      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-shortcut-create-title"
          onKeyDown={(event) => {
            if (event.key === "Escape") closeCreateModal();
          }}
        >
          <form
            onSubmit={handleSubmitCreateShortcut}
            className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
              <h2
                id="quick-shortcut-create-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.shortcuts.addTitle")}
              </h2>
              <button
                type="button"
                onClick={closeCreateModal}
                aria-label={t("common.close")}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-3 px-4 py-3 text-xs text-zinc-300">
              {/* target picker actions - section */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-zinc-400">
                  {t("mixExplorer.shortcuts.sourceLabel")}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleChooseFolderTarget()}
                    className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:border-amber-500/60 hover:text-amber-300"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                    <span>{t("mixExplorer.shortcuts.chooseFolderButton")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleChooseMixTarget()}
                    className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:border-sky-500/60 hover:text-sky-300"
                  >
                    <Archive className="h-3.5 w-3.5 text-sky-400" />
                    <span>{t("mixExplorer.shortcuts.chooseMixButton")}</span>
                  </button>
                </div>

                {draftPath ? (
                  <div className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300">
                    {draftKind === "mix" ? (
                      <Archive className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    ) : (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <span className="min-w-0 flex-1 truncate" title={draftPath}>
                      {draftPath}
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-500">
                    {t("mixExplorer.shortcuts.emptyTargetHint")}
                  </p>
                )}
              </div>

              {/* favorite quick pick list - section */}
              {favoriteFolders.length > 0 && (
                <div className="space-y-1.5">
                  <span className="flex items-center gap-1 text-[11px] font-medium text-zinc-400">
                    <Star className="h-3 w-3 text-amber-400" />
                    <span>{t("mixExplorer.shortcuts.selectFromFavorites")}</span>
                  </span>
                  <div className="max-h-32 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-1.5">
                    {favoriteFolders.map((favorite) => {
                      const isSelected = draftPath === favorite.path;
                      return (
                        <button
                          key={favorite.id}
                          type="button"
                          onClick={() => {
                            setDraftPath(favorite.path);
                            setDraftKind(favorite.kind);
                            setDraftLabel(favorite.label);
                          }}
                          title={favorite.path}
                          className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] transition-colors ${
                            isSelected
                              ? "bg-amber-500/15 text-amber-200"
                              : "text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100"
                          }`}
                        >
                          {favorite.kind === "mix" ? (
                            <Archive className="h-3 w-3 shrink-0 text-sky-400" />
                          ) : (
                            <Folder className="h-3 w-3 shrink-0 text-amber-400" />
                          )}
                          <span className="min-w-0 flex-1 truncate font-medium">
                            {favorite.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* label - field */}
              <div className="space-y-1">
                <label
                  htmlFor="quick-shortcut-label-input"
                  className="block text-[11px] font-medium text-zinc-400"
                >
                  {t("mixExplorer.shortcuts.shortLabel")}
                </label>
                <input
                  id="quick-shortcut-label-input"
                  type="text"
                  value={draftLabel}
                  onChange={(event) => setDraftLabel(event.target.value)}
                  placeholder={t("mixExplorer.shortcuts.shortLabelPlaceholder")}
                  className="w-full rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={closeCreateModal}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={draftPath.trim().length === 0}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {t("mixExplorer.actions.add")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* rename quick shortcut modal - component */}
      {renamingShortcut && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-shortcut-rename-title"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setRenamingShortcut(null);
              setRenameLabel("");
            }
          }}
        >
          <form
            onSubmit={handleSubmitRenameShortcut}
            className="w-full max-w-sm rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
              <h2
                id="quick-shortcut-rename-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t("mixExplorer.shortcuts.renameTitle")}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setRenamingShortcut(null);
                  setRenameLabel("");
                }}
                aria-label={t("common.close")}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-2 px-4 py-3 text-xs text-zinc-300">
              <p className="truncate font-mono text-[11px] text-zinc-500" title={renamingShortcut.path}>
                {renamingShortcut.path}
              </p>
              {/* rename label - field */}
              <div className="space-y-1">
                <label
                  htmlFor="quick-shortcut-rename-input"
                  className="block text-[11px] font-medium text-zinc-400"
                >
                  {t("mixExplorer.shortcuts.newLabel")}
                </label>
                <input
                  id="quick-shortcut-rename-input"
                  type="text"
                  autoFocus
                  value={renameLabel}
                  onChange={(event) => setRenameLabel(event.target.value)}
                  className="w-full rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  setRenamingShortcut(null);
                  setRenameLabel("");
                }}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={renameLabel.trim().length === 0}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {t("common.save")}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
