import { useState } from "react";
import {
  Box,
  Boxes,
  ChevronRight,
  Columns2,
  FileCode2,
  FileImage,
  FilePlus2,
  FolderArchive,
  FolderOpen,
  ImagePlus,
  Map,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import tibsunIcon from "../../assets/tibsun-icon.png";
import tibsunLogoNeon from "../../assets/tibsun-logo-neon.png";
import { useSettingsStore } from "../../features/settings/useSettingsStore";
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
import { useModProjectStore } from "../../stores/useModProjectStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";

/**
 * Leftmost vertical Activity Bar providing quick access to the MIX Explorer,
 * file creation/import workflows, Quick Open, and bottom diagnostics panel.
 */
export function ActivityBar() {
  const { t } = useTranslation();

  const activeSection = useWorkbenchStore((state) => state.activeSection);
  const activeTabId = useWorkbenchStore((state) => state.activeTabId);
  const sidebarVisible = useWorkbenchStore((state) => state.sidebarVisible);
  const bottomPanelOpen = useWorkbenchStore((state) => state.bottomPanelOpen);
  const setActiveSection = useWorkbenchStore((state) => state.setActiveSection);
  const toggleSidebar = useWorkbenchStore((state) => state.toggleSidebar);
  const toggleBottomPanel = useWorkbenchStore((state) => state.toggleBottomPanel);
  const setQuickOpenVisible = useWorkbenchStore((state) => state.setQuickOpenVisible);
  const openDualExplorerTab = useWorkbenchStore((state) => state.openDualExplorerTab);
  const openModProjectTab = useWorkbenchStore((state) => state.openModProjectTab);
  const openShpTab = useWorkbenchStore((state) => state.openShpTab);
  const openIniTab = useWorkbenchStore((state) => state.openIniTab);
  const openVxlTab = useWorkbenchStore((state) => state.openVxlTab);
  const openTmpTab = useWorkbenchStore((state) => state.openTmpTab);
  const addLog = useWorkbenchStore((state) => state.addLog);

  const openMixFile = useMixStore((state) => state.openMixFile);
  const modProject = useModProjectStore((state) => state.project);
  const activePaletteId = usePaletteStore((state) => state.activePaletteId);
  const applyAutoPalette = usePaletteStore((state) => state.applyAutoPalette);
  const openSettingsModal = useSettingsStore((state) => state.openSettingsModal);

  const [navExpanded, setNavExpanded] = useState(true);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    shp: true,
    vxl: true,
    files: true,
  });

  const [newShpModalOpen, setNewShpModalOpen] = useState(false);
  const [newShpName, setNewShpName] = useState("novo_sprite.shp");
  const [newShpWidth, setNewShpWidth] = useState(48);
  const [newShpHeight, setNewShpHeight] = useState(48);
  const [newShpFrames, setNewShpFrames] = useState(1);

  const [newVxlModalOpen, setNewVxlModalOpen] = useState(false);
  const [newVxlName, setNewVxlName] = useState("novo_modelo.vxl");
  const [newVxlCx, setNewVxlCx] = useState(24);
  const [newVxlCy, setNewVxlCy] = useState(24);
  const [newVxlCz, setNewVxlCz] = useState(16);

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
        title: t("workbench.activityBar.dialogs.openMixTitle"),
        filters: [{ name: "Westwood MIX", extensions: ["mix"] }],
      });
      if (typeof selected === "string") await openMixFile(selected);
    } catch (error) {
      addLog(
        "error",
        "MIX",
        t("workbench.activityBar.logs.mixSelectError", { error: String(error) }),
      );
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
      addLog(
        "success",
        "SHP",
        t("workbench.activityBar.logs.shpOpened", {
          name: shpInfo.name,
          frames: shpInfo.frameCount,
        }),
      );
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

  const handleImportPng = async () => {
    if (activePaletteId === null) {
      addLog("warning", "SHP", t("workbench.activityBar.logs.loadPaletteBeforePng"));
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
      openShpTab(shpInfo);
      addLog(
        "success",
        "SHP",
        t("workbench.activityBar.logs.pngsImported", {
          count: filePaths.length,
          name: shpInfo.name,
        }),
      );
    } catch (error) {
      addLog(
        "error",
        "SHP",
        t("workbench.activityBar.logs.pngImportError", { error: String(error) }),
      );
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
        t("workbench.activityBar.logs.shpCreated", {
          name: shpInfo.name,
          width: safeWidth,
          height: safeHeight,
          frames: safeFrames,
        }),
      );
    } catch (error) {
      addLog(
        "error",
        "SHP",
        t("workbench.activityBar.logs.shpCreateError", { error: String(error) }),
      );
    }
  };

  const handleOpenVxl = async () => {
    try {
      const selected = await openFileDialog({
        title: t("workbench.activityBar.dialogs.openVxlTitle"),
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

  const handleCreateNewVxl = async () => {
    if (activePaletteId === null) {
      addLog("warning", "VXL", t("workbench.activityBar.logs.loadPaletteBeforeVxl"));
      return;
    }

    const trimmedName = newVxlName.trim() || "novo_modelo.vxl";
    const safeCx = Math.max(4, Math.min(64, Math.floor(newVxlCx)));
    const safeCy = Math.max(4, Math.min(64, Math.floor(newVxlCy)));
    const safeCz = Math.max(4, Math.min(64, Math.floor(newVxlCz)));

    try {
      const vxlInfo = await vxlCreateNew(trimmedName, safeCx, safeCy, safeCz, activePaletteId);
      openVxlTab(vxlInfo);
      setNewVxlModalOpen(false);
      addLog(
        "success",
        "VXL",
        t("workbench.activityBar.logs.vxlCreated", {
          name: vxlInfo.name,
          cx: safeCx,
          cy: safeCy,
          cz: safeCz,
        }),
      );
    } catch (error) {
      addLog(
        "error",
        "VXL",
        t("workbench.activityBar.logs.vxlCreateError", { error: String(error) }),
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
      openVxlTab(vxlInfo);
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
        t("workbench.activityBar.logs.vxlImportError", { error: String(error) }),
      );
    }
  };

  const handleOpenTmp = async () => {
    try {
      const selected = await openFileDialog({
        title: t("workbench.activityBar.dialogs.openTmpTitle"),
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

  const toggleGroup = (groupKey: string) => {
    setOpenGroups((current) => ({ ...current, [groupKey]: !current[groupKey] }));
  };

  return (
    <>
      {/* activity bar / collapsible shadcn navigation sidebar - section */}
      <TooltipProvider delay={200}>
        <aside
          data-activity-bar
          aria-label={t("workbench.activityBar.navAria")}
          className={`flex shrink-0 flex-col justify-between border-r border-zinc-800/90 bg-zinc-950 transition-[width] duration-150 select-none ${
            navExpanded ? "w-56" : "w-12"
          }`}
        >
          {/* header switcher - section */}
          <div
            className={`flex h-12 shrink-0 items-center border-b border-zinc-800/80 ${
              navExpanded ? "justify-between px-3" : "justify-center px-1"
            }`}
          >
            {navExpanded ? (
              <>
                <button
                  type="button"
                  onClick={openModProjectTab}
                  title={modProject ? modProject.manifest.name : "TibSun Editor"}
                  className="flex min-w-0 flex-1 flex-col justify-center rounded-md px-1 py-1 text-left transition-colors hover:bg-zinc-900"
                >
                  <img
                    src={tibsunLogoNeon}
                    alt="TibSun Editor"
                    className={`w-auto max-w-full object-contain object-left ${
                      modProject ? "h-6" : "h-7"
                    }`}
                  />
                  {modProject && (
                    <span className="mt-0.5 truncate text-[10px] leading-none text-zinc-400">
                      {modProject.manifest.name}
                    </span>
                  )}
                </button>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={t("workbench.activityBar.collapseSidebarAria")}
                        onClick={() => setNavExpanded(false)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
                      />
                    }
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    {t("workbench.activityBar.collapseSidebarTooltip")}
                  </TooltipContent>
                </Tooltip>
              </>
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.expandSidebarAria")}
                      onClick={() => setNavExpanded(true)}
                      className="group relative flex h-9 w-9 items-center justify-center rounded-md transition-colors hover:bg-zinc-800/80"
                    />
                  }
                >
                  <img
                    src={tibsunIcon}
                    alt="TibSun Editor"
                    className="h-7 w-7 object-contain transition-opacity duration-150 group-hover:opacity-0"
                  />
                  <PanelLeftOpen className="absolute h-4 w-4 text-zinc-200 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.expandSidebarTooltip")}
                </TooltipContent>
              </Tooltip>
            )}
          </div>

          {/* main navigation - section */}
          {navExpanded ? (
            <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-2.5">
              {/* workbench group - section */}
              <div>
                <div className="mb-1 px-2 text-[11px] font-medium tracking-wide text-zinc-500">
                  {t("workbench.activityBar.workbenchGroup")}
                </div>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={handleExplorerClick}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors ${
                      sidebarVisible && activeSection === "explorer"
                        ? "bg-amber-500/15 font-medium text-amber-300"
                        : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <FolderArchive className="h-4 w-4 shrink-0" />
                      <span className="truncate">{t("workbench.activityBar.mixExplorer")}</span>
                    </span>
                    <kbd className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-zinc-500">
                      Ctrl+B
                    </kbd>
                  </button>

                  <button
                    type="button"
                    onClick={openDualExplorerTab}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-xs transition-colors ${
                      activeTabId === "dual-explorer"
                        ? "bg-amber-500/15 font-medium text-amber-300"
                        : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                    }`}
                  >
                    <Columns2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">{t("workbench.activityBar.dualExplorer")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={openModProjectTab}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors ${
                      activeTabId === "mod-project"
                        ? "bg-amber-500/15 font-medium text-amber-300"
                        : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Package className="h-4 w-4 shrink-0" />
                      <span className="truncate">{t("workbench.activityBar.modProject")}</span>
                    </span>
                    {modProject && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          modProject.syncStatus.active
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {modProject.syncStatus.active
                          ? t("workbench.activityBar.statusSynced")
                          : t("workbench.activityBar.statusOpen")}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* studios collapsible groups - section */}
              <div>
                <div className="mb-1 px-2 text-[11px] font-medium tracking-wide text-zinc-500">
                  {t("workbench.activityBar.studiosGroup")}
                </div>
                <div className="space-y-1">
                  {/* shp collapsible group */}
                  <div>
                    <button
                      type="button"
                      onClick={() => toggleGroup("shp")}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
                    >
                      <span className="flex items-center gap-2.5">
                        <FileImage className="h-4 w-4 shrink-0 text-amber-400/90" />
                        <span>{t("workbench.activityBar.spritesGroup")}</span>
                      </span>
                      <ChevronRight
                        className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 ${
                          openGroups.shp ? "rotate-90" : ""
                        }`}
                      />
                    </button>
                    {openGroups.shp && (
                      <div className="mt-0.5 ml-3.5 space-y-0.5 border-l border-zinc-800/90 pl-3">
                        <button
                          type="button"
                          onClick={handleOpenShp}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                        >
                          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.openShpShort")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewShpModalOpen(true)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                        >
                          <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.newShpLabel")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleImportPng}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                        >
                          <ImagePlus className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.importPngsShort")}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* vxl collapsible group */}
                  <div>
                    <button
                      type="button"
                      onClick={() => toggleGroup("vxl")}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
                    >
                      <span className="flex items-center gap-2.5">
                        <Box className="h-4 w-4 shrink-0 text-violet-400/90" />
                        <span>{t("workbench.activityBar.voxelsGroup")}</span>
                      </span>
                      <ChevronRight
                        className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 ${
                          openGroups.vxl ? "rotate-90" : ""
                        }`}
                      />
                    </button>
                    {openGroups.vxl && (
                      <div className="mt-0.5 ml-3.5 space-y-0.5 border-l border-zinc-800/90 pl-3">
                        <button
                          type="button"
                          onClick={handleOpenVxl}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-violet-200"
                        >
                          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.openVxlShort")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewVxlModalOpen(true)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-violet-200"
                        >
                          <Boxes className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.newVxlShort")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleImportExternalVxl}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-violet-200"
                        >
                          <Upload className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.importVxlShort")}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* files & terrain collapsible group */}
                  <div>
                    <button
                      type="button"
                      onClick={() => toggleGroup("files")}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
                    >
                      <span className="flex items-center gap-2.5">
                        <FileCode2 className="h-4 w-4 shrink-0 text-teal-400/90" />
                        <span>{t("workbench.activityBar.filesTerrainGroup")}</span>
                      </span>
                      <ChevronRight
                        className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 ${
                          openGroups.files ? "rotate-90" : ""
                        }`}
                      />
                    </button>
                    {openGroups.files && (
                      <div className="mt-0.5 ml-3.5 space-y-0.5 border-l border-zinc-800/90 pl-3">
                        <button
                          type="button"
                          onClick={handleOpenMix}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                        >
                          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.openMixShort")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleOpenIni}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                        >
                          <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.openIniShort")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleOpenTmp}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-teal-200"
                        >
                          <Map className="h-3.5 w-3.5 shrink-0" />
                          <span>{t("workbench.activityBar.openTmpShort")}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </nav>
          ) : (
            /* collapsed icon-only rail - section */
            <div className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto py-2">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.mixExplorerAria")}
                      onClick={handleExplorerClick}
                      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors ${
                        sidebarVisible && activeSection === "explorer"
                          ? "bg-amber-500/15 text-amber-400"
                          : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100"
                      }`}
                    />
                  }
                >
                  {sidebarVisible && activeSection === "explorer" && (
                    <span className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-r bg-amber-400" />
                  )}
                  <FolderArchive className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  <span>{t("workbench.activityBar.mixExplorer")}</span>
                  <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-zinc-300">
                    Ctrl+B
                  </kbd>
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.dualExplorerXcc")}
                      onClick={openDualExplorerTab}
                      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors ${
                        activeTabId === "dual-explorer"
                          ? "bg-amber-500/15 text-amber-400"
                          : "text-zinc-400 hover:bg-zinc-800/70 hover:text-amber-300"
                      }`}
                    />
                  }
                >
                  {activeTabId === "dual-explorer" && (
                    <span className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-r bg-amber-400" />
                  )}
                  <Columns2 className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.dualExplorerXcc")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.modProject")}
                      onClick={openModProjectTab}
                      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors ${
                        activeTabId === "mod-project"
                          ? "bg-amber-500/15 text-amber-400"
                          : "text-zinc-400 hover:bg-zinc-800/70 hover:text-amber-300"
                      }`}
                    />
                  }
                >
                  {activeTabId === "mod-project" && (
                    <span className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-r bg-amber-400" />
                  )}
                  <Package className="h-4 w-4" />
                  {modProject && (
                    <span
                      className={`absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full ${
                        modProject.syncStatus.active ? "bg-emerald-400" : "bg-amber-400"
                      }`}
                    />
                  )}
                </TooltipTrigger>
                <TooltipContent side="right">
                  {modProject
                    ? t("workbench.activityBar.modProjectNamed", { name: modProject.manifest.name })
                    : t("workbench.activityBar.modProject")}
                </TooltipContent>
              </Tooltip>

              <div className="my-1 h-px w-6 shrink-0 bg-zinc-800" />

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.openMixTooltip")}
                      onClick={handleOpenMix}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                    />
                  }
                >
                  <FolderOpen className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.openMixTooltip")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.openShpTooltip")}
                      onClick={handleOpenShp}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                    />
                  }
                >
                  <FileImage className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.openShpTooltip")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.openIniTooltip")}
                      onClick={handleOpenIni}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                    />
                  }
                >
                  <FileCode2 className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.openIniTooltip")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.newShpTooltip")}
                      onClick={() => setNewShpModalOpen(true)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                    />
                  }
                >
                  <FilePlus2 className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.newShpTooltip")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.importPngsTooltip")}
                      onClick={handleImportPng}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                    />
                  }
                >
                  <ImagePlus className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.importPngsTooltip")}
                </TooltipContent>
              </Tooltip>

              <div className="my-1 h-px w-6 shrink-0 bg-zinc-800" />

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.newVxlTooltip")}
                      onClick={() => setNewVxlModalOpen(true)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-violet-300"
                    />
                  }
                >
                  <Boxes className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.newVxlTooltip")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.openVxlTooltip")}
                      onClick={handleOpenVxl}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-violet-300"
                    />
                  }
                >
                  <Box className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.openVxlTooltip")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.importVxlTooltip")}
                      onClick={handleImportExternalVxl}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-violet-300"
                    />
                  }
                >
                  <Upload className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.importVxlTooltip")}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t("workbench.activityBar.openTmpTooltip")}
                      onClick={handleOpenTmp}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-teal-300"
                    />
                  }
                >
                  <Map className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("workbench.activityBar.openTmpTooltip")}
                </TooltipContent>
              </Tooltip>
            </div>
          )}

          {/* utility footer actions - section */}
          <div
            className={`shrink-0 border-t border-zinc-800/80 ${
              navExpanded ? "space-y-0.5 p-2" : "flex flex-col items-center gap-1.5 py-2"
            }`}
          >
            {navExpanded ? (
              <>
                <button
                  type="button"
                  onClick={() => setQuickOpenVisible(true)}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                >
                  <span className="flex items-center gap-2.5">
                    <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                    <span>{t("workbench.activityBar.quickOpen")}</span>
                  </span>
                  <kbd className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-zinc-500">
                    Ctrl+P
                  </kbd>
                </button>

                <button
                  type="button"
                  onClick={toggleBottomPanel}
                  className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors ${
                    bottomPanelOpen
                      ? "bg-zinc-800/90 font-medium text-amber-300"
                      : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Terminal className="h-4 w-4 shrink-0" />
                    <span>{t("workbench.activityBar.logsAndProblems")}</span>
                  </span>
                  <kbd className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-zinc-500">
                    Ctrl+J
                  </kbd>
                </button>

                <button
                  type="button"
                  onClick={() => openSettingsModal()}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                >
                  <span className="flex items-center gap-2.5">
                    <Settings className="h-4 w-4 shrink-0 text-zinc-400" />
                    <span>{t("workbench.activityBar.settings")}</span>
                  </span>
                  <kbd className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-zinc-500">
                    Ctrl+,
                  </kbd>
                </button>
              </>
            ) : (
              <>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={t("workbench.activityBar.quickOpenAria")}
                        onClick={() => setQuickOpenVisible(true)}
                        className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                      />
                    }
                  >
                    <Search className="h-4 w-4" />
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    <span>{t("workbench.activityBar.quickOpen")}</span>
                    <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-zinc-300">
                      Ctrl+P
                    </kbd>
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={t("workbench.activityBar.toggleLogsAria")}
                        onClick={toggleBottomPanel}
                        className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
                          bottomPanelOpen
                            ? "bg-zinc-800 text-amber-400"
                            : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100"
                        }`}
                      />
                    }
                  >
                    <Terminal className="h-4 w-4" />
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    <span>{t("workbench.activityBar.toggleLogs")}</span>
                    <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-zinc-300">
                      Ctrl+J
                    </kbd>
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={t("workbench.activityBar.settingsAria")}
                        onClick={() => openSettingsModal()}
                        className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
                      />
                    }
                  >
                    <Settings className="h-4 w-4" />
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    <span>{t("workbench.activityBar.settings")}</span>
                    <kbd className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-zinc-300">
                      Ctrl+,
                    </kbd>
                  </TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
        </aside>
      </TooltipProvider>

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
              <h2 className="text-sm font-semibold text-zinc-100">
                {t("workbench.activityBar.newShpModal.title")}
              </h2>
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
                {t("workbench.activityBar.newShpModal.presetCameo")}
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
                {t("workbench.activityBar.newShpModal.presetUnit")}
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
                {t("workbench.activityBar.newShpModal.presetBuilding")}
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              {/* name - field */}
              <label className="block">
                <span className="mb-1 block text-zinc-400">
                  {t("workbench.activityBar.newShpModal.fileName")}
                </span>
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
                  <span className="mb-1 block text-zinc-400">
                    {t("workbench.activityBar.newShpModal.width")}
                  </span>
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
                  <span className="mb-1 block text-zinc-400">
                    {t("workbench.activityBar.newShpModal.height")}
                  </span>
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
                  <span className="mb-1 block text-zinc-400">
                    {t("workbench.activityBar.newShpModal.frames")}
                  </span>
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
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={handleCreateNewShp}
                className="rounded bg-amber-500 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-amber-400"
              >
                {t("workbench.activityBar.newShpModal.createButton")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* new vxl modal - component */}
      {newVxlModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs"
          onClick={() => setNewVxlModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-lg border border-zinc-700/80 bg-zinc-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">
                {t("workbench.activityBar.newVxlModal.title")}
              </h2>
              <button
                type="button"
                onClick={() => setNewVxlModalOpen(false)}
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
                  setNewVxlName("tanque.vxl");
                  setNewVxlCx(24);
                  setNewVxlCy(32);
                  setNewVxlCz(16);
                }}
                className="rounded border border-violet-500/40 bg-violet-500/10 px-2 py-1 text-xs text-violet-300 hover:bg-violet-500/20"
              >
                {t("workbench.activityBar.newVxlModal.presetTank")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewVxlName("torreta.vxl");
                  setNewVxlCx(16);
                  setNewVxlCy(16);
                  setNewVxlCz(12);
                }}
                className="rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-700"
              >
                {t("workbench.activityBar.newVxlModal.presetTurret")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewVxlName("bloco.vxl");
                  setNewVxlCx(16);
                  setNewVxlCy(16);
                  setNewVxlCz(16);
                }}
                className="rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-700"
              >
                {t("workbench.activityBar.newVxlModal.presetBlock")}
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              {/* name - field */}
              <label className="block">
                <span className="mb-1 block text-zinc-400">
                  {t("workbench.activityBar.newVxlModal.fileName")}
                </span>
                <input
                  type="text"
                  value={newVxlName}
                  onChange={(event) => setNewVxlName(event.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-violet-500"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                {/* cx - field */}
                <label className="block">
                  <span className="mb-1 block text-zinc-400">X (cx)</span>
                  <input
                    type="number"
                    min={4}
                    max={64}
                    value={newVxlCx}
                    onChange={(event) => setNewVxlCx(Number(event.target.value))}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 outline-none focus:border-violet-500"
                  />
                </label>

                {/* cy - field */}
                <label className="block">
                  <span className="mb-1 block text-zinc-400">Y (cy)</span>
                  <input
                    type="number"
                    min={4}
                    max={64}
                    value={newVxlCy}
                    onChange={(event) => setNewVxlCy(Number(event.target.value))}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 outline-none focus:border-violet-500"
                  />
                </label>

                {/* cz - field */}
                <label className="block">
                  <span className="mb-1 block text-zinc-400">Z (cz)</span>
                  <input
                    type="number"
                    min={4}
                    max={64}
                    value={newVxlCz}
                    onChange={(event) => setNewVxlCz(Number(event.target.value))}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 outline-none focus:border-violet-500"
                  />
                </label>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewVxlModalOpen(false)}
                className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={handleCreateNewVxl}
                className="rounded bg-violet-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-400"
              >
                {t("workbench.activityBar.newVxlModal.createButton")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
