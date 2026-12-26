import { create } from "zustand";
import type { Locale } from "../../i18n/types";

export type SettingsSection = "general" | "appearance" | "game" | "editors" | "integrations";
export type ThemeMode = "system" | "light" | "dark";
export type ContrastMode = "default" | "strong";
export type FontSizePx = 12 | 13 | 14 | 15 | 16;

interface AppearanceSettings {
  themeMode: ThemeMode;
  contrast: ContrastMode;
  fontSize: FontSizePx;
  backgroundColor: string;
  foregroundColor: string;
  accentColor: string;
}

interface PersistedSettings extends AppearanceSettings {
  locale: Locale;
  defaultShpGridVisible: boolean;
  defaultShpZoom: number;
}

interface SettingsState extends PersistedSettings {
  settingsModalOpen: boolean;
  activeSettingsSection: SettingsSection;
  setLocale: (locale: Locale) => void;
  setSettingsModalOpen: (open: boolean) => void;
  openSettingsModal: (section?: SettingsSection) => void;
  setActiveSettingsSection: (section: SettingsSection) => void;
  setDefaultShpGridVisible: (visible: boolean) => void;
  setDefaultShpZoom: (zoom: number) => void;
  setThemeMode: (themeMode: ThemeMode) => void;
  setContrast: (contrast: ContrastMode) => void;
  setFontSize: (fontSize: FontSizePx) => void;
  setBackgroundColor: (color: string) => void;
  setForegroundColor: (color: string) => void;
  setAccentColor: (color: string) => void;
  resetAppearanceDefaults: () => void;
}

const STORAGE_KEY = "tibsun_editor_settings_v1";
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  themeMode: "dark",
  contrast: "default",
  fontSize: 14,
  backgroundColor: "#09090b",
  foregroundColor: "#f4f4f5",
  accentColor: "#36db87",
};

const DEFAULT_PERSISTED_SETTINGS: PersistedSettings = {
  locale: "pt-BR",
  defaultShpGridVisible: true,
  defaultShpZoom: 4,
  ...DEFAULT_APPEARANCE_SETTINGS,
};

/** Validates whether an unknown value is a supported UI locale. */
function isSupportedLocale(value: unknown): value is Locale {
  return value === "pt-BR" || value === "en-US";
}

/** Validates whether an unknown value is a supported theme mode. */
function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

/** Validates whether an unknown value is a supported contrast mode. */
function isContrastMode(value: unknown): value is ContrastMode {
  return value === "default" || value === "strong";
}

/** Validates whether an unknown value is a supported root font size in pixels. */
function isFontSizePx(value: unknown): value is FontSizePx {
  return value === 12 || value === 13 || value === 14 || value === 15 || value === 16;
}

/** Validates whether an unknown value is a 6-digit RGB hex color (`#RRGGBB`). */
function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value);
}

/** Synchronizes the HTML document `lang` attribute with the active locale. */
function applyDocumentLanguage(locale: Locale): void {
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}

/**
 * Applies active appearance tokens to `:root`.
 * Intentionally excludes `themeMode` while light/system theme switching is pending.
 */
function applyAppearanceToDocument(appearance: Omit<AppearanceSettings, "themeMode">): void {
  if (typeof document === "undefined") return;
  const rootElement = document.documentElement;
  rootElement.dataset.contrast = appearance.contrast;
  rootElement.style.fontSize = `${appearance.fontSize}px`;
  rootElement.style.setProperty("--app-background", appearance.backgroundColor);
  rootElement.style.setProperty("--app-foreground", appearance.foregroundColor);
  rootElement.style.setProperty("--accent-primary", appearance.accentColor);
}

/** Extracts only the persisted fields from the full settings store state. */
function pickPersistedSettings(state: PersistedSettings): PersistedSettings {
  return {
    locale: state.locale,
    defaultShpGridVisible: state.defaultShpGridVisible,
    defaultShpZoom: state.defaultShpZoom,
    themeMode: state.themeMode,
    contrast: state.contrast,
    fontSize: state.fontSize,
    backgroundColor: state.backgroundColor,
    foregroundColor: state.foregroundColor,
    accentColor: state.accentColor,
  };
}

