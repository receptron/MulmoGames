// How lines are to be said, checked where a work is made: English stress written before a weak vowel.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { MAKERS } from "../share/mcp.ts";
import { TEMPLATE, novelGuide } from "../share/novel.ts";
import { RPG_TEMPLATE } from "../share/rpg.ts";
import { spokenProblems } from "../share/spoken.ts";

const line = (yomi: string) => ({ data: { story: { one: { lines: [{ text: "…", yomi }] } } } });

describe("English stress", () => {
  test("a mark before a weak vowel is found, with where it is and how stress is written", () => {
    const problems = spokenProblems(line("en-US /aɪ<t:I> wɑz<t: was> ˈəloʊn<t: alone> ˈtədeɪ<t: today.> ↘/"), []);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('data.story.one.lines[0].yomi: "alone" is written ˈəloʊn');
    expect(problems[0]).toContain('"today" is written ˈtədeɪ');
    expect(problems[0]).toContain("tə.ˈdeɪ");
    expect(problems[0]).toContain("(2 places)");
    // A stressed "er" written with the weak one, and a stressed "uh" written as a schwa.
    expect(spokenProblems(line("en-US /ˈɚaʊnd<t:around> ˈsəmtaɪmz<t: sometimes> ↘/"), [])).toHaveLength(1);
    // In a level too.
    expect(spokenProblems({}, [{ things: [{ yomi: "en-GB /ˈəɡɛn<t:again> ↘/" }] }])[0]).toContain("levels[0].things[0].yomi");
  });

  test("stress where the word is stressed is let be, whatever comes before or after it", () => {
    const right =
      "en-US /tə.ˈdeɪ<t:Today> aɪ<t: I> ɹɪ.ˈmɛm.bɚ<t: remember> ðə<t: the> ˈlɛ.ɾɚ<t: letter> ənd<t: and> ˌdɪs.kə.ˈnɛk.tɪd<t: disconnected> ɪt<t: it.> ↘/";
    expect(spokenProblems(line(right), [])).toEqual([]);
    // The stressed əʊ of British English is a whole vowel, not the weak one.
    expect(spokenProblems(line("en-GB /ˈɡəʊ<t:Go> ˈhəʊm<t: home> ə.ˈləʊn<t: alone.> ↘/"), [])).toEqual([]);
    // Japanese is not English: nothing of it is looked at.
    expect(spokenProblems(line("ja /ˈəɡɛn<t:あげん> ↘/"), [])).toEqual([]);
  });

  test("a mark inside a word needs its syllable divided off: the voice takes a mark only at a syllable's head", () => {
    const [problem, ...more] = spokenProblems(line("en-US /təˈdeɪ<t:Today> aɪ<t: I> ɹɪˈmɛmbɚ<t: remember.> ↘/"), []);
    expect(more).toEqual([]);
    expect(problem).toContain('"Today" is written təˈdeɪ');
    expect(problem).toContain("no `.` before it (2 places)");
    expect(problem).toContain("tə.ˈdeɪ");
  });

  test("many wrong words are named a few at a time and counted", () => {
    const words = ["about", "again", "alone", "ago", "alive", "alert", "alarm", "affair", "around", "until"];
    const yomi = `en-US /${words.map((word, index) => `ˈə${"bɡlmnptfdk"[index]}i<t: ${word}>`).join(" ")} ↘/`;
    const [problem] = spokenProblems(line(yomi), []);
    expect(problem).toContain("and 2 more words");
    expect(problem).toContain("(10 places)");
  });

  test("the works given to be copied, and every game here, are written rightly", () => {
    expect(spokenProblems(TEMPLATE.game, TEMPLATE.levels)).toEqual([]);
    expect(spokenProblems(RPG_TEMPLATE.game, RPG_TEMPLATE.levels)).toEqual([]);
    for (const id of readdirSync("games")) {
      const game = JSON.parse(readFileSync(`games/${id}/game.json`, "utf8"));
      const levels = readdirSync(`games/${id}/levels`).map((file) => JSON.parse(readFileSync(`games/${id}/levels/${file}`, "utf8")));
      expect(spokenProblems(game, levels), id).toEqual([]);
    }
  });

  test("every maker's guide says how English stress is written", () => {
    const whole = readFileSync("docs/AUTHORING.md", "utf8");
    expect(novelGuide(whole)).toContain("English stress is said exactly as written");
    for (const maker of MAKERS) expect(maker.guide(whole), maker.path).toContain("English stress is said exactly as written");
  });
});
