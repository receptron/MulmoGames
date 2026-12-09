// What a game sounds like, in a browser: tones and tunes played by the sound card's own oscillators, and the sounds
// of JingleScript (`sfx`, `jingle`) made once into audio and played from that. Nothing here is the simulation:
// `dispatch` only says which sound, how high and how loud.
import { parseScore, render } from "jinglescript/browser";
import { RATE } from "./audio-rate.ts";
import type { Game, Note, Sound, Tone } from "./schema.ts";
import { scoreOf } from "./sound.ts";

/** How a sound is played this time: higher or lower, louder or softer, and whether round and round (music). */
export type How = { pitch?: number | undefined; gain?: number | undefined; loop?: boolean };
/** A sound on its way: how long it lasts (Infinity for one that goes round by itself), and a way to cut it short. */
export type Playing = { seconds: number; stop: () => void };

/** How loud a tone is beside the full reach of the sound card, and a sound of JingleScript, which comes mastered loud. */
const TONE_LEVEL = 0.12;
const MADE_LEVEL = 0.5;
/** A sound not made in time is still played when it is — unless that is later than this, in seconds. */
const LATE = 0.6;

let audio: AudioContext | undefined;
let hiss: AudioBuffer | undefined;
const context = (): AudioContext => (audio ??= new AudioContext());

// Everything goes to the sound card through one gate, which the player may shut: music is not for every room.
const KEPT = "mulmogamescript.quiet";
let gate: GainNode | null = null;
let shut: boolean | null = null;
/** Whether the player has turned the sound off (kept by the browser from one visit to the next). */
export function quiet(): boolean {
  if (shut === null) {
    try {
      shut = window.localStorage.getItem(KEPT) === "1";
    } catch {
      shut = false;
    }
  }
  return shut;
}
/** Turns every sound off or on again, music included, at once. */
export function setQuiet(off: boolean): void {
  shut = off;
  try {
    window.localStorage.setItem(KEPT, off ? "1" : "0");
  } catch {
    // A browser that keeps nothing: it holds for this visit.
  }
  if (gate) gate.gain.value = off ? 0 : 1;
}
const out = (card: AudioContext): AudioNode => {
  if (!gate) {
    gate = card.createGain();
    gate.gain.value = quiet() ? 0 : 1;
    gate.connect(card.destination);
  }
  return gate;
};

/** Two seconds of noise, made once: what 'noise' tones are cut from. */
function noiseBuffer(card: AudioContext): AudioBuffer {
  if (hiss) return hiss;
  hiss = card.createBuffer(1, card.sampleRate * 2, card.sampleRate);
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return hiss;
}

/** Plays one tone `delay` seconds from now; returns what makes the sound, so that music can be cut short. */
function playTone(tone: Tone, delay: number, how: How): AudioScheduledSourceNode {
  const card = context();
  const start = card.currentTime + delay;
  const end = start + tone.ms / 1000;
  const gain = card.createGain();
  const loud = Math.max(0.0002, TONE_LEVEL * (tone.gain ?? 1) * (how.gain ?? 1));
  const [freq, slideTo] = [tone.freq * (how.pitch ?? 1), tone.slideTo === undefined ? undefined : tone.slideTo * (how.pitch ?? 1)];
  let source: AudioScheduledSourceNode;
  if (tone.wave === "noise") {
    const noise = card.createBufferSource();
    noise.buffer = noiseBuffer(card);
    noise.loop = true;
    const filter = card.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(freq, start);
    if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, end);
    noise.connect(filter).connect(gain);
    source = noise;
  } else {
    const osc = card.createOscillator();
    osc.type = tone.wave ?? "sine";
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, end);
    osc.connect(gain);
    source = osc;
  }
  // A long tone swells and fades; a short one starts at once.
  const swell = Math.min(0.25, tone.ms / 4000);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(loud, start + Math.max(0.01, swell));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  gain.connect(out(card));
  source.start(start);
  source.stop(end + 0.02);
  return source;
}

