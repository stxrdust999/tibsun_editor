import type { DeepStringRecord } from "../../types";
import type { iniEditorPtBr } from "../pt-BR/iniEditor";

/** INI Editor translations in English (US). */
export const iniEditorEnUs: DeepStringRecord<typeof iniEditorPtBr> = {
  notFound: "INI document #{iniId} was not found in the current session.",
  dialogs: {
    saveTitle: "Save INI file",
    saveAsTitle: "Save INI file as...",
    iniFilterName: "Tiberian Sun INI",
  },
  logs: {
    validateFailed: 'Failed to validate "{name}": {error}',
    savedToMix: 'Entry "{name}" saved to "{mixName}".',
    savedToDisk: 'File "{name}" saved to disk.',
    saveError: 'Error saving "{name}": {error}',
    assetOpened: 'Asset "{name}" opened via Ctrl+Click.',
    vxlOpened: '3D model "{name}" opened via Ctrl+Click.',
    assetNotFound: 'Asset "{name}" not found in VFS or open MIX: {error}',
  },
  toolbar: {
    unsavedChanges: "Unsaved changes",
    ctrlClickHint: "Ctrl+Click on Image/Cameo to open asset",
    noErrors: "No errors",
    validationErrors: "Validation errors",
    validationWarnings: "Validation warnings",
    validateNow: "Validate now",
    validateNowTitle: "Run cross-file reference and Frame Budget validation",
    saveIni: "Save .ini",
    saveIniTitle: "Save INI file (Ctrl+S)",
    saveIniAsTitle: "Save INI file as a new file on disk (Ctrl+Shift+S)",
  },
  outline: {
    sectionsTitle: "Sections",
    filterPlaceholder: "Filter [Section]...",
    clearFilterAria: "Clear section filter",
    emptySections: "No [...] sections found.",
    emptyFilteredSections: "No sections match the filter.",
    jumpToSectionTitle: "Jump to [{name}] (lines {startLine}–{endLine})",
    diagnosticsTitle: "Diagnostics",
    noDiagnostics: "No issues detected in this file.",
  },
};
