import { AlertTriangle, CheckCircle2, Info, ListTree, Search, X, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "../../../i18n";
import type { IniDiagnosticDto, IniSectionDto } from "../../../types/ipc";

/** Props for the 4th-zone right-side INI Outline and Diagnostics Inspector. */
export interface IniOutlineInspectorProps {
  sections: readonly IniSectionDto[];
  diagnostics: readonly IniDiagnosticDto[];
  onJumpToLine: (line: number) => void;
}

/**
 * Right-side Contextual Inspector (4th Workbench zone) for the INI Editor.
 * - Top pane: filterable outline of every `[Section]` header with instant jump to `startLine`.
 * - Bottom pane: clickable list of diagnostics for the current INI file (errors, warnings, Frame Budget).
 */
export function IniOutlineInspector({
  sections,
  diagnostics,
  onJumpToLine,
}: IniOutlineInspectorProps) {
  const { t } = useTranslation();
  const [sectionQuery, setSectionQuery] = useState("");

  const filteredSections = useMemo(() => {
    const normalizedQuery = sectionQuery.trim().toLowerCase();
    if (!normalizedQuery) return sections;
    return sections.filter((section) =>
      section.name.toLowerCase().includes(normalizedQuery),
    );
  }, [sectionQuery, sections]);

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col overflow-hidden border-l border-zinc-800/90 bg-zinc-950">
      {/* sections outline - section */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800/90 px-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-zinc-200 uppercase">
            <ListTree className="h-3.5 w-3.5 text-amber-400" />
            {t("iniEditor.outline.sectionsTitle")}
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            {filteredSections.length}/{sections.length}
          </span>
        </div>

        {/* section search - field */}
        <div className="shrink-0 border-b border-zinc-800/70 p-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={sectionQuery}
              onChange={(event) => setSectionQuery(event.target.value)}
              placeholder={t("iniEditor.outline.filterPlaceholder")}
              className="h-7 w-full rounded border border-zinc-800 bg-zinc-900 pr-7 pl-7 text-xs text-zinc-200 placeholder-zinc-500 focus:border-amber-500/60 focus:outline-none"
            />
            {sectionQuery && (
              <button
                type="button"
                onClick={() => setSectionQuery("")}
                className="absolute right-1.5 rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                aria-label={t("iniEditor.outline.clearFilterAria")}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* section list - section */}
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {filteredSections.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-zinc-500">
              {sections.length === 0
                ? t("iniEditor.outline.emptySections")
                : t("iniEditor.outline.emptyFilteredSections")}
            </div>
          ) : (
            <ul className="space-y-0.5 px-1.5">
              {filteredSections.map((section) => (
                <li key={`${section.name}-${section.startLine}`}>
                  <button
                    type="button"
                    onClick={() => onJumpToLine(section.startLine)}
                    className="group flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs transition-colors hover:bg-zinc-900"
                    title={t("iniEditor.outline.jumpToSectionTitle", {
                      name: section.name,
                      startLine: section.startLine,
                      endLine: section.endLine,
                    })}
                  >
                    <span className="truncate font-mono text-amber-300/90 group-hover:text-amber-300">
                      [{section.name}]
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500 group-hover:text-zinc-400">
                      L{section.startLine}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* file diagnostics - section */}
      <div className="flex max-h-[42%] shrink-0 flex-col border-t border-zinc-800/90 bg-zinc-950">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-zinc-800/80 bg-zinc-900/60 px-3">
          <span className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
            {t("iniEditor.outline.diagnosticsTitle")}
          </span>
          <span className="font-mono text-[11px] text-zinc-500">{diagnostics.length}</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {diagnostics.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-3 text-xs text-emerald-400/90">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {t("iniEditor.outline.noDiagnostics")}
            </div>
          ) : (
            <ul className="divide-y divide-zinc-800/60">
              {diagnostics.map((diagnostic, index) => (
                <li key={`${diagnostic.code}-${diagnostic.line}-${index}`}>
                  <button
                    type="button"
                    onClick={() => onJumpToLine(diagnostic.line)}
                    className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-zinc-900/90"
                  >
                    {diagnostic.severity === "error" ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                    ) : diagnostic.severity === "warning" ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[10px] font-semibold text-zinc-300">
                          {diagnostic.code}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                          L{diagnostic.line}
                        </span>
                      </div>
                      {diagnostic.section && (
                        <div className="truncate font-mono text-[10px] text-amber-400/80">
                          [{diagnostic.section}]
                          {diagnostic.key ? ` · ${diagnostic.key}` : ""}
                        </div>
                      )}
                      <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
                        {diagnostic.message}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
