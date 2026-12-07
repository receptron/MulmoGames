// The voices of a game: lines that carry YomiScript, and who says them. What a voice sounds like no test here can
// say — the synthesizer runs in a browser — these hold that what is written is checked when the game is loaded, that
// a line carries its voice in the state, and that loading needs nothing of the synthesizer.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHARACTER_VOICE_IDS, plan } from "@yomiscript/kokoro";
import { describe, expect, test } from "vitest";
import { dispatch, loadGame, loadLevel, startLevel } from "../src/engine.ts";
import { MulmoGameScriptError } from "../src/types.ts";
import { linesAhead, MOST_VOICES, MOST_YOMI, speaks, VOICE_PRESETS, voiceOf } from "../src/voice.ts";

const read = (...path: string[]) => JSON.parse(readFileSync(join(import.meta.dirname, "..", ...path), "utf8"));
const rpg = () => read("games", "dawn-bell", "game.json");
const HELLO = "en-US /ˈhɛ.loʊ<t:Hello> ˈwɝld<t: world.> ↘/";
const problemsOf = (doc: unknown): string[] => {
  try {
    loadGame(doc);
    return [];
  } catch (error) {
    if (!(error instanceof MulmoGameScriptError)) throw error;
    return error.problems.map((problem) => `${problem.path}: ${problem.message}`);
  }
};
/** The role-playing game with one more rule: what `say` is given. */
const saying = (say: unknown, voices?: unknown) => {
  const game = rpg();
  if (voices !== undefined) game.voices = voices;
  game.rules.push({ on: "input.button", do: [{ say }] });
  return game;
};

