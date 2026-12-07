// A game's voices, in a browser: the lines that carry YomiScript are spoken by a synthesizer that runs on the
// player's own machine (src/speech-worker.ts). Nothing here is the simulation, and nothing waits for it: a line is
// shown at once and heard when its speech is ready, and a browser that cannot fetch or run the model plays the game
// in silence. The player may turn the voice off; the browser keeps the choice.
import { playSamples } from "./audio.ts";

/** off: the player turned it off. idle: not asked for yet. loading: the model is on its way. failed: this visit has no voice. */
export type Voicing = "off" | "idle" | "loading" | "ready" | "failed";

const KEPT = "mulmogamescript.voiceOff";
let off: boolean | null = null;
/** Whether the player has turned the voice off (kept by the browser from one visit to the next). */
export function voiceOff(): boolean {
  if (off === null) {
    try {
      off = window.localStorage.getItem(KEPT) === "1";
    } catch {
      off = false;
    }
  }
  return off;
}
export function setVoiceOff(next: boolean): void {
  off = next;
  try {
    window.localStorage.setItem(KEPT, next ? "1" : "0");
  } catch {
    // A browser that keeps nothing: it holds for this visit.
  }
  if (next) {
    hush();
    drop();
  }
  tell();
}

let state: Exclude<Voicing, "off"> = "idle";
let progress = 0;
/** Told whenever the voice is nearer to ready, ready, or lost. */
export const voiceWatchers = new Set<() => void>();
const tell = () => {
  for (const told of [...voiceWatchers]) told();
};
let said = 0;
/** What makes the speech here, once known: the graphics processor ("webgpu") or the plain way ("wasm"). */
let by = "";
/**
 * How the voice stands, how much of the model has arrived (0 to 1), how many lines have been said so far, and how
 * many are still to be made of how many asked for since the maker was last idle.
 */
export const voicing = (): { state: Voicing; progress: number; said: number; left: number; of: number; by: string } => ({
  by,
  state: voiceOff() ? "off" : state,
  progress,
  said,
  left: asked.size,
  of: wanted,
});

type Speech = { samples: Float32Array; rate: number };
type Answer = { by?: string; id?: number; samples?: Float32Array; rate?: number; error?: string; progress?: number };
/** Lines already made, the latest last: a line read again is not made again. */
const MOST_KEPT = 256;
const kept = new Map<string, Speech>();
const asked = new Map<string, { id: number; waiting: ((speech: Speech | null) => void)[] }>();
let count = 0;
/** How many lines were asked for in this run of making: back to none when all are made. */
let wanted = 0;
let worker: Worker | null | undefined;

const lose = (why: string) => {
  if (state === "failed") return;
  state = "failed";
  console.warn(`MulmoGameScript: no voice this time — ${why}`);
  for (const [, line] of asked) for (const told of line.waiting) told(null);
  asked.clear();
  wanted = 0;
  worker?.terminate();
  worker = null;
  tell();
};

function maker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./speech-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<Answer>) => {
      const answer = event.data;
      if (answer.progress !== undefined) {
        if (answer.by) by = answer.by;
        progress = answer.progress;
        if (answer.progress >= 1 && state === "loading") state = "ready";
        return tell();
      }
      const found = [...asked].find(([, line]) => line.id === answer.id);
      if (!found) {
        // A line given up while it was being made: nobody waits for it, but it shows the maker works.
        if (answer.samples && state === "loading") {
          state = "ready";
          tell();
        }
        return;
      }
      const [key, line] = found;
      asked.delete(key);
      const speech = answer.samples && answer.rate ? { samples: answer.samples, rate: answer.rate } : null;
      if (speech) {
        kept.set(key, speech);
        if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
        if (state === "loading") {
          state = "ready";
          tell();
        }
      } else if (state === "loading") return lose(answer.error ?? "the model could not be fetched");
      // One line that cannot be spoken (a sound the voice does not have) is passed over: the next is tried.
      else console.warn(`MulmoGameScript: a line could not be spoken — ${answer.error ?? "unknown"}`);
      if (asked.size === 0) wanted = 0;
      for (const told of line.waiting) told(speech);
      tell();
    };
    worker.onerror = () => lose("the synthesizer could not be started here");
  } catch {
    worker = null;
    state = "failed";
  }
  return worker;
}

const keyOf = (yomi: string, voice: string) => `${voice}\n${yomi}`;

/**
 * The speech of a line, made now or found made; null where there is no voice. `first` is the line on the screen: if
 * it was asked for before and still waits its turn, it goes before every other.
 */
function make(yomi: string, voice: string, first = false): Promise<Speech | null> {
  const key = keyOf(yomi, voice);
  const had = kept.get(key);
  if (had) {
    // Read again: it is the latest once more.
    kept.delete(key);
    kept.set(key, had);
    return Promise.resolve(had);
  }
  if (state === "failed") return Promise.resolve(null);
  const thread = maker();
  if (!thread) return Promise.resolve(null);
  if (state === "idle") {
    state = "loading";
    tell();
  }
  return new Promise((resolve) => {
    const line = asked.get(key);
    if (line) {
      line.waiting.push(resolve);
      if (first) thread.postMessage({ id: line.id, first: true });
      return;
    }
    asked.set(key, { id: ++count, waiting: [resolve] });
    wanted++;
    thread.postMessage({ id: count, yomi, voice });
  });
}

/** Begins making a line that will be read soon, so that it is ready by then. */
export function warm(yomi: string, voice: string): void {
  if (!voiceOff()) void make(yomi, voice);
}

/**
 * Begins making many lines, the first of them first: a whole game's, while the player reads. The maker takes what
 * was asked last, so the line on the screen still goes before all of these.
 */
export function warmAll(lines: { yomi: string; voice: string }[]): void {
  if (voiceOff() || state === "failed") return;
  for (const line of [...lines].reverse())
    if (!kept.has(keyOf(line.yomi, line.voice)) && !asked.has(keyOf(line.yomi, line.voice))) void make(line.yomi, line.voice);
}

/**
 * Gives up every line asked for and not yet made — the voice was turned off, or the game was left: the maker would
 * otherwise go on through a whole story nobody listens to. The line it is in the middle of is finished and kept.
 */
export function drop(): void {
  if (asked.size === 0) return;
  worker?.postMessage({ drop: true });
  const lines = [...asked.values()];
  asked.clear();
  wanted = 0;
  for (const line of lines) for (const told of line.waiting) told(null);
  tell();
}

let stopNow: (() => void) | null = null;
let turn = 0;
/** Stops what is being said, and forgets the line that was about to be. */
export function hush(): void {
  turn++;
  stopNow?.();
  stopNow = null;
}

/**
 * Says a line: at once if its speech is made, otherwise as soon as it is — unless another line, or silence, was
 * asked for in between. Only one line is heard at a time.
 */
export function speak(yomi: string, voice: string, gain = 1): void {
  hush();
  if (voiceOff()) return;
  const mine = turn;
  void make(yomi, voice, true).then((speech) => {
    if (!speech || mine !== turn || voiceOff()) return;
    stopNow = playSamples(speech.samples, speech.rate, gain);
    said++;
    tell();
  });
}
