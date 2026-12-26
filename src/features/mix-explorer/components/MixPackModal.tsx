import { FolderOpen, Loader2, PackagePlus, Save, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "../../../i18n";
import {
  mixPack,
  openDirectoryDialog,
  saveFileDialog,
} from "../../../services/tauri/commands";
import { useMixStore } from "../../../stores/useMixStore";
import { useWorkbenchStore } from "../../../stores/useWorkbenchStore";

interface MixPackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Modal dialog for packing a local directory into a new Westwood `.mix` archive.
 * - Selects source directory and target `.mix` path through native dialogs.
 * - Exposes toggles for Local Mix Database (`LMD`) and trailing `SHA-1` checksum.
 * - Invokes `mix_pack` and optionally opens the generated archive in the explorer.
 */
export function MixPackModal({ isOpen, onClose }: MixPackModalProps) {
  const { t } = useTranslation();
  const [inputDirectory, setInputDirectory] = useState("");
  const [outputFilePath, setOutputFilePath] = useState("");
  const [includeLmd, setIncludeLmd] = useState(true);
  const [includeChecksum, setIncludeChecksum] = useState(false);
  const [openAfterPack, setOpenAfterPack] = useState(true);
  const [isPacking, setIsPacking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const openMixFile = useMixStore((state) => state.openMixFile);
  const addLog = useWorkbenchStore((state) => state.addLog);

  if (!isOpen) return null;

  /** Opens a native directory picker for the source assets folder. */
  async function handleSelectInputDirectory() {
    setErrorMessage(null);
    const selectedDirectory = await openDirectoryDialog({
      title: t("mixExplorer.packModal.selectSourceDialogTitle"),
      defaultPath: inputDirectory || undefined,
    });
    if (selectedDirectory) setInputDirectory(selectedDirectory);
  }

  /** Opens a native save dialog for the target `.mix` file path. */
  async function handleSelectOutputPath() {
    setErrorMessage(null);
    const selectedPath = await saveFileDialog({
      title: t("mixExplorer.packModal.saveTargetDialogTitle"),
      defaultPath: outputFilePath || "custom.mix",
      filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
    });
    if (selectedPath) setOutputFilePath(selectedPath);
  }

  /** Runs `mix_pack` and logs the outcome to the workbench diagnostic panel. */
  async function handlePackArchive() {
    if (!inputDirectory.trim() || !outputFilePath.trim()) {
      setErrorMessage(t("mixExplorer.packModal.validationRequired"));
      return;
    }

    setIsPacking(true);
    setErrorMessage(null);

    try {
      const packedCount = await mixPack(
        inputDirectory.trim(),
        outputFilePath.trim(),
        includeLmd,
        includeChecksum,
      );

      addLog(
        "success",
        "MIX",
        t("mixExplorer.logs.packCreated", {
          path: outputFilePath.trim(),
          count: packedCount,
        }),
      );

      if (openAfterPack) await openMixFile(outputFilePath.trim());
      onClose();
    } catch (error) {
      const message = String(error);
      setErrorMessage(message);
      addLog("error", "MIX", t("mixExplorer.logs.packFailed", { error: message }));
    } finally {
      setIsPacking(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t("mixExplorer.packModal.dialogAria")}
    >
      <div className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        {/* modal header - section */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <PackagePlus className="h-4 w-4 text-amber-400" />
            <span>{t("mixExplorer.packModal.title")}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isPacking}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
            aria-label={t("mixExplorer.packModal.closeAria")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* pack form - section */}
        <div className="space-y-4 px-4 py-4">
          {/* input directory - field */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">
              {t("mixExplorer.packModal.sourceFolderLabel")}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={inputDirectory}
                onChange={(event) => setInputDirectory(event.target.value)}
                placeholder={t("mixExplorer.packModal.sourceFolderPlaceholder")}
                className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSelectInputDirectory}
                disabled={isPacking}
                className="inline-flex shrink-0 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>{t("mixExplorer.packModal.sourceFolderButton")}</span>
              </button>
            </div>
          </div>

          {/* output mix path - field */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">
              {t("mixExplorer.packModal.targetMixLabel")}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={outputFilePath}
                onChange={(event) => setOutputFilePath(event.target.value)}
                placeholder={t("mixExplorer.packModal.targetMixPlaceholder")}
                className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSelectOutputPath}
                disabled={isPacking}
                className="inline-flex shrink-0 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{t("mixExplorer.packModal.targetMixButton")}</span>
              </button>
            </div>
          </div>

          {/* pack options - section */}
          <div className="space-y-2 rounded border border-zinc-800 bg-zinc-950/60 p-3">
            {/* include lmd - field */}
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-zinc-200">
              <input
                type="checkbox"
                checked={includeLmd}
                onChange={(event) => setIncludeLmd(event.target.checked)}
                disabled={isPacking}
                className="mt-0.5 rounded border-zinc-600 bg-zinc-900 accent-amber-500"
              />
              <span>
                <span className="font-medium">{t("mixExplorer.packModal.includeLmdLabel")}</span>
                <span className="block text-[11px] text-zinc-400">
                  {t("mixExplorer.packModal.includeLmdDescription")}
                </span>
              </span>
            </label>

            {/* include checksum - field */}
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-zinc-200">
              <input
                type="checkbox"
                checked={includeChecksum}
                onChange={(event) => setIncludeChecksum(event.target.checked)}
                disabled={isPacking}
                className="mt-0.5 rounded border-zinc-600 bg-zinc-900 accent-amber-500"
              />
              <span>
                <span className="font-medium">
                  {t("mixExplorer.packModal.includeChecksumLabel")}
                </span>
                <span className="block text-[11px] text-zinc-400">
                  {t("mixExplorer.packModal.includeChecksumDescription")}
                </span>
              </span>
            </label>

            {/* open after pack - field */}
            <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={openAfterPack}
                onChange={(event) => setOpenAfterPack(event.target.checked)}
                disabled={isPacking}
                className="rounded border-zinc-600 bg-zinc-900 accent-amber-500"
              />
              <span>{t("mixExplorer.packModal.openAfterPackLabel")}</span>
            </label>
          </div>

          {/* error feedback - component */}
          {errorMessage && (
            <div className="rounded border border-red-900/80 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {errorMessage}
            </div>
          )}
        </div>

        {/* modal actions - section */}
        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isPacking}
            className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={handlePackArchive}
            disabled={isPacking || !inputDirectory.trim() || !outputFilePath.trim()}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPacking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {isPacking
                ? t("mixExplorer.packModal.packing")
                : t("mixExplorer.packModal.packButton")}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
