// Sounds are data that leaves `dispatch`: which one, and (with `pitch`, `gain`) how. The ones JingleScript makes
// (`sfx`, `jingle`) are checked when a game is loaded and never rendered here — that is the browser's work.
import { getInstrument, parseScore, render } from "jinglescript/browser";
import { describe, expect, test } from "vitest";
import { dispatch, loadGame, loadLevel, startLevel, type GameEvent } from "../src/index.ts";
import { game, gameIds } from "./helpers.ts";
import { MOST_MADE, MOST_SECONDS, MOST_SECONDS_IN_ALL, scoreOf, synthesized } from "../src/sound.ts";

const doc = (sounds: Record<string, unknown>, play: unknown[] = []) => ({
  format: "mulmogamescript/0",
  id: "sounding",
  title: "Sounding",
  kits: [],
  controls: { buttons: { go: { label: "Go" } } },
  archetypes: { stone: { view: { shape: "circle", color: "#888888" } } },
  legend: { o: "stone" },
  state: { n: 0 },
  sounds,
  rules: [{ on: "input.button", do: [{ set: { n: "n + 1" } }, ...play] }],
  outcomes: [{ result: "win", when: "n > 99", message: "Done." }],
});
const level = { format: "mulmogamescript-level/0", game: "sounding", title: "t", map: ["o"], vars: { n: 0 } };
const press: GameEvent = { type: "input.button", name: "go" };
const problemsOf = (document: unknown): string[] => {
  try {
    loadGame(document);
    return [];
  } catch (error) {
    return ((error as { problems?: { path: string; message: string }[] }).problems ?? []).map((p) => `${p.path}: ${p.message}`);
  }
};
const jingle = (more: Record<string, unknown> = {}) => ({
  jingle: { format: "jinglescript/1", tempo: 120, length: { beats: 4 }, tracks: [{ instrument: "marimba", notes: [{ at: 0, pitch: "C4" }] }], ...more },
});