const stopAll = (sources: AudioScheduledSourceNode[]) => () => {
  for (const source of sources) {
    try {
      source.stop();
    } catch {
      // already over
    }
  }
};

// ---- sounds of JingleScript: made once, off the page's thread where there is one

type Made = { seconds: number; channels?: [Float32Array, Float32Array]; buffer?: AudioBuffer; failed?: true; waiting: (() => void)[] };
const made = new WeakMap<Sound, Made>();
/** Told whenever a sound has been made (or could not be): a shell that shows how far the making is. */
export const watchers = new Set<() => void>();
let queue: Sound[] = [];
/** The one being made now: it is in no queue, and must not be put in one again. */
let making: Sound | null = null;

let worker: Worker | null | undefined;
let asked = 0;
const answers = new Map<number, (answer: { left?: Float32Array; right?: Float32Array; error?: string }) => void>();
/** The thread that makes the audio, or null where there cannot be one: the page then makes it itself, between pictures. */
function maker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./audio-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ id: number; left?: Float32Array; right?: Float32Array; error?: string }>) => {
      answers.get(event.data.id)?.(event.data);
      answers.delete(event.data.id);
    };
    worker.onerror = () => {
      // It could not be started (a page that forbids workers): what was asked of it is made here instead.
      worker = null;
      for (const [id, answer] of answers) {
        answers.delete(id);
        answer({ error: "retry" });
      }
    };
  } catch {
    worker = null;
  }
  return worker;
}

async function channelsOf(score: unknown): Promise<[Float32Array, Float32Array]> {
  const thread = maker();
  if (thread) {
    const answer = await new Promise<{ left?: Float32Array; right?: Float32Array; error?: string }>((resolve) => {
      answers.set(++asked, resolve);
      thread.postMessage({ id: asked, score });
    });
    if (answer.left && answer.right) return [answer.left, answer.right];
    if (answer.error !== "retry") throw new Error(answer.error);
  }
  return (await render(parseScore(score), { sampleRate: RATE })).audio;
}

function makeNext(): void {
  if (making) return;
  // One asked for twice over is still made once.
  let sound = queue.shift();
  while (sound && (made.get(sound)!.channels || made.get(sound)!.failed)) sound = queue.shift();
  if (!sound) return;
  const entry = made.get(sound)!;
  making = sound;
  channelsOf(scoreOf(sound))
    .then((channels) => (entry.channels = channels))
    .catch((error: unknown) => {
      entry.failed = true;
      console.warn(`MulmoGameScript: a sound could not be made — ${error instanceof Error ? error.message : String(error)}`);
    })
    .finally(() => {
      making = null;
      for (const told of entry.waiting.splice(0)) told();
      for (const told of [...watchers]) told();
      // A breath between two: where the page makes them itself, pictures are drawn in between.
      setTimeout(makeNext, 0);
    });
}

const secondsOf = (sound: Sound): number => {
  const score = scoreOf(sound);
  if (!score) return 0;
  try {
    // The score was checked when the game was loaded; its length is what it says, in seconds or in beats.
    const parsed = parseScore(score) as unknown as { tempo: number; length: { seconds?: number; beats?: number } };
    return parsed.length.seconds ?? ((parsed.length.beats ?? 0) * 60) / parsed.tempo;
  } catch {
    return 0;
  }
};

/**
 * Begins making the audio of a game's JingleScript sounds, the short ones first: what is heard first and most often.
 * It needs no sound card and no touch from the player, so by the first move most of it is ready.
 */
export function prepare(sounds: Game["sounds"]): void {
  const fresh = Object.values(sounds ?? {}).filter((sound) => scoreOf(sound) && !made.has(sound));
  for (const sound of fresh) made.set(sound, { seconds: secondsOf(sound), waiting: [] });
  queue = [...queue, ...fresh].sort((a, b) => made.get(a)!.seconds - made.get(b)!.seconds);
  makeNext();
}

