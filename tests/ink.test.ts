// The arithmetic by which the shell tells whether its own words can be read on a game's ground.
import { expect, test } from "vitest";
import { contrastOf, lightOf } from "../src/render/ink.ts";

test("how light a colour is, and how well one is read on another", () => {
  expect(lightOf("#000000")).toBe(0);
  expect(lightOf("#ffffff")).toBeCloseTo(1, 6);
  expect(lightOf("#fff")).toBeCloseTo(1, 6);
  expect(lightOf("#7F7f7f")).toBeCloseTo(0.212, 2);
  // Anything that is not a colour written in hex is not judged.
  for (const other of ["", "red", "#12", "#12345", "rgb(0,0,0)", "#gggggg"]) expect(lightOf(other)).toBeNull();
  expect(contrastOf(1, 0)).toBe(21);
  expect(contrastOf(0, 1)).toBe(21);
  expect(contrastOf(0.3, 0.3)).toBe(1);
  // Pale words on a pale page, as an assistant wrote a novel: not to be read. The shell's dark ink there is.
  const page = lightOf("#f4e8db")!;
  expect(contrastOf(page, lightOf("#fff4e7")!)).toBeLessThan(3);
  expect(contrastOf(page, lightOf("#1f2335")!)).toBeGreaterThan(7);
  // The shell's ordinary words on its ordinary ground are.
  expect(contrastOf(lightOf("#16161e")!, lightOf("#c0caf5")!)).toBeGreaterThan(7);
});
