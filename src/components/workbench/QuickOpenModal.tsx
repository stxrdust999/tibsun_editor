import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  FileCode2,
  FileImage,
  FileQuestion,
  Film,
  FolderArchive,
  Map,
  Palette,
  Search,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import {
  iniOpenFromMix,
  shpOpenFromMix,
  tmpOpenFromMix,
  vxlOpenFromMix,
} from "../../services/tauri/commands";
import { useMixStore } from "../../stores/useMixStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { MixEntryDto, MixEntryKind } from "../../types/ipc";

interface IndexedEntry {
  mixId: number;
  mixName: string;
  entry: MixEntryDto;
  displayName: string;
}

const MAX_RESULTS = 60;

/**
 * Computes a fuzzy match score for `query` against `candidate`.
 * Returns `-1` when characters do not match in sequence; higher scores indicate tighter matches.
 */
function fuzzyScore(query: string, candidate: string): number {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) return 1;

  const normalizedCandidate = candidate.toLowerCase();
  const exactIndex = normalizedCandidate.indexOf(normalizedQuery);
  if (exactIndex === 0) return 1000 - normalizedCandidate.length;
  if (exactIndex > 0) return 600 - exactIndex * 4 - normalizedCandidate.length;

  let score = 0;
  let queryIndex = 0;
  let consecutiveBonus = 0;

  for (let candidateIndex = 0; candidateIndex < normalizedCandidate.length; candidateIndex++) {
    if (normalizedCandidate[candidateIndex] === normalizedQuery[queryIndex]) {
      score += 12 + consecutiveBonus;
      consecutiveBonus += 8;
      queryIndex++;
      if (queryIndex === normalizedQuery.length) return score - normalizedCandidate.length;
    } else consecutiveBonus = 0;
  }

  return -1;
}

/** Formats byte lengths into compact human-readable units. */
function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

/** Renders an icon matched to a MIX entry asset kind. */
function EntryKindIcon({ kind }: { kind: MixEntryKind }) {
  if (kind === "shp") return <FileImage className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
  if (kind === "pal") return <Palette className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  if (kind === "mix") return <FolderArchive className="h-3.5 w-3.5 shrink-0 text-violet-400" />;
  if (kind === "ini") return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  if (kind === "vxl") return <Box className="h-3.5 w-3.5 shrink-0 text-violet-400" />;
  if (kind === "hva") return <Film className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />;
  if (kind === "tmp") return <Map className="h-3.5 w-3.5 shrink-0 text-teal-400" />;
  return <FileQuestion className="h-3.5 w-3.5 shrink-0 text-zinc-500" />;
}

/**
 * Command-palette style fuzzy finder (`Ctrl+P`) across all entries of every open MIX archive.
 * Opening a `.shp` launches a ShpStudio tab, `.pal` activates the palette, and `.mix` drills into the nested archive.
 */
