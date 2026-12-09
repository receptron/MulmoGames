// The reader's language in the browser: asked by the address, chosen in the footer and kept, or the browser's own.
import { LANGUAGES, languageOf, type Language } from "../src/language.ts";

const KEPT_KEY = "mulmogames.language";
const ASKED_PARAM = "lang";

const keptChoice = (): string | null => {
  try {
    return localStorage.getItem(KEPT_KEY);
  } catch {
    return null;
  }
};

const keep = (language: Language): boolean => {
  try {
    localStorage.setItem(KEPT_KEY, language);
    return true;
  } catch {
    return false;
  }
};

const browserLanguages = (): readonly string[] => (navigator.languages?.length ? navigator.languages : [navigator.language]);

export const language = (): Language =>
  languageOf({ asked: new URLSearchParams(location.search).get(ASKED_PARAM), kept: keptChoice(), browser: browserLanguages() });

export const markLanguage = (): void => {
  document.documentElement.lang = language();
};

const NAMES: Record<Language, string> = { en: "English", ja: "日本語" };
const LABELS: Record<Language, string> = { en: "Language", ja: "言語" };

// A kept choice is read on the reload only if the address does not override it, so `lang` is taken out of it; a
// browser that keeps nothing carries the choice in the address instead.
const addressFor = (chosen: Language, kept: boolean): string => {
  const address = new URL(location.href);
  if (kept) address.searchParams.delete(ASKED_PARAM);
  else address.searchParams.set(ASKED_PARAM, chosen);
  return address.toString();
};

const choose = (chosen: Language): void => location.replace(addressFor(chosen, keep(chosen)));

/** A small select of the languages, for a page's footer. */
export function languagePicker(): HTMLElement {
  const current = language();
  const footer = document.createElement("footer");
  footer.className = "lang-footer";
  const select = document.createElement("select");
  select.className = "lang-pick";
  select.setAttribute("aria-label", LABELS[current]);
  LANGUAGES.forEach((each) => {
    const option = document.createElement("option");
    option.value = each;
    option.textContent = NAMES[each];
    option.lang = each;
    option.selected = each === current;
    select.append(option);
  });
  select.onchange = () => {
    const chosen = LANGUAGES.find((each) => each === select.value);
    if (chosen && chosen !== current) choose(chosen);
  };
  footer.append(select);
  return footer;
}
