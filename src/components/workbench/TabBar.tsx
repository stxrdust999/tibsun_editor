import { Box, FileCode2, FileImage, Home, Map, Search, X } from "lucide-react";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";

/**
 * Horizontal editor tab bar showing open SHP documents and the Welcome tab,
 * with dirty-state indicators, middle-click closing, and a Quick Open trigger.
 */
export function TabBar() {
  const tabs = useWorkbenchStore((state) => state.tabs);
  const activeTabId = useWorkbenchStore((state) => state.activeTabId);
  const setActiveTab = useWorkbenchStore((state) => state.setActiveTab);
  const closeTab = useWorkbenchStore((state) => state.closeTab);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);

  return (
    <header className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800/90 bg-zinc-950 select-none">
      {/* tabs list - section */}
      <div className="flex h-full min-w-0 flex-1 items-center overflow-x-auto">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") setActiveTab(tab.id);
              }}
              onMouseDown={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  void closeTab(tab.id);
                }
              }}
              className={`group relative flex h-full max-w-52 shrink-0 cursor-pointer items-center gap-2 border-r border-zinc-800/80 px-3 text-xs transition-colors ${
                isActive
                  ? "bg-zinc-900 text-zinc-100"
                  : "bg-zinc-950 text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200"
              }`}
            >
              {isActive && (
                <span className="absolute top-0 right-0 left-0 h-0.5 bg-amber-400" />
              )}

              {tab.kind === "welcome" ? (
                <Home className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              ) : tab.kind === "ini" ? (
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : tab.kind === "vxl" ? (
                <Box className="h-3.5 w-3.5 shrink-0 text-violet-400" />
              ) : tab.kind === "tmp" ? (
                <Map className="h-3.5 w-3.5 shrink-0 text-teal-400" />
              ) : (
                <FileImage className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              )}

              <span className="truncate font-medium">{tab.title}</span>

              {tab.dirty && (
                <span
                  title="Alterações não salvas"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                />
              )}

              <button
                type="button"
                aria-label={`Fechar aba ${tab.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void closeTab(tab.id);
                }}
                className="ml-1 flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-500 opacity-70 transition-opacity hover:bg-zinc-700/80 hover:text-zinc-100 group-hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* quick open shortcut - action */}
      <button
        type="button"
        onClick={() => setQuickOpenVisible(true)}
        title="Busca Rápida de Assets (Ctrl+P)"
        className="mx-2 flex shrink-0 items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
      >
        <Search className="h-3 w-3" />
        <span className="hidden sm:inline">Buscar</span>
        <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-zinc-300">
          Ctrl+P
        </kbd>
      </button>
    </header>
  );
}
