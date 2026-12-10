import { describe, expect, it } from "vitest";
import { FRONT_WORDS, type FrontWords } from "../playground/front-words.ts";
import { LANGUAGES } from "../src/language.ts";

// Each word of the front page, said with arguments it is given, beside the English the page said before it had a
// dictionary (playground/main.ts, index.html, held.ts): browser tests and returning players read it.
const SAYINGS: [keyof FrontWords, (words: FrontWords) => string, string][] = [
  ["tagline", (w) => w.tagline, "Games written as data, played by one engine."],
  ["makeYourOwn", (w) => w.makeYourOwn, "Make your own"],
  ["source", (w) => w.source, "Source on GitHub"],
  ["todaysChallenges", (w) => w.todaysChallenges, "Today's Challenges"],
  ["scoreChallenge", (w) => w.scoreChallenge, "Score Challenge"],
  ["allGames", (w) => w.allGames, "All Games"],
  ["community", (w) => w.community, "Community"],
  ["madeByPeople", (w) => w.madeByPeople, "Made by people"],
  ["soundNovels", (w) => w.soundNovels, "Sound Novels"],
  ["soundNovelsSub", (w) => w.soundNovelsSub, "Stories with pictures, music and a voice — read one, then make your own"],
  ["rpgs", (w) => w.rpgs, "RPGs"],
  ["rpgsSub", (w) => w.rpgsSub, "Small role-playing games — play one, then make your own"],
  ["scriptOfGame", (w) => w.scriptOfGame, "MulmoGameScript of this game"],
  ["dailySubtitles", (w) => w.dailySubtitles["letter-loom"]!, "Word of the day · 1 attempt"],
  ["dailySubtitles", (w) => w.dailySubtitles["pebble-pop"]!, "Beat today's target score"],
  ["dailySubtitles", (w) => w.dailySubtitles["lantern-keeper"]!, "Today's lantern puzzle"],
  ["dailySubtitles", (w) => w.dailySubtitles["mosaic-drop"]!, "Today's mosaic puzzle"],
  ["signedIn", (w) => w.signedIn, "Signed in"],
  ["signIn", (w) => w.signIn, "Sign in with X"],
  ["points", (w) => w.points(12), "12 pt"],
  ["streakShort", (w) => w.streakShort(3), "🔥 3d"],
  ["streak", (w) => w.streak(1), "🔥 1 day"],
  ["streak", (w) => w.streak(3), "🔥 3 days"],
  ["todayDone", (w) => w.todayDone(1, 4), "Today: 1 / 4"],
  ["cleared", (w) => w.cleared, "✓ Cleared"],
  ["playToday", (w) => w.playToday, "Play today →"],
  ["practice", (w) => w.practice(24), "Practice (24 levels)"],
  ["practice", (w) => w.practice(1), "Practice"],
  ["doublesGoal", (w) => w.doublesGoal, "Reach 2048 for +5 pt · High-score board"],
  ["doublesReached", (w) => w.doublesReached, "✓ 2048 Reached (+5 pt)"],
  ["play", (w) => w.play, "Play →"],
  ["nextDaily", (w) => w.nextDaily("Pebble Pop"), "Next daily: Pebble Pop →"],
  ["allDailiesDone", (w) => w.allDailiesDone, "All daily challenges done · Back to Home"],
  ["backToChallenges", (w) => w.backToChallenges, "Back to Today's Challenges"],
  ["levels", (w) => w.levels(5), "5 levels"],
  ["by", (w) => w.by("@maker"), "by @maker"],
  ["siteUnreachable", (w) => w.siteUnreachable, "The site could not be reached."],
  ["siteRefused", (w) => w.siteRefused, "The site did not take that."],
];

// Words that read the same in Japanese: a count of points is written `pt` in both.
const SAME_IN_JAPANESE = new Set<keyof FrontWords>(["points", "rpgs"]);
const JAPANESE = /[぀-ヿ一-鿿]/;

describe("the front page's English is what it always said", () => {
  it.each(SAYINGS)("%s", (_key, say, before) => expect(say(FRONT_WORDS.en)).toBe(before));
});

describe("every language says every word", () => {
  it("these sayings reach every word", () => expect([...new Set(SAYINGS.map(([key]) => key))].sort()).toEqual(Object.keys(FRONT_WORDS.en).sort()));

  it.each(LANGUAGES)("%s has every daily game's subtitle", (language) =>
    expect(Object.keys(FRONT_WORDS[language].dailySubtitles).sort()).toEqual(Object.keys(FRONT_WORDS.en.dailySubtitles).sort()),
  );

  it.each(SAYINGS.filter(([key]) => !SAME_IN_JAPANESE.has(key)))("Japanese says %s in Japanese", (_key, say) => expect(say(FRONT_WORDS.ja)).toMatch(JAPANESE));

  it("Japanese keeps the numbers and names it is given", () => {
    const ja = FRONT_WORDS.ja;
    expect(ja.points(12)).toBe("12 pt");
    expect(ja.todayDone(1, 4)).toMatch(/1 \/ 4/);
    expect(ja.practice(24)).toContain("24");
    expect(ja.nextDaily("Pebble Pop")).toContain("Pebble Pop");
    expect(ja.by("@maker")).toContain("@maker");
    expect(ja.streak(3)).toContain("3");
  });
});
