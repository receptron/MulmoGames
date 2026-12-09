import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FRONT_WORDS } from "../playground/front-words.ts";
import { LANGUAGES, type Language } from "../src/language.ts";

const read = (name: string): string => readFileSync(join(import.meta.dirname, "..", "playground", name), "utf8");
const page = read("index.html");
const scripts = [read("main.ts"), read("held.ts")].join("\n");

// An element marked `data-word` and the text it holds before the script writes over it.
const MARKED = /<[a-z][a-z0-9]*\b[^>]*\bdata-word="([^"]*)"[^>]*>([^<]*)</g;
const marked = [...page.matchAll(MARKED)].map(([, word = "", text = ""]) => ({ word, text: text.trim().replace(/&#39;|&apos;/g, "'") }));
const wordsOf = (language: Language): Record<string, unknown> => FRONT_WORDS[language];

describe("the front page's markup and its dictionary", () => {
  it("marks some words", () => expect(marked.length).toBeGreaterThan(0));

  it("marks no word twice", () => expect(new Set(marked.map(({ word }) => word)).size).toBe(marked.length));

  it.each(marked)("$word is a plain word of every language", ({ word }) =>
    LANGUAGES.forEach((language) => expect(typeof wordsOf(language)[word], language).toBe("string")),
  );

  it.each(marked)("$word holds the English the dictionary has", ({ word, text }) => expect(text).toBe(wordsOf("en")[word]));

  it("every plain word is marked in the page or said by its script", () => {
    const plain = Object.entries(wordsOf("en"))
      .filter(([, said]) => typeof said === "string")
      .map(([word]) => word);
    const unsaid = plain.filter((word) => !marked.some((one) => one.word === word) && !new RegExp(`\\b(?:frontWords|words)\\.${word}\\b`).test(scripts));
    expect(unsaid).toEqual([]);
  });
});
