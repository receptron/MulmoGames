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

/** The vowel of the syllable a stress mark stands before: the first one after it, before the next mark. */
function stressed(written: string): string {
  const after = written.slice(written.indexOf("ˈ") + 1);
  for (const letter of after) {
    if (letter === "ˈ" || letter === "ˌ") return "";
    if (VOWELS.includes(letter)) return letter;
  }
  return "";
}

function look(value: unknown, at: string, found: Found[]): void {
  if (typeof value === "string") {
    if (!ENGLISH.test(value)) return;
    for (const [, written = "", word = ""] of value.matchAll(WORD))
      if (written.includes("ˈ") && WEAK.includes(stressed(written) || " ")) found.push({ at, word: word.trim().replace(/[.,!?;:"]+$/, ""), written });
    return;
  }
  if (Array.isArray(value)) return value.forEach((item, index) => look(item, `${at}[${index}]`, found));
  if (typeof value === "object" && value !== null) for (const [key, item] of Object.entries(value)) look(item, at ? `${at}.${key}` : key, found);
}

/** English lines whose stress is on a weak vowel: where each is, what was written, and how stress is written. */
export function spokenProblems(game: unknown, levels: unknown): string[] {
  const found: Found[] = [];
  look(game, "", found);
  look(levels, "levels", found);
  if (found.length === 0) return [];
  const words = [...new Map(found.map((one) => [one.written, one])).values()];
  const named = words.slice(0, NAMED).map((one) => `${one.at}: "${one.word}" is written ${one.written}`);
  return [
    `${named.join("; ")}${words.length > NAMED ? `; and ${words.length - NAMED} more words` : ""} — the stress mark ˈ stands before a weak vowel (ə, ɚ), which English never stresses, so the voice says the word wrongly (${found.length} places). ˈ goes before the syllable that is stressed, wherever in the word that is, not at the head of every word: today təˈdeɪ, again əˈɡɛn, about əˈbaʊt, before bɪˈfɔɹ, remember ɹɪˈmɛmbɚ, together təˈɡɛðɚ, without wɪˈðaʊt, apologize əˈpɑləˌdʒaɪz. A stressed "uh" is ʌ (sometimes ˈsʌmtaɪmz) and a stressed "er" is ɝ (work wɝk). Go through every English \`yomi\` again, not only the words named, and put each ˈ where the word is stressed.`,
  ];
}
