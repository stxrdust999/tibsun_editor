import type { ptBrMessages } from "./locales/pt-BR";

/** Supported UI locales for TibSun Editor. */
export type Locale = "pt-BR" | "en-US";

/** Interpolation parameters substituted into `{token}` placeholders. */
export type TranslationParams = Record<string, string | number>;

/** Recursively enforces identical dictionary keys while widening leaf values to `string`. */
export type DeepStringRecord<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : DeepStringRecord<T[K]>;
};

/** Recursively derives dot-separated translation keys from a nested dictionary. */
export type DotPath<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : DotPath<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Canonical dictionary shape derived from `pt-BR` so missing keys fail at compile time. */
export type TranslationDictionary = DeepStringRecord<typeof ptBrMessages>;

/** Union of every valid dot-notation translation key in the application. */
export type TranslationKey = DotPath<typeof ptBrMessages>;
