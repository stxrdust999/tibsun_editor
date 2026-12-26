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
import { useTranslation } from "../../i18n";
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
  const { t } = useTranslation();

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
        title: t("workbench.activityBar.dialogs.openMixTitle"),
        filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
      });
      if (typeof selected === "string") await openMixFile(selected);
    } catch (error) {
      addLog("error", "MIX", t("workbench.welcome.logs.mixOpenError", { error: String(error) }));
    }
  };

  const handleOpenShp = async () => {
    try {
      const selected = await openFileDialog({
        title: t("workbench.activityBar.dialogs.openShpTitle"),
        filters: [{ name: "Tiberian Sun SHP", extensions: ["shp"] }],
      });
      if (typeof selected !== "string") return;
      const shpInfo = await shpOpenFile(selected);
      await applyAutoPalette(shpInfo.name, shpInfo.width, shpInfo.height);
      openShpTab(shpInfo);
    } catch (error) {
      addLog(
        "error",
        "SHP",
        t("workbench.activityBar.logs.shpOpenError", { error: String(error) }),
      );
    }
  };

  const handleOpenIni = async () => {
    try {
      const selected = await openFileDialog({
        title: t("workbench.activityBar.dialogs.openIniTitle"),
        filters: [{ name: "Tiberian Sun INI", extensions: ["ini"] }],
      });
      if (typeof selected !== "string") return;
      const iniInfo = await iniOpenFile(selected);
      openIniTab(iniInfo);
      addLog(
        "success",
        "INI",
        t("workbench.activityBar.logs.iniOpened", {
          name: iniInfo.name,
          sections: iniInfo.sections.length,
        }),
      );
    } catch (error) {
      addLog(
        "error",
        "INI",
        t("workbench.activityBar.logs.iniOpenError", { error: String(error) }),
      );
    }
  };

  const handleCreateCameo = async () => {
    try {
      const shpInfo = await shpCreateNew("cameo.shp", 60, 48, 1);
      openShpTab(shpInfo, { initialDirty: true });
      addLog("success", "SHP", t("workbench.welcome.logs.cameoCreated"));
    } catch (error) {
      addLog(
        "error",
        "SHP",
        t("workbench.welcome.logs.cameoCreateError", { error: String(error) }),
      );
    }
  };

  const handleCreateSprite = async () => {
    try {
      const shpInfo = await shpCreateNew("unidade.shp", 48, 48, 8);
      openShpTab(shpInfo, { initialDirty: true });
      addLog("success", "SHP", t("workbench.welcome.logs.spriteCreated"));
    } catch (error) {
      addLog(
        "error",
        "SHP",
        t("workbench.welcome.logs.spriteCreateError", { error: String(error) }),
      );
    }
  };

  const handleImportPng = async () => {
    if (activePaletteId === null) {
      addLog("warning", "SHP", t("workbench.welcome.logs.loadPaletteBeforePng"));
      return;
    }

    try {
      const selected = await openFileDialog({
        title: t("workbench.activityBar.dialogs.importPngTitle"),
        multiple: true,
        filters: [
          { name: t("workbench.activityBar.dialogs.pngFilterName"), extensions: ["png"] },
        ],
      });
      if (!selected) return;

      const filePaths = Array.isArray(selected) ? selected : [selected];
      if (filePaths.length === 0) return;

      const shpInfo = await shpImportPng(filePaths, activePaletteId, "floyd-steinberg", true);
      openShpTab(shpInfo, { initialDirty: true });
    } catch (error) {
      addLog(
        "error",
        "SHP",
        t("workbench.welcome.logs.pngImportError", { error: String(error) }),
      );
    }
  };

  const handleLoadPalette = async () => {
    try {
      const selected = await openFileDialog({
        title: t("workbench.statusBar.dialogs.loadPaletteTitle"),
        filters: [
          { name: t("workbench.statusBar.dialogs.paletteFilterName"), extensions: ["pal"] },
        ],
      });
      if (typeof selected === "string") await loadPaletteFile(selected);
    } catch (error) {
      addLog(
        "error",
        "PAL",
        t("workbench.welcome.logs.paletteLoadError", { error: String(error) }),
      );
    }
  };

  const handleCreateVxl = async () => {
    if (activePaletteId === null) {
      addLog("warning", "VXL", t("workbench.activityBar.logs.loadPaletteBeforeVxl"));
      return;
    }

    try {
      const vxlInfo = await vxlCreateNew("unidade_3d.vxl", 24, 24, 16, activePaletteId);
      openVxlTab(vxlInfo, { initialDirty: true });
      addLog("success", "VXL", t("workbench.welcome.logs.vxlCreated", { name: vxlInfo.name }));
    } catch (error) {
      addLog(
        "error",
        "VXL",
        t("workbench.welcome.logs.vxlCreateError", { error: String(error) }),
      );
    }
  };

  const handleOpenVxl = async () => {
    try {
      const selected = await openFileDialog({
        title: t("workbench.welcome.dialogs.openVxlTitle"),
        filters: [{ name: "Tiberian Sun VXL", extensions: ["vxl"] }],
      });
      if (typeof selected !== "string") return;
      const vxlInfo = await vxlOpenFile(selected);
      await applyAutoPalette(vxlInfo.name, 0, 0);
      openVxlTab(vxlInfo);
      addLog(
        "success",
        "VXL",
        t("workbench.activityBar.logs.vxlOpened", {
          name: vxlInfo.name,
          sections: vxlInfo.sections.length,
        }),
      );
    } catch (error) {
      addLog(
        "error",
        "VXL",
        t("workbench.activityBar.logs.vxlOpenError", { error: String(error) }),
      );
    }
  };

  const handleImportExternalVxl = async () => {
    if (activePaletteId === null) {
      addLog("warning", "VXL", t("workbench.activityBar.logs.loadPaletteBeforeImportVxl"));
      return;
    }

    try {
      const selected = await openFileDialog({
        title: t("workbench.activityBar.dialogs.importExternalVxlTitle"),
        filters: [
          {
            name: t("workbench.activityBar.dialogs.externalVxlFilterName"),
            extensions: ["vox", "obj"],
          },
        ],
      });
      if (typeof selected !== "string") return;
      const vxlInfo = await vxlImportExternal(selected, activePaletteId, 48);
      openVxlTab(vxlInfo, { initialDirty: true });
      addLog(
        "success",
        "VXL",
        t("workbench.activityBar.logs.vxlImported", {
          name: vxlInfo.name,
          sections: vxlInfo.sections.length,
        }),
      );
    } catch (error) {
      addLog(
        "error",
        "VXL",
        t("workbench.welcome.logs.vxlImportError", { error: String(error) }),
      );
    }
  };

  const handleOpenTmp = async () => {
    try {
      const selected = await openFileDialog({
        title: t("workbench.welcome.dialogs.openTmpTitle"),
        filters: [{ name: "Tiberian Sun TMP", extensions: ["tmp", "tem", "sno"] }],
      });
      if (typeof selected !== "string") return;
      const tmpInfo = await tmpOpenFile(selected);
      await applyAutoPalette(tmpInfo.name, tmpInfo.tileWidth, tmpInfo.tileHeight);
      openTmpTab(tmpInfo);
      addLog(
        "success",
        "TMP",
        t("workbench.activityBar.logs.tmpOpened", {
          name: tmpInfo.name,
          blocksX: tmpInfo.blocksX,
          blocksY: tmpInfo.blocksY,
          tiles: tmpInfo.tileCount,
        }),
      );
    } catch (error) {
      addLog(
        "error",
        "TMP",
        t("workbench.activityBar.logs.tmpOpenError", { error: String(error) }),
      );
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
            <p className="text-xs text-zinc-400">{t("workbench.welcome.subtitle")}</p>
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.openMixTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.openMixDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.openShpTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.openShpDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.openIniTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.openIniDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.newCameoTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.newCameoDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.newSpriteTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.newSpriteDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.importPngTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.importPngDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.newVxlTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.newVxlDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.openVxlTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.openVxlDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.importVxlTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.importVxlDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.openTmpTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.openTmpDesc")}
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
              <div className="text-sm font-medium text-zinc-100">
                {t("workbench.welcome.cards.loadPaletteTitle")}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                {t("workbench.welcome.cards.loadPaletteDesc")}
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
            <span>{t("workbench.welcome.quickOpenAction")}</span>
            <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px]">Ctrl+P</kbd>
          </button>

          <div className="flex items-center gap-4 text-[11px] text-zinc-500">
            <span>
              <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-zinc-300">Ctrl+B</kbd>{" "}
              {t("workbench.welcome.shortcutExplorer")}
            </span>
            <span>
              <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-zinc-300">Ctrl+J</kbd>{" "}
              {t("workbench.welcome.shortcutLogs")}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