describe("the sounds JingleScript makes", () => {
  test("an sfx is the score of one sound, and a jingle its own score", () => {
    expect(scoreOf({ sfx: "explosion", variant: "large" })).toEqual({
      format: "jinglescript/1",
      tempo: 60,
      length: { seconds: 2 },
      tracks: [{ instrument: "explosion", notes: [{ at: { seconds: 0 }, variant: "large" }] }],
    });
    expect(scoreOf({ sfx: "rain", len: 6, reverb: "hall" })).toMatchObject({ length: { seconds: 6 }, master: { reverb: "hall" } });
    expect(scoreOf({ tone: { freq: 440, ms: 80 } })).toBeUndefined();
    const tune = jingle();
    expect(scoreOf(tune as never)).toBe(tune.jingle);
  });

  test("every synthesized instrument and effect loads as an sfx", () => {
    const names = synthesized();
    expect(names).toContain("foghorn");
    expect(names).not.toContain("glass");
    // One that is pitched must be told its note; the others sound as they are.
    const one = (name: string) => [
      name,
      { sfx: name, len: 1, ...(getInstrument(name)!.pitched && getInstrument(name)!.kind === "instrument" ? { pitch: "C5" } : {}) },
    ];
    expect(problemsOf(doc(Object.fromEntries(names.slice(0, 20).map(one))))).toEqual([]);
    expect(problemsOf(doc(Object.fromEntries(names.slice(20).map(one))))).toEqual([]);
    expect(problemsOf(doc({ bar: { sfx: "marimba" } })).join("\n")).toContain('"marimba" is pitched');
  });

  test("what is wrong with one is told at its own field, with what there is instead", () => {
    const told = problemsOf(
      doc({ a: { sfx: "boom" }, b: { sfx: "explosion", variant: "huge" }, c: { sfx: "explosion", pitch: "C4" }, d: { sfx: "marimba", pitch: "C9" } }),
    ).join("\n");
    expect(told).toContain("sounds.a.sfx: Unknown instrument");
    expect(told).toContain("explosion, jump, powerup");
    expect(told).toContain("sounds.b.variant");
    expect(told).toContain("small, large");
    expect(told).toContain("sounds.c.pitch");
    expect(told).toContain("sounds.d.pitch");
  });

  test("a recording is refused: a game fetches nothing to be played", () => {
    const told = problemsOf(doc({ clink: { sfx: "glass" }, grand: jingle({ tracks: [{ instrument: "grandpiano", notes: [{ at: 0, pitch: "C4" }] }] }) })).join(
      "\n",
    );
    expect(told).toContain("sounds.clink.sfx: 'glass' is a recording");
    expect(told).toContain("sounds.grand.jingle.tracks.0.instrument: 'grandpiano' is a recording");
    expect(told).toContain("marimba");
  });

  test("a jingle is checked by JingleScript, and held to what a browser should be asked to make", () => {
    expect(problemsOf(doc({ tune: jingle() }))).toEqual([]);
    expect(problemsOf(doc({ tune: jingle({ tracks: [{ instrument: "marimba", notes: [{ at: 0, pitch: "H4" }] }] }) })).join("\n")).toContain(
      "sounds.tune.jingle.tracks.0.notes.0.pitch",
    );
    expect(problemsOf(doc({ tune: { jingle: { tempo: 120 } } })).join("\n")).toContain("sounds.tune.jingle");
    expect(problemsOf(doc({ tune: jingle({ length: { seconds: MOST_SECONDS + 1 } }) })).join("\n")).toContain(`at most ${MOST_SECONDS} seconds long`);
    const nine = Array.from({ length: 9 }, () => ({ instrument: "marimba", notes: [{ at: 0, pitch: "C4" }] }));
    expect(problemsOf(doc({ tune: jingle({ tracks: nine }) })).join("\n")).toContain("at most 8 tracks");
    const many = Object.fromEntries(Array.from({ length: MOST_MADE + 1 }, (_, i) => [`s${i}`, { sfx: "pop", len: 0.2 }]));
    expect(problemsOf(doc(many)).join("\n")).toContain(`at most ${MOST_MADE} sounds`);
    const long = Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`s${i}`, { sfx: "rain", len: 25 }]));
    expect(problemsOf(doc(long)).join("\n")).toContain(`at most ${MOST_SECONDS_IN_ALL} seconds in all`);
  });
});

describe("a score that would cost more than its length lets on", () => {
  const second = (notes: unknown[], more: Record<string, unknown> = {}) => ({
    tune: { jingle: { format: "jinglescript/1", tempo: 60, length: { seconds: 1 }, tracks: [{ instrument: "organ", notes }], ...more } },
  });
  const told = (sounds: Record<string, unknown>) => problemsOf(doc(sounds)).join("\n");

  test("a note held far past the end is refused: the whole of it would be made before it is cut", () => {
    expect(told(second([{ at: 0, pitch: "C3", len: 1000000 }]))).toContain("sounds.tune.jingle.tracks.0.notes.0.len: a note lasts at most");
    expect(told(second([{ at: 0, pitch: "C3", len: 30 }]))).toBe("");
    expect(told({ rain: { sfx: "rain", len: 30 } })).toBe("");
  });

  test("a note repeated without end is refused before anything tries to count it", () => {
    expect(told(second([{ at: 0, pitch: "C3", repeat: { every: 0.001, count: 1000000 } }]))).toContain("repeated at most 256 times");
    expect(told(second([{ at: 0, pitch: "C3", repeat: { every: 0.00001, until: { seconds: 1 } } }]))).toContain("too often");
    expect(told(second([{ at: 0, pitch: "C3", repeat: { every: 0.25, count: 4 } }]))).toBe("");
  });

  test("so are a chord of hundreds, instruments of the score's own, and a score too long to read", () => {
    expect(told(second([{ at: 0, pitch: Array.from({ length: 500 }, () => "C4") }]))).toContain("at most 12 pitches");
    expect(told(second([{ at: 0, pitch: "C3" }], { instruments: { mine: { base: "organ" } } }))).toContain("sounds.tune.jingle.instruments");
    const endless = Array.from({ length: 4000 }, (_, i) => ({ at: i / 4000, pitch: "C3" }));
    expect(told(second(endless))).toMatch(/at most (65536 characters|1024 notes)/);
  });
});

