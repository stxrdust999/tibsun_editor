import { useEffect, useState } from "react";
import {
  Check,
  FolderSearch,
  Globe,
  HardDrive,
  Monitor,
  Moon,
  Palette,
  Plug,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import type { Locale } from "../../i18n";
import { openDirectoryDialog } from "../../services/tauri/commands";
import { useGameStore } from "../../stores/useGameStore";
import { usePaletteStore } from "../../stores/usePaletteStore";
import {
  type ContrastMode,
  type FontSizePx,
  type SettingsSection,
  type ThemeMode,
  useSettingsStore,
} from "./useSettingsStore";

const ZOOM_OPTIONS = [1, 2, 4, 6, 8, 12] as const;
const FONT_SIZE_OPTIONS: ReadonlyArray<FontSizePx> = [12, 13, 14, 15, 16];
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

interface HexColorRowProps {
  label: string;
  value: string;
  onChange: (hexColor: string) => void;
  pickerAriaLabel: string;
  inputAriaLabel: string;
}

/**
 * Grouped-card appearance row pairing a native color swatch with an editable `#HEX` pill.
 * Commits valid 6-digit hex codes immediately and reverts invalid drafts on blur.
 */
function HexColorRow({
  label,
  value,
  onChange,
  pickerAriaLabel,
  inputAriaLabel,
}: HexColorRowProps) {
  const [draftHex, setDraftHex] = useState(value.toUpperCase());

  useEffect(() => {
    setDraftHex(value.toUpperCase());
  }, [value]);

  const handleTextChange = (rawInput: string) => {
    const cleaned = rawInput.trim();
    const formatted = cleaned.startsWith("#") ? cleaned : `#${cleaned}`;
    const trimmed = formatted.slice(0, 7);
    setDraftHex(trimmed.toUpperCase());
    if (HEX_COLOR_PATTERN.test(trimmed)) onChange(trimmed.toLowerCase());
  };

  const handleBlur = () => {
    if (HEX_COLOR_PATTERN.test(draftHex)) {
      const normalized = draftHex.toLowerCase();
      setDraftHex(normalized.toUpperCase());
      if (normalized !== value) onChange(normalized);
      return;
    }
    setDraftHex(value.toUpperCase());
  };

  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="text-xs font-medium text-zinc-100">{label}</span>
      <div className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 transition-colors focus-within:border-amber-500/70">
        <span
          className="relative h-4 w-4 shrink-0 overflow-hidden rounded-full border border-zinc-600/80 shadow-inner"
          style={{ backgroundColor: value }}
        >
          <input
            type="color"
            value={value}
            aria-label={pickerAriaLabel}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </span>
        <input
          type="text"
          value={draftHex}
          aria-label={inputAriaLabel}
          spellCheck={false}
          maxLength={7}
          onChange={(event) => handleTextChange(event.target.value)}
          onBlur={handleBlur}
          className="w-[68px] bg-transparent font-mono text-xs text-zinc-100 uppercase outline-none"
        />
      </div>
    </div>
  );
}

/**
 * Global application Settings modal with tabbed sidebar navigation covering
 * interface language (`pt-BR` / `en-US`), appearance tokens, game directory
 * configuration, default editor preferences, and future local integrations.
 */
