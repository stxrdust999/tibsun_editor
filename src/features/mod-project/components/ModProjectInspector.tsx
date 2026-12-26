import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileArchive,
  FileCode2,
  FolderSync,
  History,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useTranslation } from "../../../i18n";
import type { Locale } from "../../../i18n";
import type { ModProjectStatusDto } from "../../../types/ipc";

/** Props for the 4th-zone right-side Mod Project Contextual Inspector. */
export interface ModProjectInspectorProps {
  project: ModProjectStatusDto;
}

/** Formats an ISO or RFC3339 timestamp string into a compact localized date/time label. */
function formatTimestampLabel(raw: string | null, locale: Locale): string {
  if (!raw) return "—";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * Right-side Contextual Inspector (4th Workbench zone) for the Mod Project view.
 * Displays the latest build report (sprites, INI merges, diagnostics, artifacts),
 * live game sync/backup status, and recent sync/rollback history.
 */
export function ModProjectInspector({ project }: ModProjectInspectorProps) {
  const { t, locale } = useTranslation();
  const { lastBuild, syncStatus } = project;
  const errorCount =
    lastBuild?.diagnostics.filter((entry) => entry.severity === "error").length ?? 0;
  const warningCount =
    lastBuild?.diagnostics.filter((entry) => entry.severity === "warning").length ?? 0;

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-hidden border-l border-zinc-800/90 bg-zinc-950">
      <div className="flex-1 overflow-y-auto">
        {/* last build status - section */}
        <div className="border-b border-zinc-800/90 px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
              <FileArchive className="h-3.5 w-3.5 text-amber-400" />
              {t("modProject.inspector.lastBuildTitle")}
            </span>

            {lastBuild ? (
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                  lastBuild.success
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-red-500/15 text-red-300"
                }`}
              >
                {lastBuild.success ? (
                  <CheckCircle2 className="h-2.5 w-2.5" />
                ) : (
                  <XCircle className="h-2.5 w-2.5" />
                )}
                {lastBuild.success
                  ? t("modProject.inspector.buildSuccess")
                  : t("modProject.inspector.buildFailed")}
              </span>
            ) : (
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                {t("modProject.inspector.buildPending")}
              </span>
            )}
          </div>

          {!lastBuild ? (
            <p className="rounded border border-zinc-800/80 bg-zinc-900/50 px-2.5 py-2 text-[11px] text-zinc-500">
              {t("modProject.inspector.noBuildYet")}
            </p>
          ) : (
            <div className="space-y-2.5 text-[11px]">
              {/* duration and timestamp - section */}
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3 text-zinc-500" />
                  {formatTimestampLabel(lastBuild.builtAt, locale)}
                </span>
                <span className="font-mono text-amber-300">{lastBuild.durationMs} ms</span>
              </div>

              {/* build counters grid - section */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="rounded border border-zinc-800/80 bg-zinc-900/70 px-2 py-1.5">
                  <div className="text-[10px] text-zinc-500">
                    {t("modProject.inspector.compiledSprites")}
                  </div>
                  <div className="font-mono font-semibold text-zinc-100">
                    {lastBuild.compiledSprites.length}
                    <span className="ml-1 text-[10px] font-normal text-zinc-500">
                      {t("modProject.inspector.cachedCount", {
                        count: lastBuild.skippedSprites.length,
                      })}
                    </span>
                  </div>
                </div>

                <div className="rounded border border-zinc-800/80 bg-zinc-900/70 px-2 py-1.5">
                  <div className="text-[10px] text-zinc-500">
                    {t("modProject.inspector.artifacts")}
                  </div>
                  <div className="font-mono font-semibold text-zinc-100">
                    {lastBuild.packedFiles.length} MIX
                    <span className="ml-1 text-[10px] font-normal text-zinc-500">
                      {t("modProject.inspector.looseCount", {
                        count: lastBuild.looseFiles.length,
                      })}
                    </span>
                  </div>
                </div>
              </div>

              {/* diagnostics summary - section */}
              <div className="flex items-center justify-between rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1.5">
                <span className="text-[10px] text-zinc-400">
                  {t("modProject.inspector.iniDiagnostics")}
                </span>
                <div className="flex items-center gap-2 font-mono text-[10px]">
                  <span className="inline-flex items-center gap-1 text-red-400">
                    <XCircle className="h-3 w-3" />
                    {errorCount}
                  </span>
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <AlertTriangle className="h-3 w-3" />
                    {warningCount}
                  </span>
                </div>
              </div>

              {/* ini merges summary - section */}
              {lastBuild.iniMerges.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                    <FileCode2 className="h-3 w-3 text-emerald-400" />
                    <span>
                      {t("modProject.inspector.iniMergesTitle", {
                        count: lastBuild.iniMerges.length,
                      })}
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {lastBuild.iniMerges.map((merge) => (
                      <li
                        key={merge.fileName}
                        className="rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-mono text-[11px] font-medium text-zinc-200">
                            {merge.fileName}
                          </span>
                          <span className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[9px] text-amber-300 uppercase">
                            {merge.mode}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[10px] text-zinc-400">
                          <span title={t("modProject.inspector.sectionsAddedTitle")}>
                            {t("modProject.inspector.sectionsAddedShort", {
                              count: merge.sectionsAdded,
                            })}
                          </span>
                          <span title={t("modProject.inspector.sectionsUpdatedTitle")}>
                            {t("modProject.inspector.sectionsUpdatedShort", {
                              count: merge.sectionsUpdated,
                            })}
                          </span>
                          <span title={t("modProject.inspector.keysSetTitle")}>
                            {t("modProject.inspector.keysSetShort", { count: merge.keysSet })}
                          </span>
                          {merge.keysRemoved > 0 && (
                            <span
                              title={t("modProject.inspector.keysRemovedTitle")}
                              className="text-red-300"
                            >
                              {t("modProject.inspector.keysRemovedShort", {
                                count: merge.keysRemoved,
                              })}
                            </span>
                          )}
                          {merge.listItemsAppended > 0 && (
                            <span
                              title={t("modProject.inspector.listItemsAppendedTitle")}
                              className="text-emerald-300"
                            >
                              {t("modProject.inspector.listItemsAppendedShort", {
                                count: merge.listItemsAppended,
                              })}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* generated artifacts - section */}
              {(lastBuild.outputMixPath || lastBuild.stageDir) && (
                <div className="space-y-1 rounded border border-zinc-800/80 bg-zinc-900/50 p-2 font-mono text-[10px]">
                  {lastBuild.outputMixPath && (
                    <div className="truncate text-amber-300" title={lastBuild.outputMixPath}>
                      MIX: {lastBuild.outputMixPath}
                    </div>
                  )}
                  <div className="truncate text-zinc-500" title={lastBuild.stageDir}>
                    Stage: {lastBuild.stageDir}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* game sync status - section */}
        <div className="border-b border-zinc-800/90 px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
              <FolderSync className="h-3.5 w-3.5 text-emerald-400" />
              {t("modProject.inspector.syncTitle")}
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                syncStatus.active
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-zinc-800 text-zinc-400"
              }`}
            >
              {syncStatus.active
                ? t("modProject.inspector.syncActive")
                : t("modProject.inspector.syncInactive")}
            </span>
          </div>

          <div className="space-y-2 text-[11px]">
            <div className="rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1.5">
              <div className="text-[10px] text-zinc-500">
                {t("modProject.inspector.targetDir")}
              </div>
              <div
                className="mt-0.5 truncate font-mono text-[10px] text-zinc-200"
                title={
                  syncStatus.gameDir ??
                  project.manifest.gameDir ??
                  t("modProject.inspector.notConfigured")
                }
              >
                {syncStatus.gameDir ??
                  project.manifest.gameDir ??
                  t("modProject.inspector.notConfigured")}
              </div>
              {syncStatus.lastSyncedAt && (
                <div className="mt-1 text-[10px] text-zinc-500">
                  {t("modProject.inspector.lastSync", {
                    timestamp: formatTimestampLabel(syncStatus.lastSyncedAt, locale),
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded border border-zinc-800/80 bg-zinc-900/70 px-2 py-1.5">
                <div className="text-[10px] text-zinc-500">
                  {t("modProject.inspector.deployed")}
                </div>
                <div className="font-mono font-semibold text-zinc-100">
                  {syncStatus.deployedFiles.length}
                </div>
              </div>
              <div className="rounded border border-zinc-800/80 bg-zinc-900/70 px-2 py-1.5">
                <div className="inline-flex items-center gap-1 text-[10px] text-zinc-500">
                  <ShieldCheck className="h-3 w-3 text-emerald-400" />
                  <span>{t("modProject.inspector.backups")}</span>
                </div>
                <div className="font-mono font-semibold text-zinc-100">
                  {syncStatus.backedUpFiles.length}
                </div>
              </div>
            </div>

            {syncStatus.deployedFiles.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                  {t("modProject.inspector.deployedFiles")}
                </div>
                <ul className="max-h-24 space-y-0.5 overflow-y-auto rounded border border-zinc-800/70 bg-zinc-900/50 p-1.5 font-mono text-[10px] text-zinc-300">
                  {syncStatus.deployedFiles.map((file) => (
                    <li key={file} className="truncate" title={file}>
                      {file}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* sync & rollback history - section */}
        <div className="px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
              <History className="h-3.5 w-3.5 text-sky-400" />
              {t("modProject.inspector.recentHistory")}
            </span>
            <span className="font-mono text-[10px] text-zinc-500">
              {syncStatus.history.length}
            </span>
          </div>

          {syncStatus.history.length === 0 ? (
            <p className="text-[11px] text-zinc-500">
              {t("modProject.inspector.noHistory")}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {syncStatus.history.slice(0, 12).map((entry, index) => (
                <li
                  key={`${entry.timestamp}-${entry.action}-${index}`}
                  className="rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase ${
                        entry.action === "sync" ? "text-emerald-300" : "text-amber-300"
                      }`}
                    >
                      {entry.action === "sync" ? (
                        <FolderSync className="h-2.5 w-2.5" />
                      ) : (
                        <RotateCcw className="h-2.5 w-2.5" />
                      )}
                      {entry.action === "sync"
                        ? t("modProject.inspector.actionSync")
                        : t("modProject.inspector.actionRollback")}
                    </span>
                    <span className="font-mono text-[9px] text-zinc-500">
                      {formatTimestampLabel(entry.timestamp, locale)}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-zinc-300">{entry.message}</p>
                  <div className="mt-0.5 truncate font-mono text-[9px] text-zinc-500">
                    {t("modProject.inspector.historyFilesCount", {
                      count: entry.filesCount,
                      gameDir: entry.gameDir,
                    })}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
