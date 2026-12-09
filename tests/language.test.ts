import { describe, expect, it } from "vitest";
import { FALLBACK_LANGUAGE, isLanguage, LANGUAGES, languageOf, languageOfTag } from "../src/language.ts";

describe("languageOfTag", () => {
  it.each([
    ["ja", "ja"],
    ["ja-JP", "ja"],
    ["JA_jp", "ja"],
    [" en-GB ", "en"],
    ["en", "en"],
  ])("reads %j as %s", (tag, expected) => expect(languageOfTag(tag)).toBe(expected));

  it.each([["fr"], ["fr-JA"], ["jap"], ["english"], [""], ["-ja"], [null], [undefined], [42], [{}], [["ja"]]])("has none of ours in %j", (tag) =>
    expect(languageOfTag(tag)).toBeNull(),
  );
});

describe("languageOf", () => {
  it("takes the address first", () => expect(languageOf({ asked: "ja", kept: "en", browser: ["en"] })).toBe("ja"));
  it("takes the kept choice over the browser", () => expect(languageOf({ kept: "ja", browser: ["en-US"] })).toBe("ja"));
  it("takes the browser when nothing was asked or kept", () => expect(languageOf({ browser: ["ja-JP", "en"] })).toBe("ja"));
  it("takes the first of the browser's languages that is ours", () => expect(languageOf({ browser: ["fr", "de", "ja", "en"] })).toBe("ja"));
  it("passes over an address asking for a language we lack", () => expect(languageOf({ asked: "fr", kept: "ja" })).toBe("ja"));
  it("passes over a kept value that is not a language", () => expect(languageOf({ kept: "garbage", browser: ["ja"] })).toBe("ja"));
  it("falls back to English with nothing to go by", () => {
    expect(languageOf({})).toBe(FALLBACK_LANGUAGE);
    expect(languageOf({ asked: null, kept: null, browser: [] })).toBe("en");
    expect(languageOf({ asked: "", kept: "", browser: ["", null, 7] })).toBe("en");
  });

  it("always answers one of ours, whatever it is given", () => {
    const values: unknown[] = [undefined, null, "", "ja", "en", "fr", "ja-JP", "EN", 3, {}];
    values.forEach((asked) =>
      values.forEach((kept) => values.forEach((first) => expect(isLanguage(languageOf({ asked, kept, browser: [first, "fr"] }))).toBe(true))),
    );
  });
});

it("lists English and Japanese", () => expect([...LANGUAGES]).toEqual(["en", "ja"]));
