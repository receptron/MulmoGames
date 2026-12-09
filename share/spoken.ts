// What is wrong with how a work's lines are to be said, that loading it cannot find: the pronunciation an assistant
// wrote (YomiScript: `en-US /ˈlæst<t:last> …/`) parses and matches its text, and is still said wrongly.
//
// The one thing looked for is English stress. An assistant that puts the stress mark `ˈ` at the head of every word
// writes "today" as ˈtədeɪ and "again" as ˈəɡɛn, and the voice says exactly that. A stressed syllable of English never
// has the weak vowel (ə, ɚ), so a mark before one is wrong whatever the word — and found without a dictionary.
//
// Checked where a work is made (the MCP server's check_game and play_game), never where one is played: a work already
// shared with such lines is still played, said as it was written.

const ENGLISH = /^en-(?:US|GB) \//;
const WORD = /([^\s<>/]+)<t:\s*([^>]*)>/g;
const VOWELS = "aeiouæɑɒɔəɛɜɝɚɪʊʌ";
const WEAK = "əɚ";
/** How many are named: the rest are counted, since one mended is the way all of them are mended. */
const NAMED = 8;

type Found = { at: string; word: string; written: string };
/** A mark inside a word with no `.` before it: the voice moves a mark to its vowel only at the head of a syllable. */
const UNDIVIDED = /[^.ˈˌ][ˈˌ]/;

/** The vowel of the syllable a stress mark stands before: the first one after it, before the next mark. */
function stressed(written: string): string {
  const after = written.slice(written.indexOf("ˈ") + 1);
  const letters = [...after];
  for (const [index, letter] of letters.entries()) {
    if (letter === "ˈ" || letter === "ˌ") return "";
    // (əʊ is a whole vowel of British English, and stressed in go, home, know: not the weak one.)
    if (VOWELS.includes(letter)) return letter === "ə" && letters[index + 1] === "ʊ" ? "əʊ" : letter;
  }
  return "";
}

function look(value: unknown, at: string, weak: Found[], undivided: Found[]): void {
  if (typeof value === "string") {
    if (!ENGLISH.test(value)) return;
    for (const [, written = "", said = ""] of value.matchAll(WORD)) {
      const word = said.trim().replace(/[.,!?;:"]+$/, "");
      if (written.includes("ˈ") && WEAK.includes(stressed(written) || " ")) weak.push({ at, word, written });
      else if (UNDIVIDED.test(written)) undivided.push({ at, word, written });
    }
    return;
  }
  if (Array.isArray(value)) return value.forEach((item, index) => look(item, `${at}[${index}]`, weak, undivided));
  if (typeof value === "object" && value !== null) for (const [key, item] of Object.entries(value)) look(item, at ? `${at}.${key}` : key, weak, undivided);
}

const HOW =
  "ˈ goes at the head of the syllable that is stressed, wherever in the word that is, with a `.` before it inside a word — never at the head of every word: today tə.ˈdeɪ, again ə.ˈɡɛn, about ə.ˈbaʊt, before bɪ.ˈfɔɹ, remember ɹɪ.ˈmɛm.bɚ, together tə.ˈɡɛ.ðɚ, without wɪ.ˈðaʊt, apologize ə.ˈpɑ.lə.ˌdʒaɪz";
function told(found: Found[]): string {
  const words = [...new Map(found.map((one) => [one.written, one])).values()];
  const named = words.slice(0, NAMED).map((one) => `${one.at}: "${one.word}" is written ${one.written}`);
  return `${named.join("; ")}${words.length > NAMED ? `; and ${words.length - NAMED} more words` : ""}`;
}

/** English lines whose stress is on a weak vowel, or stands inside a word undivided: where, what was written, and how it is written. */
export function spokenProblems(game: unknown, levels: unknown): string[] {
  const weak: Found[] = [];
  const undivided: Found[] = [];
  look(game, "", weak, undivided);
  look(levels, "levels", weak, undivided);
  return [
    ...(weak.length > 0
      ? [
          `${told(weak)} — the stress mark ˈ stands before a weak vowel (ə, ɚ), which English never stresses, so the voice says the word wrongly (${weak.length} places). ${HOW}. A stressed "uh" is ʌ (sometimes ˈsʌm.taɪmz) and a stressed "er" is ɝ (work ˈwɝk). Go through every English \`yomi\` again, not only the words named, and put each ˈ where the word is stressed.`,
        ]
      : []),
    ...(undivided.length > 0
      ? [
          `${told(undivided)} — a stress mark inside a word has no \`.\` before it (${undivided.length} places): the voice takes a mark only at the head of a syllable, and syllables are divided by \`.\`. ${HOW}.`,
        ]
      : []),
  ];
}
