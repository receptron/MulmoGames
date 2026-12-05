// Judging a game somebody wrote: the measure behind `yarn eval`.
import { describe, expect, test } from "vitest";
import { judge } from "../src/index.ts";
import { candidateIn, summary, type Result } from "../scripts/eval.ts";
import { gameDoc, gameIds, levelDocs } from "./helpers.ts";

const walk = {
  format: "mulmogamescript/0",
  id: "walk",
  title: "Walk",
  kits: ["grid"],
  controls: { dpad: true },
  state: { steps: 0 },
  archetypes: {
    hero: { components: { solid: true }, view: { shape: "circle", color: "#ffffff" } },
    door: { view: { shape: "square", color: "#00ff00" } },
  },
  legend: { ".": [], "@": "hero", D: "door" },
  rules: [{ on: "input.move", do: [{ "grid.step": { entity: "'hero'", dir: "event.dir" } }, { set: { steps: "steps + 1" } }] }],
  outcomes: [{ result: "win", when: "any('hero', h => on(h, 'door'))", message: "Out." }],
};
const room = { format: "mulmogamescript-level/0", game: "walk", title: "Room", map: ["@..", "..D"] };

describe("judging a game", () => {
  test("one that loads, plays and can be won passes", () => {
    expect(judge(walk, [room])).toMatchObject({ loads: true, levels: 1, won: true, passed: true, problems: [] });
  });

  test("what is wrong with the document comes back with its place and what is allowed", () => {
    const verdict = judge({ ...walk, rules: [{ on: "input.move", do: [{ "grid.stepp": { entity: "'hero'" } }, { set: { stepz: "steps + 1" } }] }] }, [room]);
    expect(verdict).toMatchObject({ loads: false, passed: false });
    expect(verdict.problems.join("\n")).toMatch(/game: rules\.0\.do\.0.*unknown action 'grid\.stepp'.*known actions/);
  });

  test("a level that does not load is named by its number", () => {
    const verdict = judge(walk, [room, { ...room, map: ["@?"] }]);
    expect(verdict).toMatchObject({ loads: true, levels: 1, passed: false });
    expect(verdict.problems[0]).toMatch(/^levels\[1\]: /);
    expect(judge(walk, []).problems).toEqual(["levels: a game needs at least one level"]);
  });

  test("a rule that fails while it is played is found by trying inputs", () => {
    const verdict = judge({ ...walk, rules: [{ on: "input.move", do: [{ set: { steps: "pow(2, 0.5)" } }] }] }, [room]);
    expect(verdict.loads).toBe(true);
    expect(verdict.passed).toBe(false);
    expect(verdict.problems[0]).toMatch(/^levels\[0\]: after \{"type":"input\.move"/);
  });

  test("a button whose condition fails is a problem to mend, not a crash", () => {
    const verdict = judge({ ...walk, controls: { dpad: true, buttons: { go: { label: "Go", keys: ["g"], when: "pow(2, 0.5)" } } } }, [room]);
    expect(verdict).toMatchObject({ loads: true, passed: false });
    expect(verdict.problems[0]).toMatch(/^levels\[0\]: the controls could not be worked out/);
  });

  test("a game whose rules never answer the controls does not pass", () => {
    const verdict = judge({ ...walk, rules: [{ on: "input.move", when: "false", do: [{ set: { steps: "1" } }] }] }, [room]);
    expect(verdict.problems).toEqual([expect.stringMatching(/no input changed anything/)]);
  });

  test("it gives the same verdict each time", () => {
    expect(judge(walk, [room])).toEqual(judge(walk, [room]));
  });

  test.each(gameIds)("the bundled game %s passes", (id) => {
    expect(judge(gameDoc(id), levelDocs(id).slice(0, 2), { steps: 60, maxStates: 0 }).problems).toEqual([]);
  });
});

describe("reading a model's reply", () => {
  test("the JSON object is found inside a fence or a sentence, and anything else is said plainly", () => {
    expect(candidateIn('Here it is:\n```json\n{ "game": { "id": "x" }, "levels": [{}] }\n```')).toEqual({ game: { id: "x" }, levels: [{}] });
    expect(candidateIn("I cannot.")).toMatch(/no JSON object/);
    expect(candidateIn('{ "game": 1 }')).toMatch(/expected \{ "game"/);
    expect(candidateIn('{ "game": { ')).toMatch(/no JSON object|does not parse/);
  });

  test("the numbers of a run", () => {
    const round = (passed: boolean) => ({ verdict: { ...judge(walk, [room]), passed }, inputTokens: 0, outputTokens: 0, cachedTokens: 0, stop: "end_turn" });
    const results: Result[] = [
      { id: "a", rounds: [round(true)], firstPass: true, passed: true },
      { id: "b", rounds: [round(false), round(false), round(true)], firstPass: false, passed: true },
      { id: "c", rounds: [round(false)], firstPass: false, passed: false },
    ];
    expect(summary(results)).toEqual({ games: 3, firstPass: 1, passed: 2, meanRounds: 2 });
  });
});