describe("a sound played higher or louder than written", () => {
  const sounds = { pop: { tone: { freq: 440, ms: 60 } }, boom: { sfx: "explosion" } };
  const played = (play: unknown[], vars: Record<string, unknown> = {}) => {
    const game = loadGame(doc(sounds, play));
    return dispatch(game, startLevel(game, loadLevel(game, { ...level, vars: { n: 0, ...vars } })), press, { frames: true });
  };

  test("the names are as ever; how each is played comes beside them, by its place", () => {
    const result = played([{ sound: "pop" }, { sound: { name: "'boom'", pitch: "1 + n * 0.5", gain: "0.5" } }, { sound: { name: "'pop'" } }]);
    expect(result.sounds).toEqual(["pop", "boom", "pop"]);
    expect(result.tuned).toEqual([{ at: 1, pitch: 1.5, gain: 0.5 }]);
    // The steps of an input carry its sounds in the same order: a shell counts along them.
    expect(result.frames.flatMap((frame) => frame.sounds)).toEqual(result.sounds);
  });

  test("played as written, nothing is said about it", () => {
    expect(played([{ sound: "pop" }]).tuned).toBeUndefined();
    expect(played([{ sound: { name: "'pop'", pitch: "1", gain: "1" } }]).tuned).toBeUndefined();
  });

  test("pitch stays between a quarter and four, gain between nothing and two", () => {
    expect(played([{ sound: { name: "'pop'", pitch: "99", gain: "99" } }]).tuned).toEqual([{ at: 0, pitch: 4, gain: 2 }]);
    expect(played([{ sound: { name: "'pop'", pitch: "0", gain: "-3" } }]).tuned).toEqual([{ at: 0, pitch: 0.25, gain: 0 }]);
  });

  test("what is not a number fails the rule, and a name that is nothing is caught when the game is loaded", () => {
    expect(played([{ sound: { name: "'pop'", pitch: "'high'" } }]).error).toContain("'pitch' needs a number");
    expect(problemsOf(doc(sounds, [{ sound: { name: "'pop'", pitch: "chian" } }])).join("\n")).toContain("chian");
  });

  test("how a sound is played is no part of the state", () => {
    const [plain, tuned] = [played([{ sound: "pop" }]), played([{ sound: { name: "'pop'", pitch: "2" } }])];
    expect(JSON.stringify(tuned.state)).toBe(JSON.stringify(plain.state));
  });
});

describe("the games' own sounds", () => {
  test("every sound JingleScript makes for a bundled game can be made, and is heard", async () => {
    let heard = 0;
    for (const id of gameIds) {
      for (const [name, sound] of Object.entries(game(id).sounds ?? {})) {
        const score = scoreOf(sound);
        if (!score) continue;
        const { audio } = await render(parseScore(score), { sampleRate: 48000 });
        const loudest = audio[0].reduce((most, value) => Math.max(most, Math.abs(value)), 0);
        expect(loudest, `${id}: '${name}' is not silence`).toBeGreaterThan(0.05);
        expect(loudest, `${id}: '${name}' does not clip`).toBeLessThanOrEqual(1);
        heard++;
      }
    }
    expect(heard, "the sound novel, the shooter, and the games with music").toBeGreaterThan(25);
  }, 300_000);

  test("music is a jingle of whole bars with no fade at its end, so it goes round without a gap", () => {
    let tunes = 0;
    for (const id of gameIds) {
      const g = game(id);
      for (const name of (g.music ?? "").match(/'([^']+)'/g) ?? []) {
        const sound = g.sounds?.[name.slice(1, -1)];
        if (!sound || !("jingle" in sound)) continue;
        const score = sound.jingle as { length: { beats?: number }; master?: { fadeOut?: number } };
        expect(score.master?.fadeOut, `${id}: ${name} does not fade`).toBe(0);
        if (score.length.beats !== undefined) expect(score.length.beats % 4, `${id}: ${name} is whole bars`).toBe(0);
        tunes++;
      }
    }
    expect(tunes).toBeGreaterThan(10);
  });
});
