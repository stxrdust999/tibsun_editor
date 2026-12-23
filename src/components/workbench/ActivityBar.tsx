import { useState } from "react";
import {
  FileCode2,
  FileImage,
  FilePlus2,
  FolderArchive,
  FolderOpen,
  ImagePlus,
  Search,
  Terminal,
  X,
} from "lucide-react";
import {
  iniOpenFile,
  openFileDialog,
  shpCreateNew,
  shpImportPng,
  shpOpenFile,
} from "../../services/tauri/commands";
import { useMixStore } from "../../stores/useMixStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";

/**
 * Leftmost vertical Activity Bar providing quick access to the MIX Explorer,
 * file creation/import workflows, Quick Open, and bottom diagnostics panel.
 */
export function ActivityBar() {
  const activeSection = useWorkbenchStore((state) => state.activeSection);
  const sidebarVisible = useWorkbenchStore((state) => state.sidebarVisible);
  const bottomPanelOpen = useWorkbenchStore((state) => state.bottomPanelOpen);
  const setActiveSection = useWorkbenchStore((state) => state.setActiveSection);
  const toggleSidebar = useWorkbenchStore((state) => state.toggleSidebar);
  const toggleBottomPanel = useWorkbenchStore((state) => state.toggleBottomPanel);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const openMixFile = useMixStore((state) => state.openMixFile);
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const [newShpModalOpen, setNewShpModalOpen] = useState(false);
  const [newShpName, setNewShpName] = useState("novo_sprite.shp");
  const [newShpWidth, setNewShpWidth] = useState(48);
  const [newShpHeight, setNewShpHeight] = useState(48);
  const [newShpFrames, setNewShpFrames] = useState(1);

  const handleExplorerClick = () => {
    if (activeSection === "explorer") {
      toggleSidebar();
      return;
    }
    setActiveSection("explorer");
    if (!sidebarVisible) toggleSidebar();
  };

  const handleOpenMix = async () => {
    try {
      const selected = await openFileDialog({
        title: "Abrir arquivo MIX",
        filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
      });
      if (typeof selected === "string") await openMixFile(selected);
    } catch (error) {
      addLog("error", "MIX", `Erro ao selecionar arquivo MIX: ${String(error)}`);
    }
  };

  const handleOpenShp = async () => {
    try {
      const selected = await openFileDialog({
        title: "Abrir arquivo SHP",
        filters: [{ name: "Tiberian Sun SHP", extensions: ["shp"] }],
      });
      if (typeof selected !== "string") return;
      const shpInfo = await shpOpenFile(selected);
      await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
      openShpTab(shpInfo);
      addLog("success", "SHP", `Sprite "${shpInfo.name}" aberto (${shpInfo.frameCount} frames).`);
    } catch (error) {
      addLog("error", "SHP", `Erro ao abrir arquivo SHP: ${String(error)}`);
    }
  };

  const handleOpenIni = async () => {
    try {
      const selected = await openFileDialog({
        title: "Abrir arquivo INI",
        filters: [{ name: "Tiberian Sun INI", extensions: ["ini"] }],
      });
      if (typeof selected !== "string") return;
      const iniInfo = await iniOpenFile(selected);
      openIniTab(iniInfo);
      addLog(
        "success",
        "INI",
        `Configuração "${iniInfo.name}" aberta (${iniInfo.sections.length} seções).`,
      );
    } catch (error) {
      addLog("error", "INI", `Erro ao abrir arquivo INI: ${String(error)}`);
    }
  };

  const handleImportPng = async () => {
    if (activePaletteId === null) {
      addLog("warning", "SHP", "Carregue uma paleta antes de importar imagens PNG.");
      return;
    }

    try {
      const selected = await openFileDialog({
        title: "Importar PNGs para SHP",
        multiple: true,
        filters: [{ name: "Imagens PNG", extensions: ["png"] }],
      });
      if (!selected) return;

      const filePaths = Array.isArray(selected) ? selected : [selected];
      if (filePaths.length === 0) return;

      const shpInfo = await shpImportPng(filePaths, activePaletteId, "floyd-steinberg", true);
      openShpTab(shpInfo);
      addLog(
        "success",
        "SHP",
        `${filePaths.length} PNG(s) importado(s) em "${shpInfo.name}".`,
      );
    } catch (error) {
      addLog("error", "SHP", `Falha ao importar PNGs: ${String(error)}`);
    }
  };

  const handleCreateNewShp = async () => {
    const trimmedName = newShpName.trim() || "novo_sprite.shp";
    const safeWidth = Math.max(1, Math.min(1024, Math.floor(newShpWidth)));
    const safeHeight = Math.max(1, Math.min(1024, Math.floor(newShpHeight)));
    const safeFrames = Math.max(1, Math.min(512, Math.floor(newShpFrames)));

    try {
      const shpInfo = await shpCreateNew(trimmedName, safeWidth, safeHeight, safeFrames);
      openShpTab(shpInfo);
      setNewShpModalOpen(false);
      addLog(
        "success",
        "SHP",
        `Novo SHP "${shpInfo.name}" criado (${safeWidth}×${safeHeight}, ${safeFrames} frame(s)).`,
      );
    } catch (error) {
      addLog("error", "SHP", `Falha ao criar SHP: ${String(error)}`);
    }
  };

  return (
    <>
      {/* activity bar - section */}
      <aside
        aria-label="Barra de Atividades"
        className="flex w-12 shrink-0 flex-col items-center justify-between border-r border-zinc-800/90 bg-zinc-950 py-2 select-none"
      >
        {/* primary actions - section */}
        <div className="flex flex-col items-center gap-1.5">
          {/* explorer toggle - action */}
          <button
            type="button"
            onClick={handleExplorerClick}
            title="MIX Explorer (Ctrl+B)"
            className={`relative flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
              sidebarVisible && activeSection === "explorer"
                ? "bg-amber-500/15 text-amber-400"
                : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100"
            }`}
          >
            {sidebarVisible && activeSection === "explorer" && (
              <span className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-r bg-amber-400" />
            )}
            <FolderArchive className="h-4 w-4" />
          </button>

          <div className="my-1 h-px w-6 bg-zinc-800" />

          {/* open mix - action */}
          <button
            type="button"
            onClick={handleOpenMix}
            title="Abrir arquivo .mix"
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
          >
            <FolderOpen className="h-4 w-4" />
          </button>

          {/* open shp - action */}
          <button
            type="button"
            onClick={handleOpenShp}
            title="Abrir arquivo .shp"
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
          >
            <FileImage className="h-4 w-4" />
          </button>

          {/* open ini - action */}
          <button
            type="button"
            onClick={handleOpenIni}
            title="Abrir arquivo .ini"
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
          >
            <FileCode2 className="h-4 w-4" />
          </button>

          {/* new shp - action */}
          <button
            type="button"
            onClick={() => setNewShpModalOpen(true)}
            title="Novo arquivo .shp"
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
          >
            <FilePlus2 className="h-4 w-4" />
          </button>

          {/* import png - action */}
          <button
            type="button"
            onClick={handleImportPng}
            title="Importar PNGs para SHP"
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
          >
            <ImagePlus className="h-4 w-4" />
          </button>
        </div>

        {/* utility actions - section */}
        <div className="flex flex-col items-center gap-1.5">
          {/* quick open - action */}
          <button
            type="button"
            onClick={() => setQuickOpenVisible(true)}
            title="Busca Rápida (Ctrl+P)"
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
          >
            <Search className="h-4 w-4" />
          </button>

          {/* bottom panel toggle - action */}
          <button
            type="button"
            onClick={toggleBottomPanel}
            title="Alternar Painel de Logs (Ctrl+J)"
            className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
              bottomPanelOpen
                ? "bg-zinc-800 text-amber-400"
                : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100"
            }`}
          >
            <Terminal className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* new shp modal - component */}
      {newShpModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs"
          onClick={() => setNewShpModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-lg border border-zinc-700/80 bg-zinc-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">Novo Sprite SHP</h2>
              <button
                type="button"
                onClick={() => setNewShpModalOpen(false)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* presets - section */}
            <div className="mb-3 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setNewShpName("cameo.shp");
                  setNewShpWidth(60);
                  setNewShpHeight(48);
                  setNewShpFrames(1);
                }}
                className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-300 hover:bg-amber-500/20"
              >
                Cameo 60×48
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewShpName("infantry.shp");
                  setNewShpWidth(48);
                  setNewShpHeight(48);
                  setNewShpFrames(8);
                }}
                className="rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-700"
              >
                Unidade 48×48
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewShpName("building.shp");
                  setNewShpWidth(96);
                  setNewShpHeight(96);
                  setNewShpFrames(2);
                }}
                className="rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-700"
              >
                Estrutura 96×96
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              {/* name - field */}
              <label className="block">
                <span className="mb-1 block text-zinc-400">Nome do arquivo</span>
                <input
                  type="text"
                  value={newShpName}
                  onChange={(event) => setNewShpName(event.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                {/* width - field */}
                <label className="block">
                  <span className="mb-1 block text-zinc-400">Largura</span>
                  <input
                    type="number"
                    min={1}
                    max={1024}
                    value={newShpWidth}
                    onChange={(event) => setNewShpWidth(Number(event.target.value))}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                  />
                </label>

                {/* height - field */}
                <label className="block">
                  <span className="mb-1 block text-zinc-400">Altura</span>
                  <input
                    type="number"
                    min={1}
                    max={1024}
                    value={newShpHeight}
                    onChange={(event) => setNewShpHeight(Number(event.target.value))}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                  />
                </label>

                {/* frames - field */}
                <label className="block">
                  <span className="mb-1 block text-zinc-400">Frames</span>
                  <input
                    type="number"
                    min={1}
                    max={512}
                    value={newShpFrames}
                    onChange={(event) => setNewShpFrames(Number(event.target.value))}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                  />
                </label>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewShpModalOpen(false)}
                className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleCreateNewShp}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-amber-400"
              >
                Criar SHP
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
