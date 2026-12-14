// A game's voices, in a browser: the lines that carry YomiScript are spoken by a synthesizer that runs on the
// player's own machine (src/speech-worker.ts). Nothing here is the simulation, and nothing waits for it: a line is
// shown at once and heard when its speech is ready, and a browser that cannot fetch or run the model plays the game
// in silence. The player may turn the voice off; the browser keeps the choice.
import { playSamples } from "./audio.ts";
// The address of the file the speech is made by, as the build names it.
import makerFile from "./speech-worker.ts?worker&url";

/** off: the player turned it off. idle: not asked for yet. loading: the model is on its way. failed: this visit has no voice. */
export type Voicing = "off" | "idle" | "loading" | "ready" | "failed";

const KEPT = "mulmogamescript.voiceOff";
// The model is large, and making speech is the heaviest thing a page here does: on a telephone with little memory the
// browser may end the page for it. A page cannot see that happen, but the next visit can: a mark is kept while the
// model is being loaded or lines are being made and the page is in view, and taken away when the work is done or the
// page is left in the ordinary way. A visit that finds the mark knows the last one was ended in the middle — and has
// the voice off, until the reader asks for it again.
const BUSY = "mulmogamescript.voiceBusy";
const FELL = "mulmogamescript.voiceFell";
const keep = (key: string, value: string | null): void => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // A browser that keeps nothing: there is no next visit to tell.
  }
};
const had = (key: string): boolean => {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
let off: boolean | null = null;
let fell = false;
/**
 * Whether this page offers the voice at all. It does not, unless its address asks (`?voice`): what the synthesizer
 * makes is not good enough yet to be what a story is met with, so a page has the voice off and no button for it.
 * Everything that makes the voice is as it was, behind that word in the address.
 */
export function voiceOffered(): boolean {
  try {
    return new URLSearchParams(window.location.search).has("voice");
  } catch {
    return false;
  }
}
/** Whether the voice is off: on a page that does not offer it, always; else whether the player turned it off (kept by the browser from one visit to the next). */
export function voiceOff(): boolean {
  if (!voiceOffered()) return true;
  if (off === null) {
    if (had(BUSY)) {
      keep(BUSY, null);
      keep(FELL, "1");
      keep(KEPT, "1");
    }
    fell = had(FELL);
    off = had(KEPT);
  }
  return off;
}
/** Whether the voice is off because the page was ended while it was being made, the last time it was tried here. */
export const voiceFell = (): boolean => voiceOff() && fell;
let marked = false;
/** Keeps the mark while there is such work and the page is in view. */
const mark = (): void => {
  const working = !voiceOff() && (state === "loading" || asked.size > 0) && document.visibilityState === "visible";
  if (working === marked) return;
  marked = working;
  keep(BUSY, working ? "1" : null);
};
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => mark());
  window.addEventListener("pagehide", () => {
    marked = false;
    keep(BUSY, null);
  });
  window.addEventListener("pageshow", () => mark());
}
export function setVoiceOff(next: boolean): void {
  off = next;
  keep(KEPT, next ? "1" : "0");
  if (!next) {
    // Asked for again: tried again.
    fell = false;
    keep(FELL, null);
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
  mark();
  for (const told of [...voiceWatchers]) told();
};
let said = 0;
/** What makes the speech here, once known: the graphics processor ("webgpu") or the plain way ("wasm"). */
let by = "";
/**
 * How the voice stands, how much of the model has arrived (0 to 1), how many lines have been said so far, and how
 * many are still to be made of how many asked for since the maker was last idle.
 */
export const voicing = (): { state: Voicing; progress: number; said: number; left: number; of: number; by: string; via: string } => ({
  by,
  via,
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
/** What makes the speech: a thread of this page's, or a page of the site's own in a frame that has one. */
type Thread = { postMessage(message: unknown): void; terminate(): void };
let worker: Thread | null | undefined;
/** Which way of starting it is being tried, and whether any speech was made yet: a way that made none is not the last. */
let way = 0;
let spoke = false;
/** How the speech is made here, once it is: "thread", "words" or "frame" (the ways below). */
let via = "";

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

const hear = (answer: Answer): void => {
  if (answer.progress !== undefined) {
    if (answer.by) by = answer.by;
    progress = answer.progress;
    if (answer.progress >= 1 && state === "loading") state = "ready";
    return tell();
  }
  const found = [...asked].find(([, line]) => line.id === answer.id);
  if (!found) {
    // A line given up while it was being made: nobody waits for it, but it shows the maker works.
    if (answer.samples) spoke = true;
    if (answer.samples && state === "loading") {
      state = "ready";
      tell();
    }
    return;
  }
  const [key, line] = found;
  const speech = answer.samples && answer.rate ? { samples: answer.samples, rate: answer.rate } : null;
  // The synthesizer started and could not run (a host's policy lets a thread start and not what it is made of):
  // another way may still.
  if (!speech && !spoke && way + 1 < ways().length) return lost();
  asked.delete(key);
  if (speech) {
    spoke = true;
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

/** The way now tried did not work: the next is, and is asked for everything still waited for. */
const lost = (): void => {
  if (spoke) return lose("the synthesizer stopped");
  worker?.terminate();
  worker = undefined;
  way++;
  const next = maker();
  if (!next) return lose("the synthesizer could not be started here");
  for (const [key, line] of asked) {
    const cut = key.indexOf("\n");
    next.postMessage({ id: line.id, yomi: key.slice(cut + 1), voice: key.slice(0, cut) });
  }
};

const threadOf = (address: URL | string): Thread => {
  const thread = new Worker(address, { type: "module" });
  thread.onmessage = (event: MessageEvent<Answer>) => hear(event.data);
  thread.onerror = lost;
  return thread;
};

/** How long a frame is waited for before it is taken not to be coming (a host that lets a view have no frame says nothing). */
const FRAME_WAIT = 20_000;
/**
 * A page of the site's own (playground/voice.ts) in a frame nobody sees, with the thread in it: what it is asked and
 * what it answers pass through the frame. The page there is under the site's policy, not the host's.
 */
function framed(address: string): Thread {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  const waiting: unknown[] = [];
  let there = false;
  const listen = (event: MessageEvent<{ voice?: Answer & { there?: true; lost?: true } }>): void => {
    if (event.source !== frame.contentWindow || !event.data?.voice) return;
    const answer = event.data.voice;
    if (answer.lost) return lost();
    if (answer.there) {
      there = true;
      for (const message of waiting.splice(0)) frame.contentWindow?.postMessage({ voice: message }, "*");
      return;
    }
    hear(answer);
  };
  window.addEventListener("message", listen);
  const late = setTimeout(() => {
    if (!there) lost();
  }, FRAME_WAIT);
  frame.src = address;
  document.body.append(frame);
  return {
    postMessage: (message) => {
      if (there) frame.contentWindow?.postMessage({ voice: message }, "*");
      else waiting.push(message);
    },
    terminate: () => {
      clearTimeout(late);
      window.removeEventListener("message", listen);
      frame.remove();
    },
  };
}

/**
 * The ways the speech's thread is started, tried in turn. On a page of the site: from the file. A game inside an
 * assistant's conversation stands at its host's origin, and a page may start a thread only from a file of its own
 * origin: there, from a few words of the page's own that bring the file in — where the host's policy lets a page start
 * a thread so and run what the synthesizer is made of — and failing that, in a frame of the site's own.
 */
function ways(): [string, () => Thread][] {
  const file = new URL(makerFile, import.meta.url);
  if (file.origin === window.location.origin) return [["thread", () => threadOf(file)]];
  return [
    [
      "words",
      () => {
        const words = URL.createObjectURL(new Blob([`import ${JSON.stringify(file.href)};`], { type: "text/javascript" }));
        // The thread has its address by the time this is taken away.
        setTimeout(() => URL.revokeObjectURL(words), 30_000);
        return threadOf(words);
      },
    ],
    ["frame", () => framed(new URL("/voice", file).href)],
  ];
}

function maker(): Thread | null {
  if (worker !== undefined) return worker;
  const all = ways();
  worker = null;
  for (; way < all.length; way++) {
    try {
      worker = all[way]![1]();
      via = all[way]![0];
      break;
    } catch {
      // A way this page is not let: the next.
    }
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
  if (!thread) {
    lose("the synthesizer could not be started here");
    return Promise.resolve(null);
  }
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
 * asked for in between. Only one line is heard at a time. `done` is told how it went, while the line is still the one
 * asked for: true once it has been heard to its end, false where it could not be said at all (the voice off, or not
 * to be had here). A line cut short by another, or by silence, tells nothing.
 */
export function speak(yomi: string, voice: string, gain = 1, done?: (heard: boolean) => void): void {
  hush();
  if (voiceOff()) return done?.(false);
  const mine = turn;
  void make(yomi, voice, true).then((speech) => {
    if (mine !== turn) return;
    if (!speech || voiceOff()) return done?.(false);
    stopNow = playSamples(speech.samples, speech.rate, gain, () => mine === turn && done?.(true));
    said++;
    tell();
  });
}