describe("voices", () => {
  test("the presets are the synthesizer's own, name for name", () => {
    expect([...VOICE_PRESETS]).toEqual([...CHARACTER_VOICE_IDS]);
  });

  test("the role-playing game and the story are spoken, and every line of theirs is one the synthesizer can plan", () => {
    for (const id of ["dawn-bell", "foghorn-night"]) {
      const game = loadGame(read("games", id, "game.json"));
      expect(speaks(game), id).toBe(true);
      const level = read("games", id, "levels", "01.json");
      const lines = linesAhead(game, [game, level], undefined);
      expect(lines.length, id).toBeGreaterThan(20);
      for (const line of lines) expect(() => plan(line.yomi), line.yomi).not.toThrow();
    }
  });

  test("a game that says nothing aloud is not offered a voice", () => {
    expect(speaks(loadGame(read("games", "lantern-keeper", "game.json")))).toBe(false);
  });

  test("a line that is not YomiScript, or reads other words than it shows, is refused with its path", () => {
    expect(problemsOf(saying({ text: "Hello world.", yomi: HELLO }))).toEqual([]);
    expect(problemsOf(saying({ text: "Hello world.", yomi: "hello world" })).join("\n")).toMatch(/rules\.\d+\.do\.0\.say\.yomi: not YomiScript/);
    expect(problemsOf(saying({ text: "Goodbye.", yomi: HELLO })).join("\n")).toMatch(/say\.yomi: the <t:…> of a line, joined, must give its 'text' exactly/);
    expect(problemsOf(saying({ text: "Bonjour.", yomi: "fr /bɔ̃ʒuʁ<t:Bonjour.> ↘/" })).join("\n")).toMatch(/the voices speak ja and en/);
    // A line that names none of its words is not known to say what is shown.
    expect(problemsOf(saying({ text: "Hello world.", yomi: "en-US /ˈhɛ.loʊ ˈwɝld ↘/" })).join("\n")).toMatch(/follow each word's IPA with <t:…>/);
    const long = `en-US /${"ˈhɛ.loʊ ".repeat(MOST_YOMI / 8 + 1)}↘/`;
    expect(problemsOf(saying({ text: "Hello.", yomi: long })).join("\n")).toMatch(new RegExp(`at most ${MOST_YOMI} characters`));
    // A line kept in `data` is checked like one in a rule.
    const kept = rpg();
    kept.data.lines = [{ text: "Hello world.", yomi: "en-US /oops" }];
    expect(problemsOf(kept).join("\n")).toMatch(/data\.lines\.0\.yomi: not YomiScript/);
  });

  test("a voice is a preset or one of the synthesizer's own by name: never a path", () => {
    expect(problemsOf(saying({ text: "Hello world.", yomi: HELLO, voice: "villain" }))).toEqual([]);
    expect(problemsOf(saying({ text: "Hello world.", yomi: HELLO, voice: "nobody" })).join("\n")).toMatch(/say\.voice: unknown voice 'nobody'/);
    expect(problemsOf(saying("Hi.", { Ann: { kokoro: "jm_kumo+am_onyx@0.32" }, Bob: { preset: "hero", gain: 0.8 }, Cy: "mascot" }))).toEqual([]);
    for (const bad of ["../../etc/passwd", "https://example.com/v", "jm_kumo/../x", "JM_KUMO", "jm_kumo+am_onyx@2"])
      expect(problemsOf(saying("Hi.", { Ann: { kokoro: bad } })).join("\n"), bad).toMatch(/voices\.Ann/);
    expect(problemsOf(saying("Hi.", { Ann: { preset: "hero", kokoro: "jm_kumo" } })).join("\n")).toMatch(/either 'preset' or 'kokoro'/);
    expect(problemsOf(saying("Hi.", { Ann: "robot" })).join("\n")).toMatch(/voices\.Ann/);
    const crowd = Object.fromEntries(Array.from({ length: MOST_VOICES + 1 }, (_, i) => [`v${i}`, "hero"]));
    expect(problemsOf(saying("Hi.", crowd)).join("\n")).toMatch(new RegExp(`at most ${MOST_VOICES} voices`));
  });

  test("a line carries its YomiScript and its voice in the state; one without says nothing more than before", () => {
    const messageOf = (say: unknown, voices?: unknown) => {
      const game = loadGame(saying(say, voices));
      game.controls.buttons = { ...game.controls.buttons, speak: { label: "Speak" } };
      const state = startLevel(game, loadLevel(game, read("games", "dawn-bell", "levels", "01.json")));
      return dispatch(game, { ...state, messages: [] }, { type: "input.button", name: "speak" }).state.messages.at(-1);
    };
    // The speaker's own voice, where the game casts one by that name; the line's `voice` before that; else none named.
    expect(messageOf({ who: "Ann", text: "Hello world.", yomi: HELLO }, { Ann: "heroine" })).toEqual({
      who: "Ann",
      text: "Hello world.",
      yomi: HELLO,
      voice: "Ann",
    });
    expect(messageOf({ who: "Ann", text: "Hello world.", yomi: HELLO, voice: "villain" }, { Ann: "heroine" })).toMatchObject({ voice: "villain" });
    expect(messageOf({ who: "Zed", text: "Hello world.", yomi: HELLO })).toEqual({ who: "Zed", text: "Hello world.", yomi: HELLO });
    expect(messageOf({ who: "Ann", text: "Hello world." }, { Ann: "heroine" })).toEqual({ who: "Ann", text: "Hello world." });
    expect(messageOf("Hello world.")).toEqual({ text: "Hello world." });
  });

  test("what the synthesizer is asked for: the cast voice and its loudness, the narrator for a line nobody claims", () => {
    const game = loadGame(saying("Hi.", { Ann: { kokoro: "jm_kumo+am_onyx@0.32", gain: 0.5 }, Cy: "mascot" }));
    expect(voiceOf(game, "Ann")).toEqual({ voice: "jm_kumo+am_onyx@0.32", gain: 0.5 });
    expect(voiceOf(game, "Cy")).toEqual({ voice: "mascot", gain: 1 });
    expect(voiceOf(game, "villain")).toEqual({ voice: "villain", gain: 1 });
    expect(voiceOf(game, "somebody else")).toEqual({ voice: "narrator", gain: 1 });
    expect(voiceOf(game, undefined)).toEqual({ voice: "narrator", gain: 1 });
  });

  test("lines to make ahead of time are those written out whole, each in the voice of the name beside it", () => {
    const game = loadGame(rpg());
    const level = read("games", "dawn-bell", "levels", "01.json");
    const ahead = linesAhead(game, [game, level], undefined);
    // The elder's lines in her voice, a villager's (a person of the level, by `name`) in his, a notice in the narrator's.
    expect(ahead.find((line) => line.yomi.includes("<t: came.>"))?.voice).toBe("gentle");
    expect(ahead.find((line) => line.yomi.includes("<t: bridge.>"))?.voice).toBe("elder");
    expect(ahead.find((line) => line.yomi.includes("<t: locked.>") && !line.yomi.includes("bridge"))?.voice).toBe("narrator");
    expect(ahead.every((line) => !line.yomi.includes("{"))).toBe(true);
    // A story's narrator is whoever spoke the lines nobody claimed so far.
    const story = loadGame(read("games", "foghorn-night", "game.json"));
    const told = linesAhead(story, [story], "storyteller");
    expect(told[0]?.voice).toBe("storyteller");
    expect(told.find((line) => line.yomi.includes("<t:見習い。>"))?.voice).toBe("elder");
  });
});
