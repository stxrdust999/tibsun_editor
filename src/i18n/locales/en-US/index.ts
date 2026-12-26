import type { TranslationDictionary } from "../../types";
import { commonEnUs } from "./common";
import { iniEditorEnUs } from "./iniEditor";
import { mixExplorerEnUs } from "./mixExplorer";
import { modProjectEnUs } from "./modProject";
import { settingsEnUs } from "./settings";
import { shpStudioEnUs } from "./shpStudio";
import { tmpViewerEnUs } from "./tmpViewer";
import { vxlStudioEnUs } from "./vxlStudio";
import { workbenchEnUs } from "./workbench";

/** Root English (US) translation catalog, strictly checked against `ptBrMessages`. */
export const enUsMessages: TranslationDictionary = {
  common: commonEnUs,
  workbench: workbenchEnUs,
  settings: settingsEnUs,
  mixExplorer: mixExplorerEnUs,
  shpStudio: shpStudioEnUs,
  iniEditor: iniEditorEnUs,
  vxlStudio: vxlStudioEnUs,
  tmpViewer: tmpViewerEnUs,
  modProject: modProjectEnUs,
};
