import type { DeepStringRecord } from "../../types";
import type { settingsPtBr } from "../pt-BR/settings";

/** Settings modal strings in English (US). */
export const settingsEnUs: DeepStringRecord<typeof settingsPtBr> = {
  title: "Settings",
  subtitle: "Global TibSun Editor preferences",
  closeAria: "Close settings",
  sections: {
    general: "General & Language",
    appearance: "Appearance",
    game: "Paths & Game",
    editors: "Editors",
    integrations: "Integrations",
  },
  general: {
    heading: "Interface Language",
    description:
      "Choose the language displayed across the Workbench. Changes apply immediately and persist across sessions.",
    languageLabel: "Active language",
    ptBrLabel: "Português (Brasil)",
    ptBrDescription: "Brazilian Portuguese interface keeping canonical TS modding terms.",
    enUsLabel: "English (US)",
    enUsDescription: "Full English interface for the international Tiberian Sun community.",
    canonicalHint:
      "Canonical technical terms (MIX, SHP, PAL, VXL, HVA, TMP, Cameo, Remap, Buildup, LMD) are preserved in both languages.",
  },
  appearance: {
    heading: "Appearance",
    description:
      "Customize contrast, font size, and dark theme colors applied across the Workbench.",
    themeLabel: "Theme",
    themeHint: "Light and system theme switching is coming soon.",
    themeSystem: "System",
    themeLight: "Light",
    themeDark: "Dark",
    contrastLabel: "Contrast",
    contrastDefault: "Default",
    contrastStrong: "Strong",
    fontSizeLabel: "Font size",
    darkThemeHeading: "Dark Theme",
    resetDefaults: "Reset defaults",
    backgroundLabel: "Background",
    foregroundLabel: "Foreground",
    accentLabel: "Accent",
    colorPickerAria: "Pick color for {label}",
    hexInputAria: "Hex color code for {label}",
  },
  game: {
    heading: "Tiberian Sun / Firestorm Installation",
    description:
      "Base directory used by the layered VFS to resolve palettes, .mix archives, and INI cross-validation.",
    currentDirLabel: "Current game folder",
    notConfigured: "No game folder configured",
    selectFolder: "Select folder...",
    detectInstalls: "Detect installs",
    indexing: "Indexing...",
    indexedSummary: "{files} indexed files • {mixes} .mix archives",
    detectedHeading: "Locally detected installations",
    useInstall: "Use this folder",
    dialogTitle: "Select Tiberian Sun / Firestorm folder",
  },
  editors: {
    heading: "Studio Preferences",
    description: "Default behavior when opening sprites, palettes, and models in the Workbench.",
    autoPalTitle: "Auto-PAL (Cpalet_filter)",
    autoPalDescription:
      "Automatically picks the best matching palette (unittem.pal, cameo.pal, isotem.pal, etc.) when opening assets.",
    shpGridTitle: "Default pixel grid in SHP Studio",
    shpGridDescription: "Shows the pixel grid automatically when inspecting sprites at high zoom.",
    shpZoomTitle: "Default initial SHP Studio zoom",
    shpZoomDescription: "Initial magnification factor when opening new sprites in the editor.",
  },
  integrations: {
    heading: "Local Integrations",
    description: "Optional extensions for connecting external tools and AI agents.",
    mcpTitle: "MCP Server & Local Live-Bridge",
    mcpDescription:
      "Opt-in local loopback bridge to operate MIX, SHP, VXL, and INI directly from Model Context Protocol AI agents.",
    mcpPlannedNote:
      "Planned specification in docs/todo/03-mcp-server-integrado.md — no network service is active.",
  },
};
