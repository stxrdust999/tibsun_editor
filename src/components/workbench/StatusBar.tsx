import { AlertTriangle, FolderArchive, Palette, Search, Terminal, XCircle } from "lucide-react";
import { openFileDialog } from "../../services/tauri/commands";
import { useMixStore } from "../../stores/useMixStore";
import { REMAP_PRESETS, usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";
import type { RgbTuple } from "../../types/ipc";

/** Compares two optional RGB tuples for equality to highlight the active remap preset. */
function isSameRgb(first: RgbTuple | null, second: RgbTuple | null): boolean {
  if (first === null || second === null) return first === second;
  return first[0] === second[0] && first[1] === second[1] && first[2] === second[2];
}

/**
 * Compact IDE status bar pinned to the bottom of the workbench.
 * Exposes diagnostics counters, active palette switching, faction remap selection,
 * and Quick Open access.
 */
export function StatusBar() {
  const logs = useWorkbenchStore((state) => state.logs);
  const toggleBottomPanel = useWorkbenchStore((state) => state.toggleBottomPanel);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const rootMixCount = useMixStore((state) => state.rootMixIds.length);

  const palettes = usePaletteStore((state) => state.palettes);
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const activePalette = usePaletteStore((state) => state.activePalette);
  const remapColor = usePaletteStore((state) => state.remapColor);
  const selectPalette = usePaletteStore((state) => state.selectPalette);
  const loadPaletteFile = usePaletteStore((state) => state.loadPaletteFile);
  const setRemapColor = usePaletteStore((state) => state.setRemapColor);

  const errorCount = logs.filter((entry) => entry.level === "error").length;
  const warningCount = logs.filter((entry) => entry.level === "warning").length;

  const activePreset =
    REMAP_PRESETS.find((preset) => isSameRgb(preset.rgb, remapColor)) ?? REMAP_PRESETS[0];

  const handlePaletteSelectChange = async (value: string) => {
    if (value === "__load__") {
      try {
        const selected = await openFileDialog({
          title: "Carregar paleta (.pal)",
          filters: [{ name: "Paletas Westwood / JASC", extensions: ["pal"] }],
        });
        if (typeof selected === "string") await loadPaletteFile(selected);
      } catch (error) {
        addLog("error", "Paleta", `Erro ao selecionar paleta: ${String(error)}`);
      }
      return;
    }

    const parsedId = Number(value);
    if (!Number.isNaN(parsedId)) await selectPalette(parsedId);
  };

  const handleRemapChange = (presetId: string) => {
    const matchedPreset = REMAP_PRESETS.find((preset) => preset.id === presetId);
    if (matchedPreset) setRemapColor(matchedPreset.rgb);
  };

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-zinc-800/90 bg-zinc-950 px-2.5 text-[11px] text-zinc-400 select-none">
      {/* left diagnostics - section */}
      <div className="flex items-center gap-3">
        {/* logs button - action */}
        <button
          type="button"
          onClick={toggleBottomPanel}
          title="Alternar painel de Logs / Problemas (Ctrl+J)"
          className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-zinc-800 hover:text-zinc-200"
        >
          <Terminal className="h-3 w-3 text-amber-400" />
          <span className="flex items-center gap-1">
            <XCircle className="h-3 w-3 text-red-400" />
            {errorCount}
          </span>
          <span className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 text-amber-400" />
            {warningCount}
          </span>
        </button>

        {/* mix count - section */}
        <span className="flex items-center gap-1 text-zinc-500">
          <FolderArchive className="h-3 w-3" />
          {rootMixCount} MIX aberto{rootMixCount === 1 ? "" : "s"}
        </span>
      </div>

      {/* right controls - section */}
      <div className="flex items-center gap-3">
        {/* active palette selector - field */}
        <label className="flex items-center gap-1.5">
          <Palette className="h-3 w-3 text-amber-400" />
          <span className="sr-only">Paleta ativa</span>
          <select
            value={activePaletteId ?? ""}
            onChange={(event) => void handlePaletteSelectChange(event.target.value)}
            className="cursor-pointer rounded bg-transparent pr-1 text-[11px] text-zinc-200 outline-none hover:bg-zinc-800"
          >
            {palettes.length === 0 && (
              <option value="" className="bg-zinc-900">
                {activePalette?.name ?? "Sem paleta"}
              </option>
            )}
            {palettes.map((palette) => (
              <option key={palette.palId} value={palette.palId} className="bg-zinc-900">
                {palette.name}
              </option>
            ))}
            <option value="__load__" className="bg-zinc-900 text-amber-300">
              + Carregar arquivo .pal...
            </option>
          </select>
        </label>

        {/* remap selector - field */}
        <label className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full border border-zinc-600"
            style={{
              backgroundColor: activePreset.rgb
                ? `rgb(${activePreset.rgb[0]}, ${activePreset.rgb[1]}, ${activePreset.rgb[2]})`
                : "transparent",
            }}
          />
          <span className="sr-only">Cor de Remap da Facção</span>
          <select
            value={activePreset.id}
            onChange={(event) => handleRemapChange(event.target.value)}
            className="cursor-pointer rounded bg-transparent pr-1 text-[11px] text-zinc-200 outline-none hover:bg-zinc-800"
          >
            {REMAP_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id} className="bg-zinc-900">
                Remap: {preset.label}
              </option>
            ))}
          </select>
        </label>

        {/* quick open trigger - action */}
        <button
          type="button"
          onClick={() => setQuickOpenVisible(true)}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <Search className="h-3 w-3" />
          <span>Ctrl+P</span>
        </button>
      </div>
    </footer>
  );
}
