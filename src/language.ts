// Which language the pages and the shell speak: worked out from what the address asks, what the reader chose before,
// and what the browser prefers — passed in, so the rule holds without a browser.

export const LANGUAGES = ["en", "ja"] as const;
export type Language = (typeof LANGUAGES)[number];
export const FALLBACK_LANGUAGE: Language = "en";

export const isLanguage = (value: unknown): value is Language => LANGUAGES.some((language) => language === value);

/** The language of a tag such as `ja-JP` or `EN_us`, if it is one of ours. */
export const languageOfTag = (tag: unknown): Language | null => {
  if (typeof tag !== "string") return null;
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0];
  return isLanguage(primary) ? primary : null;
};

export type LanguageSources = {
  /** `?lang=` of the address. */
  asked?: unknown;
  /** The reader's own choice, kept by the browser. */
  kept?: unknown;
  /** The browser's languages, most preferred first. */
  browser?: readonly unknown[];
};

export const languageOf = ({ asked, kept, browser = [] }: LanguageSources): Language =>
  languageOfTag(asked) ?? languageOfTag(kept) ?? browser.map(languageOfTag).find(isLanguage) ?? FALLBACK_LANGUAGE;
