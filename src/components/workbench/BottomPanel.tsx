import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  Info,
  Loader2,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import { useDiagnosticsStore } from "../../stores/useDiagnosticsStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type {
  IniDiagnosticDto,
  IniDiagnosticSeverity,
  WorkbenchLogLevel,
} from "../../types/ipc";

type BottomPanelTab = "all" | "problems";

interface SeverityGroup {
  severity: IniDiagnosticSeverity;
  label: string;
  badgeClass: string;
  items: IniDiagnosticDto[];
}

/** Renders a compact level icon matching the log severity. */
function LogLevelIcon({ level }: { level: WorkbenchLogLevel }) {
  if (level === "error") return <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />;
  if (level === "warning")
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-yellow-400" />;
  if (level === "success")
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  return <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
}

/** Renders a severity icon for cross-file INI validation diagnostics. */
function DiagnosticSeverityIcon({ severity }: { severity: IniDiagnosticSeverity }) {
  if (severity === "error") return <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />;
  if (severity === "warning")
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-yellow-400" />;
  return <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
}

/**
 * Collapsible bottom diagnostics panel displaying timestamped workbench logs
 * and cross-file INI validation diagnostics grouped by severity with click-to-jump support.
 */
export function BottomPanel() {
  const { t } = useTranslation();

  const bottomPanelOpen = useWorkbenchStore((state) => state.bottomPanelOpen);
  const setBottomPanelOpen = useWorkbenchStore((state) => state.setBottomPanelOpen);
  const logs = useWorkbenchStore((state) => state.logs);
  const clearLogs = useWorkbenchStore((state) => state.clearLogs);
  const tabs = useWorkbenchStore((state) => state.tabs);
  const iniDocuments = useWorkbenchStore((state) => state.iniDocuments);
  const setActiveTab = useWorkbenchStore((state) => state.setActiveTab);

  const diagnostics = useDiagnosticsStore((state) => state.diagnostics);
  const isValidating = useDiagnosticsStore((state) => state.isValidating);
  const requestJumpToLine = useDiagnosticsStore((state) => state.requestJumpToLine);

  const [activeTab, setActivePanelTab] = useState<BottomPanelTab>("problems");

  const severityGroups = useMemo<SeverityGroup[]>(() => {
    const errors = diagnostics.filter((item) => item.severity === "error");
    const warnings = diagnostics.filter((item) => item.severity === "warning");
    const infos = diagnostics.filter((item) => item.severity === "info");

    const groups: SeverityGroup[] = [
      {
        severity: "error",
        label: t("workbench.bottomPanel.severityErrors"),
        badgeClass: "bg-red-500/15 text-red-300 border-red-500/30",
        items: errors,
      },
      {
        severity: "warning",
        label: t("workbench.bottomPanel.severityWarnings"),
        badgeClass: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30",
        items: warnings,
      },
      {
        severity: "info",
        label: t("workbench.bottomPanel.severityInfos"),
        badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/30",
        items: infos,
      },
    ];

    return groups.filter((group) => group.items.length > 0);
  }, [diagnostics, t]);

  if (!bottomPanelOpen) return null;

  /** Activates the open INI tab matching `diagnostic.file` and jumps to its 1-based line. */
  const handleJumpToDiagnostic = (diagnostic: IniDiagnosticDto) => {
    const normalizedFile = diagnostic.file.toLowerCase();
    const matchingTab = tabs.find((tab) => {
      if (tab.kind !== "ini" || tab.iniId === undefined) return false;
      const document = iniDocuments[tab.iniId];
      if (!document) return false;
      if (document.name.toLowerCase() === normalizedFile) return true;
      if (document.path && document.path.toLowerCase().endsWith(normalizedFile)) return true;
      return false;
    });

    if (!matchingTab || matchingTab.iniId === undefined) return;
    setActiveTab(matchingTab.id);
    requestJumpToLine(matchingTab.iniId, diagnostic.line);
  };

  return (
    <section
      aria-label={t("workbench.bottomPanel.ariaLabel")}
      className="flex h-full flex-col border-t border-zinc-800/90 bg-zinc-950"
    >
      {/* header - section */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-zinc-800/80 px-3 select-none">
        <div className="flex items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => setActivePanelTab("problems")}
            className={`flex items-center gap-1.5 border-b-2 py-1.5 font-medium transition-colors ${
              activeTab === "problems"
                ? "border-amber-400 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span>{t("workbench.bottomPanel.problemsTab", { count: diagnostics.length })}</span>
            {isValidating && <Loader2 className="h-3 w-3 animate-spin text-amber-400" />}
          </button>

          <button
            type="button"
            onClick={() => setActivePanelTab("all")}
            className={`border-b-2 py-1.5 font-medium transition-colors ${
              activeTab === "all"
                ? "border-amber-400 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {t("workbench.bottomPanel.logsTab", { count: logs.length })}
          </button>
        </div>

        <div className="flex items-center gap-1">
          {activeTab === "all" && (
            /* clear logs - action */
            <button
              type="button"
              onClick={clearLogs}
              title={t("workbench.bottomPanel.clearLogsTooltip")}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          {/* close panel - action */}
          <button
            type="button"
            onClick={() => setBottomPanelOpen(false)}
            title={t("workbench.bottomPanel.closePanelTooltip")}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* content viewport - section */}
      <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11px]">
        {activeTab === "problems" ? (
          severityGroups.length === 0 ? (
            <p className="py-4 text-center text-zinc-500">
              {t("workbench.bottomPanel.noProblems")}
            </p>
          ) : (
            <div className="space-y-2.5">
              {severityGroups.map((group) => (
                <div key={group.severity} className="space-y-1">
                  {/* severity group header - section */}
                  <div className="flex items-center gap-2 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                    <span className={`rounded border px-1.5 py-0.5 ${group.badgeClass}`}>
                      {group.label} ({group.items.length})
                    </span>
                  </div>

                  {/* diagnostic rows - section */}
                  <ul className="space-y-0.5">
                    {group.items.map((diagnostic, index) => (
                      <li key={`${diagnostic.file}-${diagnostic.line}-${diagnostic.code}-${index}`}>
                        <button
                          type="button"
                          onClick={() => handleJumpToDiagnostic(diagnostic)}
                          className="flex w-full items-start gap-2 rounded px-1.5 py-1 text-left transition-colors hover:bg-zinc-900"
                        >
                          <DiagnosticSeverityIcon severity={diagnostic.severity} />
                          <span className="inline-flex shrink-0 items-center gap-1 text-emerald-400">
                            <FileCode2 className="h-3 w-3" />
                            {diagnostic.file}:{diagnostic.line}
                          </span>
                          {diagnostic.section && (
                            <span className="shrink-0 rounded bg-zinc-800/90 px-1.5 text-[10px] text-amber-300">
                              [{diagnostic.section}]
                            </span>
                          )}
                          <span className="shrink-0 rounded bg-zinc-800/80 px-1 text-[10px] text-zinc-400">
                            {diagnostic.code}
                          </span>
                          <span className="min-w-0 flex-1 break-words text-zinc-200">
                            {diagnostic.message}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )
        ) : logs.length === 0 ? (
          <p className="py-4 text-center text-zinc-500">
            {t("workbench.bottomPanel.noLogs")}
          </p>
        ) : (
          <ul className="space-y-1">
            {logs.map((entry) => (
              <li
                key={entry.id}
                className="flex items-start gap-2 rounded px-1.5 py-0.5 hover:bg-zinc-900/70"
              >
                <LogLevelIcon level={entry.level} />
                <span className="shrink-0 text-zinc-500">{entry.timestamp}</span>
                <span className="shrink-0 rounded bg-zinc-800/90 px-1.5 text-[10px] text-zinc-300">
                  {entry.source}
                </span>
                <span className="break-all text-zinc-200">{entry.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
