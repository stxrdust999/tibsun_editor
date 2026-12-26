import { commonPtBr } from "./common";
import { iniEditorPtBr } from "./iniEditor";
import { mixExplorerPtBr } from "./mixExplorer";
import { modProjectPtBr } from "./modProject";
import { settingsPtBr } from "./settings";
import { shpStudioPtBr } from "./shpStudio";
import { tmpViewerPtBr } from "./tmpViewer";
import { vxlStudioPtBr } from "./vxlStudio";
import { workbenchPtBr } from "./workbench";

/** Root Portuguese (Brazil) translation catalog for TibSun Editor. */
export const ptBrMessages = {
  common: commonPtBr,
  workbench: workbenchPtBr,
  settings: settingsPtBr,
  mixExplorer: mixExplorerPtBr,
  shpStudio: shpStudioPtBr,
  iniEditor: iniEditorPtBr,
  vxlStudio: vxlStudioPtBr,
  tmpViewer: tmpViewerPtBr,
  modProject: modProjectPtBr,
} as const;