export function SettingsModal() {
  const { t, locale, setLocale } = useTranslation();

  const isOpen = useSettingsStore((state) => state.settingsModalOpen);
  const activeSection = useSettingsStore((state) => state.activeSettingsSection);
  const setSettingsModalOpen = useSettingsStore((state) => state.setSettingsModalOpen);
  const setActiveSettingsSection = useSettingsStore((state) => state.setActiveSettingsSection);
  const defaultShpGridVisible = useSettingsStore((state) => state.defaultShpGridVisible);
  const defaultShpZoom = useSettingsStore((state) => state.defaultShpZoom);
  const setDefaultShpGridVisible = useSettingsStore((state) => state.setDefaultShpGridVisible);
  const setDefaultShpZoom = useSettingsStore((state) => state.setDefaultShpZoom);
  const themeMode = useSettingsStore((state) => state.themeMode);
  const contrast = useSettingsStore((state) => state.contrast);
  const fontSize = useSettingsStore((state) => state.fontSize);
  const backgroundColor = useSettingsStore((state) => state.backgroundColor);
  const foregroundColor = useSettingsStore((state) => state.foregroundColor);
  const accentColor = useSettingsStore((state) => state.accentColor);
  const setThemeMode = useSettingsStore((state) => state.setThemeMode);
  const setContrast = useSettingsStore((state) => state.setContrast);
  const setFontSize = useSettingsStore((state) => state.setFontSize);
  const setBackgroundColor = useSettingsStore((state) => state.setBackgroundColor);
  const setForegroundColor = useSettingsStore((state) => state.setForegroundColor);
  const setAccentColor = useSettingsStore((state) => state.setAccentColor);
  const resetAppearanceDefaults = useSettingsStore((state) => state.resetAppearanceDefaults);

  const gameDir = useGameStore((state) => state.gameDir);
  const detectedInstalls = useGameStore((state) => state.detectedInstalls);
  const indexedFilesCount = useGameStore((state) => state.indexedFilesCount);
  const mixFiles = useGameStore((state) => state.mixFiles);
  const isIndexing = useGameStore((state) => state.isIndexing);
  const detectInstalls = useGameStore((state) => state.detectInstalls);
  const setGameDirectory = useGameStore((state) => state.setGameDirectory);

  const autoPaletteEnabled = usePaletteStore((state) => state.autoPaletteEnabled);
  const setAutoPaletteEnabled = usePaletteStore((state) => state.setAutoPaletteEnabled);

  /** Closes the modal on Escape keypress while open. */
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSettingsModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, setSettingsModalOpen]);

  if (!isOpen) return null;

  const handleSelectGameFolder = async () => {
    const selected = await openDirectoryDialog({
      title: t("settings.game.dialogTitle"),
    });
    if (typeof selected === "string") await setGameDirectory(selected);
  };

  const navItems: ReadonlyArray<{
    id: SettingsSection;
    label: string;
    icon: typeof Globe;
  }> = [
    { id: "general", label: t("settings.sections.general"), icon: Globe },
    { id: "appearance", label: t("settings.sections.appearance"), icon: Palette },
    { id: "game", label: t("settings.sections.game"), icon: HardDrive },
    { id: "editors", label: t("settings.sections.editors"), icon: SlidersHorizontal },
    { id: "integrations", label: t("settings.sections.integrations"), icon: Plug },
  ];

  const themeOptions: ReadonlyArray<{
    id: ThemeMode;
    label: string;
    tooltip: string;
    icon: typeof Monitor;
  }> = [
    {
      id: "system",
      label: t("settings.appearance.themeSystem"),
      tooltip: `${t("settings.appearance.themeSystem")} — ${t("settings.appearance.themeHint")}`,
      icon: Monitor,
    },
    {
      id: "light",
      label: t("settings.appearance.themeLight"),
      tooltip: `${t("settings.appearance.themeLight")} — ${t("settings.appearance.themeHint")}`,
      icon: Sun,
    },
    {
      id: "dark",
      label: t("settings.appearance.themeDark"),
      tooltip: t("settings.appearance.themeDark"),
      icon: Moon,
    },
  ];

  const contrastOptions: ReadonlyArray<{
    id: ContrastMode;
    label: string;
  }> = [
    { id: "default", label: t("settings.appearance.contrastDefault") },
    { id: "strong", label: t("settings.appearance.contrastStrong") },
  ];

  const handleFontSizeChange = (rawValue: string) => {
    const parsedSize = Number(rawValue);
    const matchedSize = FONT_SIZE_OPTIONS.find((option) => option === parsedSize);
    if (matchedSize !== undefined) setFontSize(matchedSize);
  };

  const localeOptions: ReadonlyArray<{
    id: Locale;
    label: string;
    description: string;
    badge: string;
  }> = [
    {
      id: "pt-BR",
      label: t("settings.general.ptBrLabel"),
      description: t("settings.general.ptBrDescription"),
      badge: "PT-BR",
    },
    {
      id: "en-US",
      label: t("settings.general.enUsLabel"),
      description: t("settings.general.enUsDescription"),
      badge: "EN-US",
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("settings.title")}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={() => setSettingsModalOpen(false)}
    >
      <div
        className="flex h-[520px] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-zinc-700/80 bg-zinc-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* header - section */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-950/90 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-amber-500/30 bg-amber-500/15 text-amber-400">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">{t("settings.title")}</h2>
              <p className="text-[11px] text-zinc-400">{t("settings.subtitle")}</p>
            </div>
          </div>

          <button
            type="button"
            aria-label={t("settings.closeAria")}
            onClick={() => setSettingsModalOpen(false)}
            className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* body - section */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* left navigation - section */}
          <nav className="w-52 shrink-0 space-y-1 border-r border-zinc-800 bg-zinc-950/50 p-2.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSettingsSection(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                    isActive
                      ? "bg-amber-500/15 font-medium text-amber-300"
                      : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* content pane - section */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {/* general / language - section */}
            {activeSection === "general" && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {t("settings.general.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    {t("settings.general.description")}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
                    {t("settings.general.languageLabel")}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {localeOptions.map((option) => {
                      const isSelected = locale === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => setLocale(option.id)}
                          className={`flex flex-col rounded-lg border p-3.5 text-left transition-colors ${
                            isSelected
                              ? "border-amber-500/70 bg-amber-500/10"
                              : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-950"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-zinc-100">
                              {option.label}
                            </span>
                            <span
                              className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                isSelected
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-zinc-800 text-zinc-400"
                              }`}
                            >
                              {isSelected && <Check className="h-3 w-3" />}
                              {option.badge}
                            </span>
                          </div>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                            {option.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-md border border-zinc-800/90 bg-zinc-950/60 px-3 py-2.5 text-[11px] text-zinc-400">
                  {t("settings.general.canonicalHint")}
                </div>
              </div>
            )}

            {/* appearance - section */}
            {activeSection === "appearance" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {t("settings.appearance.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    {t("settings.appearance.description")}
                  </p>
                </div>

                {/* appearance general card - section */}
                <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/60">
                  {/* theme mode - field */}
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100">
                        {t("settings.appearance.themeLabel")}
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        {t("settings.appearance.themeHint")}
                      </p>
                    </div>
                    <div
                      role="radiogroup"
                      aria-label={t("settings.appearance.themeLabel")}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-zinc-800 bg-zinc-900 p-0.5"
                    >
                      {themeOptions.map((option) => {
                        const Icon = option.icon;
                        const isSelected = themeMode === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            aria-label={option.label}
                            title={option.tooltip}
                            onClick={() => setThemeMode(option.id)}
                            className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
                              isSelected
                                ? "bg-amber-500/20 text-amber-300"
                                : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* contrast mode - field */}
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <span className="text-xs font-medium text-zinc-100">
                      {t("settings.appearance.contrastLabel")}
                    </span>
                    <div
                      role="radiogroup"
                      aria-label={t("settings.appearance.contrastLabel")}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-zinc-800 bg-zinc-900 p-0.5"
                    >
                      {contrastOptions.map((option) => {
                        const isSelected = contrast === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => setContrast(option.id)}
                            className={`rounded px-2.5 py-1 text-xs transition-colors ${
                              isSelected
                                ? "bg-amber-500/20 font-medium text-amber-300"
                                : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100"
                            }`}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* font size - field */}
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <label
                      htmlFor="appearance-font-size"
                      className="text-xs font-medium text-zinc-100"
                    >
                      {t("settings.appearance.fontSizeLabel")}
                    </label>
                    <select
                      id="appearance-font-size"
                      value={fontSize}
                      onChange={(event) => handleFontSizeChange(event.target.value)}
                      className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 outline-none transition-colors focus:border-amber-500/70"
                    >
                      {FONT_SIZE_OPTIONS.map((sizeOption) => (
                        <option key={sizeOption} value={sizeOption}>
                          {sizeOption}px
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* dark theme colors card - section */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-zinc-200">
                      {t("settings.appearance.darkThemeHeading")}
                    </h4>
                    <button
                      type="button"
                      onClick={resetAppearanceDefaults}
                      className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{t("settings.appearance.resetDefaults")}</span>
                    </button>
                  </div>

                  <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/60">
                    {/* background color - field */}
                    <HexColorRow
                      label={t("settings.appearance.backgroundLabel")}
                      value={backgroundColor}
                      onChange={setBackgroundColor}
                      pickerAriaLabel={t("settings.appearance.colorPickerAria", {
                        label: t("settings.appearance.backgroundLabel"),
                      })}
                      inputAriaLabel={t("settings.appearance.hexInputAria", {
                        label: t("settings.appearance.backgroundLabel"),
                      })}
                    />

                    {/* foreground color - field */}
                    <HexColorRow
                      label={t("settings.appearance.foregroundLabel")}
                      value={foregroundColor}
                      onChange={setForegroundColor}
                      pickerAriaLabel={t("settings.appearance.colorPickerAria", {
                        label: t("settings.appearance.foregroundLabel"),
                      })}
                      inputAriaLabel={t("settings.appearance.hexInputAria", {
                        label: t("settings.appearance.foregroundLabel"),
                      })}
                    />

                    {/* accent color - field */}
                    <HexColorRow
                      label={t("settings.appearance.accentLabel")}
                      value={accentColor}
                      onChange={setAccentColor}
                      pickerAriaLabel={t("settings.appearance.colorPickerAria", {
                        label: t("settings.appearance.accentLabel"),
                      })}
                      inputAriaLabel={t("settings.appearance.hexInputAria", {
                        label: t("settings.appearance.accentLabel"),
                      })}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* paths & game - section */}
            {activeSection === "game" && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {t("settings.game.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">{t("settings.game.description")}</p>
                </div>

                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
                  <div className="text-[11px] font-medium text-zinc-400">
                    {t("settings.game.currentDirLabel")}
                  </div>
                  <div className="mt-1 break-all font-mono text-xs text-zinc-100">
                    {gameDir ?? t("settings.game.notConfigured")}
                  </div>
                  {gameDir && (
                    <div className="mt-1.5 text-[11px] text-emerald-400">
                      {t("settings.game.indexedSummary", {
                        files: indexedFilesCount,
                        mixes: mixFiles.length,
                      })}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isIndexing}
                      onClick={() => void handleSelectGameFolder()}
                      className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
                    >
                      <FolderSearch className="h-3.5 w-3.5" />
                      <span>
                        {isIndexing ? t("settings.game.indexing") : t("settings.game.selectFolder")}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isIndexing}
                      onClick={() => void detectInstalls()}
                      className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-zinc-800 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isIndexing ? "animate-spin" : ""}`} />
                      <span>{t("settings.game.detectInstalls")}</span>
                    </button>
                  </div>
                </div>

                {detectedInstalls.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
                      {t("settings.game.detectedHeading")}
                    </div>
                    <div className="space-y-1.5">
                      {detectedInstalls.map((install) => (
                        <div
                          key={install.path}
                          className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-zinc-200">
                              {install.label}
                            </div>
                            <div className="truncate font-mono text-[11px] text-zinc-400">
                              {install.path}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isIndexing || gameDir === install.path}
                            onClick={() => void setGameDirectory(install.path)}
                            className="shrink-0 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 transition-colors hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-50"
                          >
                            {t("settings.game.useInstall")}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* editors - section */}
            {activeSection === "editors" && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {t("settings.editors.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    {t("settings.editors.description")}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {/* auto-pal toggle - item */}
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">
                        {t("settings.editors.autoPalTitle")}
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {t("settings.editors.autoPalDescription")}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoPaletteEnabled}
                      onClick={() => setAutoPaletteEnabled(!autoPaletteEnabled)}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        autoPaletteEnabled ? "bg-amber-500" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`block h-4 w-4 rounded-full bg-zinc-950 transition-transform ${
                          autoPaletteEnabled ? "translate-x-4.5" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>

                  {/* shp grid toggle - item */}
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">
                        {t("settings.editors.shpGridTitle")}
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {t("settings.editors.shpGridDescription")}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={defaultShpGridVisible}
                      onClick={() => setDefaultShpGridVisible(!defaultShpGridVisible)}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        defaultShpGridVisible ? "bg-amber-500" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`block h-4 w-4 rounded-full bg-zinc-950 transition-transform ${
                          defaultShpGridVisible ? "translate-x-4.5" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>

                  {/* shp default zoom - item */}
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">
                        {t("settings.editors.shpZoomTitle")}
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {t("settings.editors.shpZoomDescription")}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {ZOOM_OPTIONS.map((zoomFactor) => (
                        <button
                          key={zoomFactor}
                          type="button"
                          onClick={() => setDefaultShpZoom(zoomFactor)}
                          className={`rounded px-2 py-1 font-mono text-[11px] transition-colors ${
                            defaultShpZoom === zoomFactor
                              ? "bg-amber-500 font-semibold text-zinc-950"
                              : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                          }`}
                        >
                          {zoomFactor}×
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* integrations - section */}
            {activeSection === "integrations" && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {t("settings.integrations.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    {t("settings.integrations.description")}
                  </p>
                </div>

                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-100">
                      {t("settings.integrations.mcpTitle")}
                    </span>
                    <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                      {t("common.comingSoon")}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                    {t("settings.integrations.mcpDescription")}
                  </p>
                  <p className="mt-2 font-mono text-[10px] text-zinc-500">
                    {t("settings.integrations.mcpPlannedNote")}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
