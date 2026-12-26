import { useEffect } from "react";
import { AlertTriangle, FileImage } from "lucide-react";
import { useTranslation } from "../../../i18n";

/** Props for the SHP animation family guard confirmation modal. */
export interface ShpFamilyAlertModalProps {
  isOpen: boolean;
  actionVerb: string;
  currentFileName: string;
  unmodifiedSiblings: string[];
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Confirmation modal warning that only a single `.shp` file from an animation family
 * has been modified in the current session, listing the untouched sibling sprites.
 */
export function ShpFamilyAlertModal({
  isOpen,
  actionVerb,
  currentFileName,
  unmodifiedSiblings,
  onCancel,
  onConfirm,
}: ShpFamilyAlertModalProps) {
  const { t } = useTranslation();

  /** Closes the modal when the user presses Escape. */
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCancel();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const resolvedActionVerb =
    actionVerb === "Salvar"
      ? t("common.save")
      : actionVerb === "Fechar"
        ? t("common.close")
        : actionVerb;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="shp-family-alert-title"
      aria-describedby="shp-family-alert-description"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onCancel}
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
            <h2
              id="shp-family-alert-title"
              className="text-sm font-semibold text-zinc-100"
            >
              {t("shpStudio.familyAlert.title")}
            </h2>
            <p
              id="shp-family-alert-description"
              className="mt-1 text-xs leading-relaxed text-zinc-400"
            >
              {t("shpStudio.familyAlert.descriptionBefore")}
              <span className="font-mono font-medium text-amber-300">{currentFileName}</span>
              {t("shpStudio.familyAlert.descriptionAfter")}
            </p>
          </div>
        </div>

        {/* unmodified siblings list - section */}
        <div className="px-4 py-3">
          <div className="max-h-44 overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950/70 p-2">
            <ul className="space-y-1">
              {unmodifiedSiblings.map((siblingName) => (
                <li
                  key={siblingName}
                  className="flex items-center gap-2 rounded px-2 py-1 font-mono text-xs text-zinc-300"
                >
                  <FileImage className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span className="truncate">{siblingName}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-500">
            {t("shpStudio.familyAlert.warning")}
          </p>
        </div>

        {/* modal actions - section */}
        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700"
          >
            {t("common.back")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            {resolvedActionVerb}
          </button>
        </div>
      </div>
    </div>
  );
}
