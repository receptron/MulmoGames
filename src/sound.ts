// Sounds made by JingleScript (`sfx`, `jingle` in a game's `sounds`): what score each one is, and whether a game's
// sounds can be played at all. Only the scores are looked at here — nothing is rendered: making the audio is the
// shell's work (src/audio.ts), and the simulation never hears a thing.
import { checkScore, getInstrument, listInstruments, parseScore, samplesNeeded } from "jinglescript/browser";
import type { Game, Sound } from "./schema.ts";

/** How long an `sfx` sounds when it does not say, in seconds. */
const SFX_SECONDS = 2;
/** A script is bounded in what it may ask a browser to make: one sound, all of them together, and how many. */
export const MOST_SECONDS = 32;
export const MOST_SECONDS_IN_ALL = 60;
export const MOST_TRACKS = 8;
export const MOST_MADE = 32;
/** And within one score: how many notes it comes to, how many times one is repeated, how many sound together, how long it is written. */
export const MOST_NOTES = 1024;
export const MOST_REPEATS = 256;
export const MOST_TOGETHER = 12;
export const MOST_WRITTEN = 65536;

/** The JingleScript score of a sound, or undefined for a `tone` or `notes`, which the shell plays itself. */
export function scoreOf(sound: Sound): Record<string, unknown> | undefined {
  if ("jingle" in sound) return sound.jingle;
  if (!("sfx" in sound)) return undefined;
  const sounded = {
    at: { seconds: 0 },
    ...(sound.pitch !== undefined ? { pitch: sound.pitch } : {}),
    ...(sound.variant !== undefined ? { variant: sound.variant } : {}),
    ...(sound.len !== undefined ? { len: sound.len } : {}),
  };
  return {
    format: "jinglescript/1",
    tempo: 60,
    length: { seconds: sound.len ?? SFX_SECONDS },
    ...(sound.reverb !== undefined ? { master: { reverb: sound.reverb } } : {}),
    tracks: [{ instrument: sound.sfx, notes: [sounded] }],
  };
}

/** The instruments and effects a game may use: those made by arithmetic, with no recording behind them. */
export const synthesized = (): string[] =>
  listInstruments()
    .filter((instrument) => !instrument.sampled)
    .map((instrument) => instrument.name);

export type SoundProblem = { path: string; message: string };

/**
 * What in a score would cost far more than its length lets on: a note held past the end of everything (an instrument
 * makes the whole of a note before it is cut to the score), one repeated without end, a chord of hundreds, instruments
 * of the score's own making. Paths are JingleScript's (`tracks[0].notes[2].len`).
 */
function costOf(score: Record<string, unknown>): SoundProblem[] {
  const costs: SoundProblem[] = [];
  if (JSON.stringify(score).length > MOST_WRITTEN) return [{ path: "", message: `a score is at most ${MOST_WRITTEN} characters when written down` }];
  if (score.instruments !== undefined)
    costs.push({ path: "instruments", message: "a game's sounds use JingleScript's own instruments: instruments defined in the score are not taken" });
  const tempo = typeof score.tempo === "number" && score.tempo >= 20 ? score.tempo : 60;
  const tracks = Array.isArray(score.tracks) ? score.tracks : [];
  tracks.forEach((track: unknown, t) => {
    const notes =
      typeof track === "object" && track !== null && Array.isArray((track as { notes?: unknown }).notes) ? (track as { notes: unknown[] }).notes : [];
    notes.forEach((note, n) => {
      if (typeof note !== "object" || note === null) return;
      const { len, repeat, pitch } = note as { len?: unknown; repeat?: { count?: unknown; every?: unknown }; pitch?: unknown };
      const at = `tracks[${t}].notes[${n}]`;
      // `len` is in beats.
      if (typeof len === "number" && (len * 60) / tempo > MOST_SECONDS)
        costs.push({
          path: `${at}.len`,
          message: `a note lasts at most ${MOST_SECONDS} seconds (${Math.floor((MOST_SECONDS * tempo) / 60)} beats at this tempo); this one is written ${len} beats long`,
        });
      if (typeof repeat === "object" && repeat !== null) {
        if (typeof repeat.count === "number" && repeat.count > MOST_REPEATS)
          costs.push({ path: `${at}.repeat`, message: `a note is repeated at most ${MOST_REPEATS} times; this one ${repeat.count}` });
        if (typeof repeat.every === "number" && (repeat.every * 60) / tempo < MOST_SECONDS / MOST_REPEATS / 8)
          costs.push({
            path: `${at}.repeat`,
            message: `a note is repeated at most ${MOST_REPEATS} times in a sound; 'every' ${repeat.every} is too often for that`,
          });
      }
      if (Array.isArray(pitch) && pitch.length > MOST_TOGETHER)
        costs.push({ path: `${at}.pitch`, message: `at most ${MOST_TOGETHER} pitches sound together; this chord has ${pitch.length}` });
    });
  });
  return costs;
}

