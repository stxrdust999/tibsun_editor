import { useEffect } from "react";
import { AlertTriangle, FileText, Loader2 } from "lucide-react";
import { useTranslation } from "../../i18n";

/** Props for the unsaved-changes confirmation modal shown on tab or window close. */
export interface UnsavedChangesModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  itemNames: string[];
  confirmSaveLabel: string;
  discardLabel: string;
  isSaving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

/**
 * Confirmation modal warning about unsaved document changes before closing a tab or
 * exiting the workbench, offering Save, Discard, and Cancel actions.
 */
export function UnsavedChangesModal({
  isOpen,
  title,
  description,
  itemNames,
  confirmSaveLabel,
  discardLabel,
  isSaving,
  onSave,
  onDiscard,
  onCancel,
}: UnsavedChangesModalProps) {
  const { t } = useTranslation();

  /** Closes the modal on Escape unless a save operation is currently in progress. */
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || isSaving) return;
      event.preventDefault();
      onCancel();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSaving, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="unsaved-changes-title"
      aria-describedby="unsaved-changes-description"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!isSaving) onCancel();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-lg border border-amber-500/40 bg-zinc-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* modal header - section */}
        <div className="flex items-start gap-3 border-b border-zinc-800 px-4 py-3.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-400">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="unsaved-changes-title" className="text-sm font-semibold text-zinc-100">
              {title}
            </h2>
            <p
              id="unsaved-changes-description"
              className="mt-1 text-xs leading-relaxed text-zinc-400"
            >
              {description}
            </p>
          </div>
        </div>

        {/* dirty items list - section */}
        {itemNames.length > 0 && (
          <div className="px-4 py-3">
            <div className="max-h-44 overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950/70 p-2">
              <ul className="space-y-1">
                {itemNames.map((itemName, index) => (
                  <li
                    key={`${itemName}-${index}`}
                    className="flex items-center gap-2 rounded px-2 py-1 font-mono text-xs text-zinc-200"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="truncate">{itemName}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* modal actions - section */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-4 py-3">
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscard}
            className="rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {discardLabel}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onSave}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{isSaving ? t("common.saving") : confirmSaveLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
