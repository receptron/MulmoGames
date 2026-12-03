import { expect, test } from "vitest";
import { evaluate, parse, type Host } from "../src/expr.ts";

const host: Host = {
  lookup: (name) => ({ score: 10, cell: { x: 2, y: 3 }, list: [5, 6] })[name],
  call: (fn, args) => (fn === "double" ? (evaluate(args[0]!, host) as number) * 2 : null),
};
const run = (src: string) => evaluate(parse(src), host);

test("arithmetic, precedence and comparison", () => {
  expect(run("1 + 2 * 3")).toBe(7);
  expect(run("(1 + 2) * 3")).toBe(9);
  expect(run("score - 4 >= 6 && !false")).toBe(true);
  expect(run("score > 20 ? 'high' : 'low'")).toBe("low");
  expect(run("-score + 10 % 4")).toBe(-8);
});

test("names, members, indexes, calls and text", () => {
  expect(run("cell.x + cell.y")).toBe(5);
  expect(run("list[1]")).toBe(6);
  expect(run("double(score) + 1")).toBe(21);
  expect(run("score + ' / ' + 20")).toBe("10 / 20");
  expect(run("cell == cell")).toBe(true);
});

test("errors say where and why", () => {
  expect(() => parse("score = 3")).toThrow(/use == to compare/);
  expect(() => parse("(1 + 2")).toThrow(/expected '\)'/);
  expect(() => parse("'open")).toThrow(/unterminated string/);
  expect(() => run("score + cell")).toThrow(/needs numbers/);
});