/** `tracks[0].notes[3].at` as this project writes a path: `tracks.0.notes.3.at`. */
const dotted = (path: string): string => path.replace(/\[(\d+)\]/g, ".$1").replace(/^\./, "");

/**
 * What keeps a game's JingleScript sounds from being played, each with the path of the fault and what to do about
 * it: a score JingleScript refuses, one too long or of too many tracks, one that needs recorded samples or a singer
 * (which a browser would have to fetch), too many of them, too much in all.
 */
export function soundProblems(sounds: Game["sounds"]): SoundProblem[] {
  const problems: SoundProblem[] = [];
  let made = 0;
  let inAll = 0;
  for (const [name, sound] of Object.entries(sounds ?? {})) {
    const score = scoreOf(sound);
    if (!score) continue;
    made++;
    const at = `sounds.${name}`;
    // An `sfx` is one field each: a fault in the score made of it is told as a fault of that field.
    const field = (path: string): string => {
      if ("jingle" in sound) return `${at}.jingle${path ? `.${dotted(path)}` : ""}`;
      const part =
        path
          .split(".")
          .at(-1)
          ?.replace(/\[\d+\]$/, "") ?? "";
      return `${at}.${{ instrument: "sfx", pitch: "pitch", variant: "variant", len: "len" }[part] ?? "sfx"}`;
    };
    // Before JingleScript looks at it: what would make even looking costly, or making it costlier than its length says.
    const costly = costOf(score);
    if (costly.length > 0) {
      for (const cost of costly) problems.push({ path: field(cost.path), message: cost.message });
      continue;
    }
    let checked: ReturnType<typeof checkScore>;
    try {
      checked = checkScore(score);
    } catch (error) {
      problems.push({ path: field(""), message: `this score cannot be checked — ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    if ((checked.notes ?? 0) > MOST_NOTES) {
      problems.push({ path: field("tracks"), message: `a sound is at most ${MOST_NOTES} notes, repeats counted; this one comes to ${checked.notes}` });
      continue;
    }
    if (!checked.ok) {
      for (const error of checked.errors) problems.push({ path: field(error.path), message: `${error.message}${error.hint ? ` ${error.hint}` : ""}` });
      continue;
    }
    const tracks = Array.isArray(score.tracks) ? (score.tracks as Record<string, unknown>[]) : [];
    if (tracks.length > MOST_TRACKS)
      problems.push({ path: field("tracks"), message: `a sound has at most ${MOST_TRACKS} tracks; this one has ${tracks.length}` });
    tracks.forEach((track, i) => {
      if (track.sing !== undefined)
        problems.push({ path: field(`tracks[${i}].sing`), message: "a sung track cannot be played in a game: there is no singer in a browser" });
    });
    const seconds = checked.duration ?? 0;
    if (seconds > MOST_SECONDS)
      problems.push({ path: field("length"), message: `a sound is at most ${MOST_SECONDS} seconds long; this one is ${Math.round(seconds * 10) / 10}` });
    inAll += seconds;
    try {
      if (samplesNeeded(parseScore(score)).length > 0) {
        const named = tracks.map((track) => String(track.instrument)).filter((instrument) => getInstrument(instrument)?.sampled);
        problems.push({
          path: field("tracks[0].instrument"),
          message: `${named.length > 0 ? [...new Set(named)].map((n) => `'${n}'`).join(", ") : "an instrument here"} is a recording, which a game does not fetch — use what is synthesized: ${synthesized().join(", ")}`,
        });
      }
    } catch (error) {
      problems.push({ path: field(""), message: error instanceof Error ? error.message : String(error) });
    }
  }
  if (made > MOST_MADE) problems.push({ path: "sounds", message: `a game has at most ${MOST_MADE} sounds made by 'sfx' or 'jingle'; this one has ${made}` });
  if (inAll > MOST_SECONDS_IN_ALL)
    problems.push({
      path: "sounds",
      message: `the sounds made by 'sfx' and 'jingle' are at most ${MOST_SECONDS_IN_ALL} seconds in all; these are ${Math.round(inAll)}`,
    });
  return problems;
}