export function QuickOpenModal() {
  const { t } = useTranslation();

  const quickOpenVisible = useWorkbenchStore((state) => state.quickOpenVisible);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const sidebarVisible = useWorkbenchStore((state) => state.sidebarVisible);
  const toggleSidebar = useWorkbenchStore((state) => state.toggleSidebar);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const archives = useMixStore((state) => state.archives);
  const openNestedMix = useMixStore((state) => state.openNestedMix);
  const selectEntry = useMixStore((state) => state.selectEntry);
  const loadPaletteFromMix = usePaletteStore((state) => state.loadPaletteFromMix);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!quickOpenVisible) return;
    setQuery("");
    setHighlightedIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [quickOpenVisible]);

  const allEntries = useMemo<IndexedEntry[]>(() => {
    const collected: IndexedEntry[] = [];
    for (const archive of Object.values(archives)) {
      for (const entry of archive.entries) {
        collected.push({
          mixId: archive.mixId,
          mixName: archive.name,
          entry,
          displayName: entry.name ?? entry.idHex,
        });
      }
    }
    return collected;
  }, [archives]);

  const filteredResults = useMemo(() => {
    const scored: Array<{ item: IndexedEntry; score: number }> = [];
    for (const item of allEntries) {
      const target = `${item.displayName} ${item.entry.idHex} ${item.mixName}`;
      const score = fuzzyScore(query, target);
      if (score >= 0) scored.push({ item, score });
    }

    scored.sort((first, second) => second.score - first.score);
    return scored.slice(0, MAX_RESULTS).map((ranked) => ranked.item);
  }, [allEntries, query]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  if (!quickOpenVisible) return null;

  const handleActivateEntry = async (item: IndexedEntry) => {
    setQuickOpenVisible(false);
    const { mixId, entry } = item;

    if (entry.kind === "shp") {
      try {
        const shpInfo = await shpOpenFromMix(mixId, entry.id);
        await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
        openShpTab(shpInfo, { mixId, entryId: entry.id });
        addLog(
          "success",
          "QuickOpen",
          t("workbench.quickOpen.logs.shpOpened", { name: shpInfo.name, mixName: item.mixName }),
        );
      } catch (error) {
        addLog(
          "error",
          "QuickOpen",
          t("workbench.quickOpen.logs.shpOpenError", {
            name: item.displayName,
            error: String(error),
          }),
        );
      }
      return;
    }

    if (entry.kind === "ini") {
      try {
        const iniInfo = await iniOpenFromMix(mixId, entry.id);
        openIniTab(iniInfo, { mixId, entryId: entry.id });
        addLog(
          "success",
          "QuickOpen",
          t("workbench.quickOpen.logs.iniOpened", { name: iniInfo.name, mixName: item.mixName }),
        );
      } catch (error) {
        addLog(
          "error",
          "QuickOpen",
          t("workbench.quickOpen.logs.iniOpenError", {
            name: item.displayName,
            error: String(error),
          }),
        );
      }
      return;
    }

    if (entry.kind === "vxl") {
      try {
        const vxlInfo = await vxlOpenFromMix(mixId, entry.id);
        await applyAutoPalette(vxlInfo.name, 0, 0);
        openVxlTab(vxlInfo, { mixId, entryId: entry.id });
        addLog(
          "success",
          "QuickOpen",
          t("workbench.quickOpen.logs.vxlOpened", { name: vxlInfo.name, mixName: item.mixName }),
        );
      } catch (error) {
        addLog(
          "error",
          "QuickOpen",
          t("workbench.quickOpen.logs.vxlOpenError", {
            name: item.displayName,
            error: String(error),
          }),
        );
      }
      return;
    }

    if (entry.kind === "tmp") {
      try {
        const tmpInfo = await tmpOpenFromMix(mixId, entry.id);
        await applyAutoPalette(tmpInfo.name, tmpInfo.tileWidth, tmpInfo.tileHeight);
        openTmpTab(tmpInfo, { mixId, entryId: entry.id });
        addLog(
          "success",
          "QuickOpen",
          t("workbench.quickOpen.logs.tmpOpened", { name: tmpInfo.name, mixName: item.mixName }),
        );
      } catch (error) {
        addLog(
          "error",
          "QuickOpen",
          t("workbench.quickOpen.logs.tmpOpenError", {
            name: item.displayName,
            error: String(error),
          }),
        );
      }
      return;
    }

    if (entry.kind === "pal") {
      await loadPaletteFromMix(mixId, entry.id);
      return;
    }

    if (entry.kind === "mix") {
      if (!sidebarVisible) toggleSidebar();
      await openNestedMix(mixId, entry.id);
      return;
    }

    selectEntry(mixId, entry.id);
    if (!sidebarVisible) toggleSidebar();
    addLog(
      "info",
      "QuickOpen",
      t("workbench.quickOpen.logs.entrySelected", {
        name: item.displayName,
        mixName: item.mixName,
      }),
    );
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setQuickOpenVisible(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((current) =>
        filteredResults.length === 0 ? 0 : (current + 1) % filteredResults.length,
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((current) =>
        filteredResults.length === 0
          ? 0
          : (current - 1 + filteredResults.length) % filteredResults.length,
      );
      return;
    }

    if (event.key === "Enter" && filteredResults[highlightedIndex]) {
      event.preventDefault();
      void handleActivateEntry(filteredResults[highlightedIndex]);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("workbench.quickOpen.ariaLabel")}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-20 backdrop-blur-xs"
      onClick={() => setQuickOpenVisible(false)}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-lg border border-zinc-700/90 bg-zinc-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* search input - field */}
        <div className="flex items-center gap-2.5 border-b border-zinc-800 px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-amber-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("workbench.quickOpen.placeholder")}
            className="w-full bg-transparent text-sm text-zinc-100 placeholder-zinc-500 outline-none"
          />
          <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            ESC
          </kbd>
        </div>

        {/* results list - section */}
        <div className="max-h-96 overflow-y-auto py-1">
          {allEntries.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-zinc-500">
              {t("workbench.quickOpen.noMixOpen")}
            </p>
          ) : filteredResults.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-zinc-500">
              {t("workbench.quickOpen.noResults", { query })}
            </p>
          ) : (
            <ul>
              {filteredResults.map((item, index) => {
                const isSelected = index === highlightedIndex;
                return (
                  <li key={`${item.mixId}-${item.entry.id}`}>
                    <button
                      type="button"
                      onMouseEnter={() => setHighlightedIndex(index)}
                      onClick={() => void handleActivateEntry(item)}
                      className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-amber-500/15 text-zinc-100"
                          : "text-zinc-300 hover:bg-zinc-800/70"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <EntryKindIcon kind={item.entry.kind} />
                        <span className="truncate font-medium">{item.displayName}</span>
                        <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {item.mixName}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-400">
                          {item.entry.kind}
                        </span>
                        <span className="w-16 text-right font-mono text-[10px] text-zinc-500">
                          {formatBytes(item.entry.size)}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* footer hints - section */}
        <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/70 px-3.5 py-1.5 text-[10px] text-zinc-500">
          <span>{t("workbench.quickOpen.footerHints")}</span>
          <span>{t("workbench.quickOpen.resultCount", { count: filteredResults.length })}</span>
        </div>
      </div>
    </div>
  );
}
