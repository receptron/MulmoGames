// The board of the day: which day it is, its number, and the seed everyone's play of it begins from. Arithmetic on
// a count of milliseconds and on dates as text — no clock is read here: the shell says what time it is.

const DAY = 86_400_000;

/** Days since 1970-01-01 of a date of the calendar (Gregorian, any year). */
function daysOf(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Days since 1970-01-01 of a date written `2026-12-06`; null if it is not one. */
export function dayCount(date: string): number | null {
  const parts = DATE.exec(date);
  if (!parts) return null;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return daysOf(year, month, day);
}

/** The date in UTC at a moment given in milliseconds since 1970, written `2026-12-06`. */
export function dayOf(ms: number): string {
  // From a count of days back to a date: the same calendar arithmetic, the other way.
  const z = Math.floor(ms / DAY) + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const m = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * m + 2) / 5) + 1;
  const month = m < 10 ? m + 3 : m - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}`;
}

/** Which board of the day a date is, counted from 1 on the day of `epoch`; null before it or for a date that is none. */
export function dayNumber(epoch: string, date: string): number | null {
  const [from, at] = [dayCount(epoch), dayCount(date)];
  return from === null || at === null || at < from ? null : at - from + 1;
}

/** The seed of a game's board of a day: from the game's id and the date alone, so every player and a server agree. */
export function dailySeed(gameId: string, date: string): number {
  const text = `${gameId}:${date}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return (hash ^ (hash >>> 15)) | 0;
}

/**
 * Which of a game's levels (counted from 0) is the board of a day: the one level dealt anew every day, or with
 * `levels: "each"` every level in its turn from the day of `epoch`, and round again.
 */
export function dailyLevel(daily: { level: number; levels?: "each"; epoch: string }, count: number, date: string): number {
  if (daily.levels !== "each" || count < 1) return daily.level;
  const [from, at] = [dayCount(daily.epoch), dayCount(date)];
  if (from === null || at === null) return 0;
  return (((at - from) % count) + count) % count;
}
