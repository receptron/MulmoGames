// A play written down to be sent: its inputs in order, a run of the same input written once with how many times
// (a held direction is the same tick a hundred times over). Only arithmetic on plain data; no clock, no page.
import type { GameEvent } from "./types.ts";

/** One input, or one input and how many times in a row it was given. */
export type Packed = (GameEvent | [GameEvent, number])[];

/** Writes a log shorter: every run of one input becomes `[input, times]`. */
export function pack(log: GameEvent[]): Packed {
  const packed: Packed = [];
  let last = "";
  let times = 0;
  const close = (input: GameEvent | undefined) => {
    if (input !== undefined && times > 1) packed[packed.length - 1] = [input, times];
  };
  let before: GameEvent | undefined;
  for (const input of log) {
    const written = JSON.stringify(input);
    if (written === last) times++;
    else {
      close(before);
      packed.push(input);
      last = written;
      times = 1;
    }
    before = input;
  }
  close(before);
  return packed;
}

const isInput = (value: unknown): value is GameEvent =>
  typeof value === "object" && value !== null && !Array.isArray(value) && typeof (value as { type?: unknown }).type === "string";

/** The log a packed one stands for, or what is wrong with it (a text). Never more than `most` inputs. */
export function unpack(packed: unknown, most: number): GameEvent[] | string {
  if (!Array.isArray(packed)) return "the log is a list of inputs";
  const log: GameEvent[] = [];
  for (const entry of packed as unknown[]) {
    const [input, times] = Array.isArray(entry) ? (entry as unknown[]) : [entry, 1];
    if (!isInput(input)) return 'an input is { "type": … }, or [input, times]';
    if (typeof times !== "number" || !Number.isInteger(times) || times < 1) return "how many times an input was given is a whole number, 1 or more";
    if (log.length + times > most) return `a play is at most ${most} inputs`;
    for (let i = 0; i < times; i++) log.push(input);
  }
  return log;
}
