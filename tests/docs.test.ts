// The schemas and the authoring guide under docs/ are written from the code. They are what a model is given
// to write a game from, so they must not fall behind: this fails until `yarn docs` has been run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { actions, functions } from "../src/registry.ts";
import "../src/engine.ts";
import { ACTIONS, build, FUNCTIONS } from "../scripts/make-docs.ts";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8").replaceAll("\r\n", "\n");

describe("the documents written from the code", () => {
  const built = build();

  test.each(Object.keys(built))("%s is what the code says now (run `yarn docs`)", (path) => {
    expect(read(path)).toBe(built[path]);
  });

  test("every function and action a script can use is described, and nothing else is", () => {
    expect(Object.keys(FUNCTIONS).sort()).toEqual([...functions.keys()].sort());
    expect(Object.keys(ACTIONS).sort()).toEqual([...actions.keys()].sort());
  });

  test("the schema of a game names every action, and where expressions go", () => {
    const schema = JSON.parse(built["docs/game.schema.json"]!);
    const named = schema.$defs.action.oneOf.map((entry: { required: string[] }) => entry.required[0]).sort();
    expect(named).toEqual([...actions.keys()].sort());
    expect(schema.properties.rules.items.properties.do.items).toEqual({ $ref: "#/$defs/action" });
    expect(schema.properties.kits.items.enum).toEqual(["grid", "platform", "physics"]);
    // What the loader accepts, the schema accepts: a literal for an expression, and the short form of an entity's text.
    const view = schema.properties.archetypes.additionalProperties.properties.view.properties;
    expect(view.angle.type).toEqual(["string", "number", "boolean"]);
    expect(view.text.anyOf.map((option: { type: unknown }) => option.type)).toEqual([["string", "number", "boolean"], "object"]);
    expect(view.states.items.properties.text.anyOf).toHaveLength(2);
  });

  test("the guide lists the events and carries its example", () => {
    const guide = built["docs/AUTHORING.md"]!;
    for (const name of ["input.drop", "input.release", "grid.moved", "physics.contact", "tick"]) expect(guide).toContain(`\`${name}\``);
    expect(guide).toContain('"id": "gem-walk"');
    expect(guide).toContain("`atan2(y, x)`");
  });
});
