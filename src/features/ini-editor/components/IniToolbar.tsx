import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  Loader2,
  MousePointerClick,
  Save,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useTranslation } from "../../../i18n";

/** Props for the top INI editor toolbar. */
export interface IniToolbarProps {
  fileName: string;
  filePath: string | null;
  isDirty: boolean;
  isSaving: boolean;
  isValidating: boolean;
  errorCount: number;
  warningCount: number;
  onSave: () => void;
  onSaveAs: () => void;
  onValidateNow: () => void;
}

/**
 * Top action bar for the INI Editor.
 * - Displays active filename, dirty indicator, validation counters, `Ctrl+Click` navigation hint,
 *   manual validation trigger, and `Salvar .ini` (`Ctrl+S`) action.
 */
export function IniToolbar({
  fileName,
  filePath,
  isDirty,
  isSaving,
  isValidating,
  errorCount,
  warningCount,
  onSave,
  onSaveAs,
  onValidateNow,
}: IniToolbarProps) {
  const { t } = useTranslation();

  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-900/90 px-3">
      {/* file identity - section */}
      <div className="flex min-w-0 items-center gap-2">
        <FileCode2 className="h-4 w-4 shrink-0 text-amber-400" />
        <span className="truncate font-mono text-xs font-semibold text-zinc-100">
          {fileName}
        </span>
        {isDirty && (
          <span
            className="text-sm leading-none font-bold text-amber-400"
            title={t("iniEditor.toolbar.unsavedChanges")}
          >
            •
          </span>
        )}
        {filePath && (
          <span
            className="hidden truncate text-[11px] text-zinc-500 lg:inline"
            title={filePath}
          >
            {filePath}
          </span>
        )}
      </div>

      {/* diagnostics & actions - section */}
      <div className="flex shrink-0 items-center gap-2">
        {/* ctrl+click hint - component */}
        <span className="hidden items-center gap-1 rounded border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-[11px] text-zinc-400 xl:inline-flex">
          <MousePointerClick className="h-3 w-3 text-amber-400/80" />
          {t("iniEditor.toolbar.ctrlClickHint")}
        </span>

        {/* diagnostic counts - section */}
        <div className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950/80 px-2 py-1 text-[11px]">
          {errorCount === 0 && warningCount === 0 ? (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t("iniEditor.toolbar.noErrors")}
            </span>
          ) : (
            <>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  errorCount > 0 ? "text-red-400" : "text-zinc-500"
                }`}
                title={t("iniEditor.toolbar.validationErrors")}
              >
                <XCircle className="h-3.5 w-3.5" />
                {errorCount}
              </span>
              <span className="text-zinc-700">|</span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  warningCount > 0 ? "text-amber-400" : "text-zinc-500"
                }`}
                title={t("iniEditor.toolbar.validationWarnings")}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {warningCount}
              </span>
            </>
          )}
        </div>

        {/* validate now - action */}
        <button
          type="button"
          onClick={onValidateNow}
          disabled={isValidating}
          className="inline-flex h-7 items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-800/80 px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
          title={t("iniEditor.toolbar.validateNowTitle")}
        >
          {isValidating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
          )}
          {t("iniEditor.toolbar.validateNow")}
        </button>

        {/* save ini - action */}
        <button
          type="button"
          onClick={onSave}
          disabled={isSaving}
          className={`inline-flex h-7 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
            isDirty
              ? "border-amber-500/70 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
              : "border-zinc-700/80 bg-zinc-800/80 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800"
          }`}
          title={t("iniEditor.toolbar.saveIniTitle")}
        >
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {t("iniEditor.toolbar.saveIni")}
        </button>

        {/* save ini as - action */}
        <button
          type="button"
          onClick={onSaveAs}
          disabled={isSaving}
          className="inline-flex h-7 items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-800/80 px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
          title={t("iniEditor.toolbar.saveIniAsTitle")}
        >
          <Save className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden lg:inline">{t("common.saveAs")}</span>
        </button>
      </div>
    </div>
  );
}