/** How far the making of a game's JingleScript sounds is: how many there are, how many are ready, how many failed. */
export function madeOf(sounds: Game["sounds"]): { sounds: number; ready: number; failed: number } {
  const entries = Object.values(sounds ?? {}).flatMap((sound) => made.get(sound) ?? []);
  return { sounds: entries.length, ready: entries.filter((entry) => entry.channels).length, failed: entries.filter((entry) => entry.failed).length };
}

function playMade(sound: Sound & { gain?: number | undefined }, entry: Made, delay: number, how: How): AudioBufferSourceNode | null {
  if (!entry.channels) return null;
  const card = context();
  if (!entry.buffer) {
    entry.buffer = card.createBuffer(2, entry.channels[0].length, RATE);
    entry.buffer.getChannelData(0).set(entry.channels[0]);
    entry.buffer.getChannelData(1).set(entry.channels[1]);
  }
  const source = card.createBufferSource();
  source.buffer = entry.buffer;
  source.playbackRate.value = how.pitch ?? 1;
  source.loop = how.loop === true;
  const gain = card.createGain();
  gain.gain.value = MADE_LEVEL * (sound.gain ?? 1) * (how.gain ?? 1);
  source.connect(gain).connect(out(card));
  source.start(card.currentTime + delay);
  return source;
}

/**
 * Plays a sound `delay` seconds from now. A tone or a tune of notes sounds at once; a sound of JingleScript sounds
 * from the audio made of it — and, asked for before that is ready, as soon as it is (music whenever that is, anything
 * else only if it is not late by then).
 */
export function play(sound: Sound, delay = 0, how: How = {}): Playing {
  if ("tone" in sound || "notes" in sound) {
    const notes: Note[] = "tone" in sound ? [sound.tone] : sound.notes;
    const sources: AudioScheduledSourceNode[] = [];
    let at = 0;
    for (const note of notes) {
      if ("rest" in note) at += note.rest / 1000;
      else {
        sources.push(playTone(note, delay + at, how));
        at += note.ms / 1000;
      }
    }
    return { seconds: at, stop: stopAll(sources) };
  }
  if (!made.has(sound)) prepare({ now: sound });
  const entry = made.get(sound)!;
  const seconds = how.loop ? Infinity : entry.seconds / (how.pitch ?? 1);
  let source = playMade(sound, entry, delay, how);
  let stopped = false;
  if (!source && !entry.failed) {
    // Not made yet: it goes to the head of those waiting to be made, and sounds when it is.
    if (making !== sound) queue = [sound, ...queue.filter((other) => other !== sound)];
    const since = performance.now();
    entry.waiting.push(() => {
      const late = (performance.now() - since) / 1000;
      if (stopped || (!how.loop && late > delay + LATE)) return;
      source = playMade(sound, entry, Math.max(0, delay - late), how);
    });
    makeNext();
  }
  return {
    seconds,
    stop: () => {
      stopped = true;
      if (source) stopAll([source])();
    },
  };
}

/** How loud a voice is beside the full reach of the sound card. */
const VOICE_LEVEL = 0.9;
/**
 * Plays samples made elsewhere (a voice), through the same gate as every sound; returns what stops it. `ended` is
 * called when they have sounded, to their end or because they were stopped.
 */
export function playSamples(samples: Float32Array, rate: number, gain = 1, ended?: () => void): () => void {
  const card = context();
  if (card.state === "suspended") void card.resume();
  const buffer = card.createBuffer(1, samples.length, rate);
  buffer.getChannelData(0).set(samples);
  const source = card.createBufferSource();
  source.buffer = buffer;
  const level = card.createGain();
  level.gain.value = VOICE_LEVEL * gain;
  source.connect(level).connect(out(card));
  if (ended) source.onended = ended;
  source.start();
  return stopAll([source]);
}
