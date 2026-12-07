// The voices of a game: who speaks with which, and the check of what they say. A line of `say` or `ask` may carry
// `yomi` — its words written as YomiScript, the pronunciation an AI decides from the context — and a browser makes
// speech of it (src/speech.ts). Nothing here makes a sound: this is the part every loader runs, in Node as in a
// browser, and all it needs of YomiScript is its parser.
import { parse } from "@yomiscript/core";
import type { Game, Voice } from "./schema.ts";
import type { Problem } from "./types.ts";

/**
 * The characters a game can cast, each a voice in Japanese and in English alike (the presets of @yomiscript/kokoro,
 * written out here so that loading a game needs nothing of the synthesizer; tests/voice.test.ts holds the two together).
 */
export const VOICE_PRESETS = [
  "narrator",
  "storyteller",
  "heroine",
  "gentle",
  "cool_woman",
  "boy",
  "hero",
  "youth",
  "detective",
  "elder",
  "villain",
  "mascot",
] as const;
export type VoicePreset = (typeof VOICE_PRESETS)[number];

/** The voice of a line nobody claims. */
export const DEFAULT_VOICE: VoicePreset = "narrator";
/** A game casts at most this many voices, and a line's YomiScript is at most this long. */
export const MOST_VOICES = 16;
export const MOST_YOMI = 1500;
/** One of the synthesizer's own voices, or two of them mixed: names of files it has, and never a path. */
export const RAW_VOICE = /^[a-z]{2}_[a-z]+(\+[a-z]{2}_[a-z]+@0\.\d{1,3})?$/;

const isPreset = (name: string): name is VoicePreset => (VOICE_PRESETS as readonly string[]).includes(name);

/** What the synthesizer is asked for, and how loud: from a name a line gives (one of the game's `voices`, or a preset). */
export function voiceOf(game: Game, name: string | undefined): { voice: string; gain: number } {
  const cast: Voice | undefined = name === undefined ? undefined : game.voices?.[name];
  if (typeof cast === "string") return { voice: cast, gain: 1 };
  if (cast) return { voice: cast.preset ?? (cast.kokoro && RAW_VOICE.test(cast.kokoro) ? cast.kokoro : DEFAULT_VOICE), gain: cast.gain ?? 1 };
  return { voice: name !== undefined && isPreset(name) ? name : DEFAULT_VOICE, gain: 1 };
}

/** The languages the voices speak, by the first part of a line's tag (`ja`, `en-US`, `en-GB`). */
export const SPOKEN = ["ja", "en"] as const;

const squeezed = (text: string) => text.replace(/\s+/g, "");

/**
 * Why a line's YomiScript cannot be spoken, or null when it can. With `text` — the words the line shows, where they
 * are written out — what the YomiScript says it reads (its <t:…>) must be those words: a voice says what is shown.
 */
export function yomiProblem(yomi: string, text?: string): string | null {
  if (yomi.length > MOST_YOMI) return `a line's 'yomi' is at most ${MOST_YOMI} characters; this one has ${yomi.length} — say it in two messages`;
  try {
    const said = parse(yomi);
    const strange = said.sections.map((section) => section.lang).find((lang) => !(SPOKEN as readonly string[]).includes(lang.toLowerCase().split("-")[0]!));
    if (strange !== undefined) return `the voices speak ${SPOKEN.join(" and ")} (ja, en-US, en-GB); this line is tagged '${strange}'`;
    if (text !== undefined && said.texts.length === 0)
      return `a line's 'yomi' says which of its words each sound reads: follow each word's IPA with <t:…>, which joined give the 'text' (${JSON.stringify(text)})`;
    if (text !== undefined && squeezed(said.texts.join("")) !== squeezed(text))
      return `the <t:…> of a line, joined, must give its 'text' exactly — they give ${JSON.stringify(said.texts.join(""))} for the text ${JSON.stringify(text)}`;
    return null;
  } catch (error) {
    return `not YomiScript — ${error instanceof Error ? error.message : String(error)}. A line is written \`ja /… ↘/\` or \`en-US /… ↗/\`: IPA, each word followed by the text it reads in <t:…>`;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

type Written = { path: string; yomi: string; voice?: unknown; text?: unknown; who?: unknown; name?: unknown };
/** Every `yomi` written anywhere in a document — in a rule, a procedure, the story kept in `data`, a level's people — with where it is. */
function written(game: unknown): Written[] {
  const found: Written[] = [];
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) return value.forEach((item, i) => walk(item, `${path}.${i}`));
    if (!isRecord(value)) return;
    // An empty one is a line nobody speaks (a default to be written over).
    if (typeof value.yomi === "string" && value.yomi !== "")
      found.push({ path: `${path}.yomi`, yomi: value.yomi, voice: value.voice, text: value.text, who: value.who, name: value.name });
    for (const [key, inner] of Object.entries(value)) walk(inner, path ? `${path}.${key}` : key);
  };
  walk(game, "");
  return found;
}

/** Whether anything in the game is spoken: the shell then offers a voice, and a way to turn it off. */
export function speaks(game: Game): boolean {
  return written(game).length > 0;
}

/** What is wrong with a game's voices and with the YomiScript written in it: checked when the game is loaded. */
export function voiceProblems(game: Game): Problem[] {
  const problems: Problem[] = [];
  const cast = Object.keys(game.voices ?? {});
  if (cast.length > MOST_VOICES) problems.push({ path: "voices", message: `a game casts at most ${MOST_VOICES} voices; this one has ${cast.length}` });
  for (const { path, yomi, voice, text } of written(game)) {
    // A line with a value in it ({hero.name}) is only whole once the game plays: it is checked then, by its length.
    if (!yomi.includes("{")) {
      const problem = yomiProblem(yomi, typeof text === "string" && !text.includes("{") ? text : undefined);
      if (problem) problems.push({ path, message: problem });
    }
    if (typeof voice === "string" && !voice.includes("{") && !cast.includes(voice) && !isPreset(voice))
      problems.push({
        path: path.replace(/yomi$/, "voice"),
        message: `unknown voice '${voice}' — voices of this game: ${cast.join(", ") || "none declared"}; presets: ${VOICE_PRESETS.join(", ")}`,
      });
  }
  return problems;
}

/**
 * The lines a game will say that are written out whole, in the order they are written, each with the voice it will
 * most likely be said in: what a shell makes speech of ahead of time, so that a line is heard the moment it is shown.
 * The voice is a guess where the script works it out as it plays — the `voice` beside the line, else its `who` or
 * `name` when the game casts a voice by that name, else `unclaimed` (the voice lines without a speaker have had so
 * far). A wrong guess costs a line made twice, nothing more.
 */
export function linesAhead(game: Game, documents: unknown[], unclaimed: string | undefined): { yomi: string; voice: string; gain: number }[] {
  const literal = (value: unknown): string | undefined => (typeof value === "string" && value !== "" && !value.includes("{") ? value : undefined);
  const cast = (name: string | undefined) => (name !== undefined && (game.voices?.[name] !== undefined || isPreset(name)) ? name : undefined);
  return documents
    .flatMap(written)
    .filter((line) => !line.yomi.includes("{") && yomiProblem(line.yomi) === null)
    .map((line) => ({ yomi: line.yomi, ...voiceOf(game, cast(literal(line.voice)) ?? cast(literal(line.who)) ?? cast(literal(line.name)) ?? unclaimed) }));
}