/** Loads persisted settings safely from `localStorage`, falling back to defaults. */
function loadPersistedSettings(): PersistedSettings {
  if (typeof window === "undefined") return DEFAULT_PERSISTED_SETTINGS;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED_SETTINGS;

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_PERSISTED_SETTINGS;

    const record = parsed as Record<string, unknown>;
    const locale = isSupportedLocale(record.locale) ? record.locale : DEFAULT_PERSISTED_SETTINGS.locale;
    const defaultShpGridVisible =
      typeof record.defaultShpGridVisible === "boolean"
        ? record.defaultShpGridVisible
        : DEFAULT_PERSISTED_SETTINGS.defaultShpGridVisible;
    const defaultShpZoom =
      typeof record.defaultShpZoom === "number" &&
      record.defaultShpZoom >= 1 &&
      record.defaultShpZoom <= 16
        ? Math.round(record.defaultShpZoom)
        : DEFAULT_PERSISTED_SETTINGS.defaultShpZoom;
    const themeMode = isThemeMode(record.themeMode)
      ? record.themeMode
      : DEFAULT_PERSISTED_SETTINGS.themeMode;
    const contrast = isContrastMode(record.contrast)
      ? record.contrast
      : DEFAULT_PERSISTED_SETTINGS.contrast;
    const fontSize = isFontSizePx(record.fontSize)
      ? record.fontSize
      : DEFAULT_PERSISTED_SETTINGS.fontSize;
    const backgroundColor = isHexColor(record.backgroundColor)
      ? record.backgroundColor.toLowerCase()
      : DEFAULT_PERSISTED_SETTINGS.backgroundColor;
    const foregroundColor = isHexColor(record.foregroundColor)
      ? record.foregroundColor.toLowerCase()
      : DEFAULT_PERSISTED_SETTINGS.foregroundColor;
    const accentColor = isHexColor(record.accentColor)
      ? record.accentColor.toLowerCase()
      : DEFAULT_PERSISTED_SETTINGS.accentColor;

    return {
      locale,
      defaultShpGridVisible,
      defaultShpZoom,
      themeMode,
      contrast,
      fontSize,
      backgroundColor,
      foregroundColor,
      accentColor,
    };
  } catch {
    return DEFAULT_PERSISTED_SETTINGS;
  }
}

/** Persists settings safely into `localStorage`. */
function savePersistedSettings(settings: PersistedSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or restricted-context failures gracefully.
  }
}

const initialSettings = loadPersistedSettings();
applyDocumentLanguage(initialSettings.locale);
applyAppearanceToDocument(initialSettings);

/**
 * Global application settings store managing UI locale, appearance tokens,
 * Settings modal state, and persisted editor defaults.
 */
export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...initialSettings,
  settingsModalOpen: false,
  activeSettingsSection: "general",

  setLocale: (locale) => {
    applyDocumentLanguage(locale);
    set({ locale });
    savePersistedSettings(pickPersistedSettings(get()));
  },

  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),

  openSettingsModal: (section) =>
    set((state) => ({
      settingsModalOpen: true,
      activeSettingsSection: section ?? state.activeSettingsSection,
    })),

  setActiveSettingsSection: (section) => set({ activeSettingsSection: section }),

  setDefaultShpGridVisible: (visible) => {
    set({ defaultShpGridVisible: visible });
    savePersistedSettings(pickPersistedSettings(get()));
  },

  setDefaultShpZoom: (zoom) => {
    const clampedZoom = Math.max(1, Math.min(16, Math.round(zoom)));
    set({ defaultShpZoom: clampedZoom });
    savePersistedSettings(pickPersistedSettings(get()));
  },

  setThemeMode: (themeMode) => {
    set({ themeMode });
    savePersistedSettings(pickPersistedSettings(get()));
  },

  setContrast: (contrast) => {
    set({ contrast });
    const state = get();
    applyAppearanceToDocument(state);
    savePersistedSettings(pickPersistedSettings(state));
  },

  setFontSize: (fontSize) => {
    set({ fontSize });
    const state = get();
    applyAppearanceToDocument(state);
    savePersistedSettings(pickPersistedSettings(state));
  },

  setBackgroundColor: (color) => {
    if (!isHexColor(color)) return;
    set({ backgroundColor: color.toLowerCase() });
    const state = get();
    applyAppearanceToDocument(state);
    savePersistedSettings(pickPersistedSettings(state));
  },

  setForegroundColor: (color) => {
    if (!isHexColor(color)) return;
    set({ foregroundColor: color.toLowerCase() });
    const state = get();
    applyAppearanceToDocument(state);
    savePersistedSettings(pickPersistedSettings(state));
  },

  setAccentColor: (color) => {
    if (!isHexColor(color)) return;
    set({ accentColor: color.toLowerCase() });
    const state = get();
    applyAppearanceToDocument(state);
    savePersistedSettings(pickPersistedSettings(state));
  },

  resetAppearanceDefaults: () => {
    set({ ...DEFAULT_APPEARANCE_SETTINGS });
    const state = get();
    applyAppearanceToDocument(state);
    savePersistedSettings(pickPersistedSettings(state));
  },
}));
