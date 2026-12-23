import { useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Trash2, X, XCircle } from "lucide-react";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { WorkbenchLogLevel } from "../../types/ipc";

type BottomPanelTab = "all" | "problems";

/** Renders a compact level icon matching the log severity. */
function LogLevelIcon({ level }: { level: WorkbenchLogLevel }) {
  if (level === "error") return <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />;
  if (level === "warning")
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  if (level === "success")
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  return <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
}

/**
 * Collapsible bottom diagnostics panel displaying timestamped workbench logs,
 * IPC feedback, and warning/error filtering.
 */
export function BottomPanel() {
  const bottomPanelOpen = useWorkbenchStore((state) => state.bottomPanelOpen);
  const setBottomPanelOpen = useWorkbenchStore((state) => state.setBottomPanelOpen);
  const logs = useWorkbenchStore((state) => state.logs);
  const clearLogs = useWorkbenchStore((state) => state.clearLogs);

  const [activeFilter, setActiveFilter] = useState<BottomPanelTab>("all");

  if (!bottomPanelOpen) return null;

  const problemLogs = logs.filter(
    (entry) => entry.level === "error" || entry.level === "warning",
  );
  const visibleLogs = activeFilter === "problems" ? problemLogs : logs;

  return (
    <section
      aria-label="Painel de Logs e Problemas"
      className="flex h-44 shrink-0 flex-col border-t border-zinc-800/90 bg-zinc-950"
    >
      {/* header - section */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-zinc-800/80 px-3 select-none">
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => setActiveFilter("all")}
            className={`border-b-2 py-1.5 font-medium transition-colors ${
              activeFilter === "all"
                ? "border-amber-400 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Logs ({logs.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter("problems")}
            className={`border-b-2 py-1.5 font-medium transition-colors ${
              activeFilter === "problems"
                ? "border-amber-400 text-zinc-100"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Problemas ({problemLogs.length})
          </button>
        </div>

        <div className="flex items-center gap-1">
          {/* clear logs - action */}
          <button
            type="button"
            onClick={clearLogs}
            title="Limpar logs"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          {/* close panel - action */}
          <button
            type="button"
            onClick={() => setBottomPanelOpen(false)}
            title="Fechar painel (Ctrl+J)"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* log output - section */}
      <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11px]">
        {visibleLogs.length === 0 ? (
          <p className="py-4 text-center text-zinc-500">
            {activeFilter === "problems"
              ? "Nenhum problema registrado."
              : "Nenhum log registrado nesta sessão."}
          </p>
        ) : (
          <ul className="space-y-1">
            {visibleLogs.map((entry) => (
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
