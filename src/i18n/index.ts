import { useCallback } from "react";
import { useSettingsStore } from "../features/settings/useSettingsStore";
import { enUsMessages } from "./locales/en-US";
import { ptBrMessages } from "./locales/pt-BR";
import type {
  Locale,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
} from "./types";

const DICTIONARIES: Record<Locale, TranslationDictionary> = {
  "pt-BR": ptBrMessages,
  "en-US": enUsMessages,
};

/** Resolves a dot-separated key against a typed translation dictionary. */
function resolveNestedKey(dictionary: TranslationDictionary, key: string): string {
  const segments = key.split(".");
  let current: unknown = dictionary;

  for (const segment of segments) {
    if (typeof current !== "object" || current === null || !(segment in current)) return key;
    current = (current as Record<string, unknown>)[segment];
  }

  return typeof current === "string" ? current : key;
}

/** Replaces `{param}` placeholders inside a resolved message template. */
function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    const value = params[token];
    return value !== undefined ? String(value) : match;
  });
}

/** Translates a typed key for an explicit locale with optional parameter interpolation. */
export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const dictionary = DICTIONARIES[locale] ?? DICTIONARIES["pt-BR"];
  const template = resolveNestedKey(dictionary, key);
  return interpolate(template, params);
}

/** Translates a typed key outside React components using the currently persisted locale. */
export function tStatic(key: TranslationKey, params?: TranslationParams): string {
  const locale = useSettingsStore.getState().locale;
  return translate(locale, key, params);
}

/**
 * React hook subscribing to the active locale in `useSettingsStore` and returning
 * a memoized typed `t(key, params?)` translator alongside `locale` and `setLocale`.
 */
export function useTranslation() {
  const locale = useSettingsStore((state) => state.locale);
  const setLocale = useSettingsStore((state) => state.setLocale);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(locale, key, params),
    [locale],
  );

  return { t, locale, setLocale };
}

export type { Locale, TranslationKey, TranslationParams };
