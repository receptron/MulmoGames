// Pictures a script draws: a sheet of shapes in place of an image file. What they look like no test here can say (the
// browser tests draw them); these hold that the document is checked, and bounded, when the game is loaded.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { loadGame, MOST_DRAWN_IN_ALL } from "../src/engine.ts";
import { MulmoGameScriptError } from "../src/types.ts";

const story = () => JSON.parse(readFileSync(join(import.meta.dirname, "..", "games", "foghorn-night", "game.json"), "utf8"));
const sky = { rect: [0, 0, 100, 56.25], fill: { from: [0, 0], to: [0, 56], colors: ["#0b1026", "#3d5a80"] } };
const face = [
  { ellipse: [50, 42, 24, 28], fill: "#f1c9a5" },
  { path: "M42 56 Q50 62 58 56", stroke: "#7a2e2e", width: 2 },
];
const drawn = (scenes: unknown[][] = Array.from({ length: 6 }, () => [sky]), cell: number | [number, number] = [640, 360]) => {
  const game = story();
  game.assets = { sheets: { scenes: { cell, draw: scenes }, faces: { cell: 256, draw: [face, face, face, face] } } };
  return game;
};
const problemsOf = (doc: unknown): string[] => {
  try {
    loadGame(doc);
    return [];
  } catch (error) {
    if (!(error instanceof MulmoGameScriptError)) throw error;
    return error.problems.map((problem) => `${problem.path}: ${problem.message}`);
  }
};

describe("pictures a script draws", () => {
  test("a story's scenes and faces drawn as shapes load in place of its image files", () => {
    expect(problemsOf(drawn())).toEqual([]);
  });

  test("every kind of shape, shaded, outlined and turned", () => {
    const all = [
      sky,
      { rect: [10, 10, 20, 8], round: 2, fill: "#ffffff", turn: -6 },
      { circle: [78, 12, 6], fill: { around: [78, 12], radius: 6, colors: ["#fff8d6", "#f2d98a"] }, opacity: 0.5 },
      { ellipse: [50, 30, 10, 4], stroke: "#000000", width: 1 },
      { polygon: [22, 36, 24, 14, 30, 14, 32, 36], fill: "#e8e2d0" },
      { line: [0, 49, 40, 47, 100, 49], stroke: "#5f8fb8", width: 0.5 },
      { path: "M0 44 Q 25 40 50 44 T 100 44 V 56.25 H 0 Z", fill: "#16324f" },
      { text: "✦", at: [20, 8], size: 3, fill: "#ffffff", bold: true, align: "left", turn: 20, about: [20, 8] },
    ];
    expect(problemsOf(drawn([all, all, all, all, all, all]))).toEqual([]);
  });

  test("a shape that is two things, or none, is told what a shape is", () => {
    const told = problemsOf(drawn([[{ rect: [0, 0, 10, 10], circle: [5, 5, 5] }], [{ fill: "#ffffff" }], [sky], [sky], [sky], [sky]])).join("\n");
    expect(told).toMatch(/exactly one of rect, circle, ellipse, polygon, line, path, text — this one has rect and circle/);
    expect(told).toMatch(/assets\.sheets\.scenes\.draw\.1\.0/);
  });

  test("a path is only path data: nothing else can be written into it", () => {
    const told = problemsOf(drawn([[{ path: "M0 0 L10 10; url(https://elsewhere.test)" }], [sky], [sky], [sky], [sky], [sky]])).join("\n");
    expect(told).toMatch(/a path is SVG path data/);
  });

  test("a text without a place, points that are not pairs, a colour that is not one", () => {
    const told = problemsOf(drawn([[{ text: "hello" }, { line: [0, 0, 10] }, { circle: [5, 5, 5], fill: "red" }], [sky], [sky], [sky], [sky], [sky]])).join(
      "\n",
    );
    expect(told).toMatch(/a text needs `at`/);
    expect(told).toMatch(/draw\.0\.1/);
    expect(told).toMatch(/draw\.0\.2/);
  });

  test("a frame the sheet does not draw is refused when the game is loaded", () => {
    expect(problemsOf(drawn([[sky], [sky]])).join("\n")).toMatch(/frame 2 is not drawn: sheet 'scenes' draws 2 \(frames 0 to 1\)/);
  });

  test("what is drawn is bounded: the cells' picture across, and the shapes in all", () => {
    const wide = Array.from({ length: 30 }, () => [sky]);
    expect(problemsOf(drawn(wide, [1024, 576])).join("\n")).toMatch(/over 4096 pixels across/);
    const busy = Array.from({ length: 30 }, () => Array.from({ length: 200 }, () => sky));
    expect(busy.length * 200).toBeGreaterThan(MOST_DRAWN_IN_ALL);
    expect(problemsOf(drawn(busy, 64)).join("\n")).toMatch(/shapes are drawn in all: at most 4000/);
    // Many sheets, each within its own bound and drawing nothing, are still painted: together they are bounded.
    const many = drawn();
    for (let at = 0; at < 100; at++) many.assets.sheets[`spare${at}`] = { cell: 1024, draw: Array.from({ length: 16 }, () => []) };
    expect(problemsOf(many).join("\n")).toMatch(/pixels in all: at most 16777216/);
  });

  test("a radius or a size below nothing is refused: a canvas would not draw it", () => {
    const told = problemsOf(drawn([[{ circle: [0, 0, -1] }, { ellipse: [0, 0, 5, -2] }, { rect: [0, 0, -4, 4] }], [sky], [sky], [sky], [sky], [sky]])).join(
      "\n",
    );
    for (const at of [0, 1, 2]) expect(told).toContain(`assets.sheets.scenes.draw.0.${at}`);
  });
});
