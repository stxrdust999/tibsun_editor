import {
  Box,
  Boxes,
  FileCode2,
  FileImage,
  FilePlus2,
  FolderArchive,
  ImagePlus,
  Layers,
  Map,
  Palette,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  iniOpenFile,
  openFileDialog,
  shpCreateNew,
  shpImportPng,
  shpOpenFile,
  tmpOpenFile,
  vxlCreateNew,
  vxlImportExternal,
  vxlOpenFile,
} from "../../services/tauri/commands";
import { useMixStore } from "../../stores/useMixStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";

/**
 * Landing view displayed in the Welcome tab with direct shortcuts for opening MIX/SHP files,
 * creating Cameos or sprites, importing PNG sequences, and loading palettes.
 */
export function WelcomeView() {
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const openMixFile = useMixStore((state) => state.openMixFile);
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const loadPaletteFile = usePaletteStore((state) => state.loadPaletteFile);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);

  const handleOpenMix = async () => {
    try {
      const selected = await openFileDialog({
        title: "Abrir arquivo MIX",
        filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
      });
      if (typeof selected === "string") await openMixFile(selected);
    } catch (error) {
      addLog("error", "MIX", `Erro ao abrir arquivo MIX: ${String(error)}`);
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

  const handleCreateCameo = async () => {
    try {
      const shpInfo = await shpCreateNew("cameo.shp", 60, 48, 1);
      openShpTab(shpInfo, { initialDirty: true });
      addLog("success", "SHP", "Novo Cameo 60×48 criado.");
    } catch (error) {
      addLog("error", "SHP", `Erro ao criar Cameo: ${String(error)}`);
    }
  };

  const handleCreateSprite = async () => {
    try {
      const shpInfo = await shpCreateNew("unidade.shp", 48, 48, 8);
      openShpTab(shpInfo, { initialDirty: true });
      addLog("success", "SHP", "Novo sprite 48×48 (8 frames) criado.");
    } catch (error) {
      addLog("error", "SHP", `Erro ao criar sprite: ${String(error)}`);
    }
  };

  const handleImportPng = async () => {
    if (activePaletteId === null) {
      addLog("warning", "SHP", "Carregue uma paleta antes de importar PNGs.");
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
      openShpTab(shpInfo, { initialDirty: true });
    } catch (error) {
      addLog("error", "SHP", `Erro ao importar PNGs: ${String(error)}`);
    }
  };

  const handleLoadPalette = async () => {
    try {
      const selected = await openFileDialog({
        title: "Carregar paleta (.pal)",
        filters: [{ name: "Paletas Westwood / JASC", extensions: ["pal"] }],
      });
      if (typeof selected === "string") await loadPaletteFile(selected);
    } catch (error) {
      addLog("error", "Paleta", `Erro ao carregar paleta: ${String(error)}`);
    }
  };

  const handleCreateVxl = async () => {
    if (activePaletteId === null) {
      addLog("warning", "VXL", "Carregue uma paleta antes de criar um modelo VXL.");
      return;
    }

    try {
      const vxlInfo = await vxlCreateNew("unidade_3d.vxl", 24, 24, 16, activePaletteId);
      openVxlTab(vxlInfo, { initialDirty: true });
      addLog("success", "VXL", `Novo VXL "${vxlInfo.name}" criado (24×24×16).`);
    } catch (error) {
      addLog("error", "VXL", `Erro ao criar VXL: ${String(error)}`);
    }
  };

  const handleOpenVxl = async () => {
    try {
      const selected = await openFileDialog({
        title: "Abrir arquivo VXL",
        filters: [{ name: "Tiberian Sun VXL", extensions: ["vxl"] }],
      });
      if (typeof selected !== "string") return;
      const vxlInfo = await vxlOpenFile(selected);
      await applyAutoPalette(vxlInfo.name, 0, 0);
      openVxlTab(vxlInfo);
      addLog(
        "success",
        "VXL",
        `Modelo "${vxlInfo.name}" aberto (${vxlInfo.sections.length} seção(ões)).`,
      );
    } catch (error) {
      addLog("error", "VXL", `Erro ao abrir arquivo VXL: ${String(error)}`);
    }
  };

  const handleImportExternalVxl = async () => {
    if (activePaletteId === null) {
      addLog("warning", "VXL", "Carregue uma paleta antes de importar modelos .vox/.obj.");
      return;
    }

    try {
      const selected = await openFileDialog({
        title: "Importar MagicaVoxel (.vox) ou Wavefront (.obj)",
        filters: [{ name: "Modelos 3D (.vox / .obj)", extensions: ["vox", "obj"] }],
      });
      if (typeof selected !== "string") return;
      const vxlInfo = await vxlImportExternal(selected, activePaletteId, 48);
      openVxlTab(vxlInfo, { initialDirty: true });
      addLog(
        "success",
        "VXL",
        `Modelo "${vxlInfo.name}" importado (${vxlInfo.sections.length} seção(ões)).`,
      );
    } catch (error) {
      addLog("error", "VXL", `Erro ao importar .vox/.obj: ${String(error)}`);
    }
  };

  const handleOpenTmp = async () => {
    try {
      const selected = await openFileDialog({
        title: "Abrir arquivo TMP",
        filters: [{ name: "Tiberian Sun TMP", extensions: ["tmp", "tem", "sno"] }],
      });
      if (typeof selected !== "string") return;
      const tmpInfo = await tmpOpenFile(selected);
      await applyAutoPalette(tmpInfo.name, tmpInfo.tileWidth, tmpInfo.tileHeight);
      openTmpTab(tmpInfo);
      addLog(
        "success",
        "TMP",
        `Terreno "${tmpInfo.name}" aberto (${tmpInfo.blocksX}×${tmpInfo.blocksY}, ${tmpInfo.tileCount} sub-tile(s)).`,
      );
    } catch (error) {
      addLog("error", "TMP", `Erro ao abrir arquivo TMP: ${String(error)}`);
    }
  };

  return (
    <div className="flex h-full w-full flex-col items-center overflow-y-auto bg-zinc-900/95 p-8 text-zinc-200">
      <div className="my-auto w-full max-w-2xl space-y-8">
        {/* hero header - section */}
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10">
            <Layers className="h-6 w-6 text-amber-400" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
              TibSun Editor
            </h1>
            <p className="text-xs text-zinc-400">
              Workbench nativo para assets MIX, SHP, VXL/HVA, TMP, INI e Paletas de Command &amp;
              Conquer: Tiberian Sun / Firestorm
            </p>
          </div>
        </div>

        {/* quick actions - section */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleOpenMix()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-amber-500/50 hover:bg-zinc-950"
          >
            <FolderArchive className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Abrir Arquivo .mix</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Navegue por arquivos MIX criptografados, aninhados e extraia ou empacote pastas.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenShp()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-sky-500/50 hover:bg-zinc-950"
          >
            <FileImage className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Abrir Sprite .shp</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Edite frames pixel-a-pixel com Live Preview 1:1/2:1, sombras pareadas e remap.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenIni()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-emerald-500/50 hover:bg-zinc-950"
          >
            <FileCode2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Abrir Config .ini</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Edite rules.ini e art.ini com validação cruzada VFS, Frame Budget e Ctrl+Click.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleCreateCameo()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-amber-500/50 hover:bg-zinc-950"
          >
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Novo Cameo (60×48)</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Inicie um ícone de sidebar já configurado para o Cameo Studio com bevel e texto.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleCreateSprite()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-zinc-600 hover:bg-zinc-950"
          >
            <FilePlus2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Novo Sprite (48×48)</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Crie um SHP em branco com 8 frames para unidades, efeitos ou projéteis.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleImportPng()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-zinc-600 hover:bg-zinc-950"
          >
            <ImagePlus className="mt-0.5 h-5 w-5 shrink-0 text-violet-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Importar PNGs → .shp</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Quantize sequências PNG para a paleta ativa preservando transparência e remap.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleCreateVxl()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-violet-500/50 hover:bg-zinc-950"
          >
            <Boxes className="mt-0.5 h-5 w-5 shrink-0 text-violet-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Novo VXL (3D)</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Construa unidades 3D bloco a bloco sobre fundação grid com simetria e normais TS.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenVxl()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-violet-500/50 hover:bg-zinc-950"
          >
            <Box className="mt-0.5 h-5 w-5 shrink-0 text-violet-300" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Abrir .vxl</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Inspecione e edite modelos voxel 3D com animações .hva e remap de facção ao vivo.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleImportExternalVxl()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-fuchsia-500/50 hover:bg-zinc-950"
          >
            <Upload className="mt-0.5 h-5 w-5 shrink-0 text-fuchsia-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Importar .vox / .obj</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Converta modelos MagicaVoxel (.vox) ou malhas .obj para VXL quantizado no TS.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenTmp()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-teal-500/50 hover:bg-zinc-950"
          >
            <Map className="mt-0.5 h-5 w-5 shrink-0 text-teal-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Abrir .tmp</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Visualize tiles isométricos 48×24 com ExtraData, Z-Buffer e cores de radar.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleLoadPalette()}
            className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5 text-left transition-colors hover:border-zinc-600 hover:bg-zinc-950"
          >
            <Palette className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <div className="text-sm font-medium text-zinc-100">Carregar Paleta .pal</div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Suporte a paletas Westwood 768B (unittem, isotem, cameo) e JASC-PAL.
              </p>
            </div>
          </button>
        </div>

        {/* shortcuts - section */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/50 px-4 py-2.5 text-xs text-zinc-400">
          <button
            type="button"
            onClick={() => setQuickOpenVisible(true)}
            className="flex items-center gap-1.5 text-zinc-300 hover:text-amber-400"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Busca Rápida nos MIXs abertos</span>
            <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px]">Ctrl+P</kbd>
          </button>

          <div className="flex items-center gap-4 text-[11px] text-zinc-500">
            <span>
              <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-zinc-300">Ctrl+B</kbd>{" "}
              Explorer
            </span>
            <span>
              <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-zinc-300">Ctrl+J</kbd>{" "}
              Logs
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
