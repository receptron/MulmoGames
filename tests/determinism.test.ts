// The promise the solver, replays and leaderboards rest on: the same game, level and inputs give
// the same state on every machine. CI runs this on Linux and macOS and on each supported Node; a
// fingerprint that differs anywhere is a bug in the engine, not in the test.
import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { dispatch, inputsFor, replay, startLevel, stateKey, type GameEvent, type GameState } from "../src/index.ts";
import { game, gameIds, levels } from "./helpers.ts";

const fingerprint = (state: GameState) => createHash("sha256").update(JSON.stringify(state)).digest("hex").slice(0, 16);

/** A fixed walk: at each step, the input chosen by a small counter-based generator, never by the engine's own. */
function walk(id: string, levelIndex: number, steps: number): { inputs: GameEvent[]; state: GameState } {
  const g = game(id);
  const all = levels(g);
  const lv = all[Math.min(levelIndex, all.length - 1)]!;
  let state = startLevel(g, lv);
  const inputs: GameEvent[] = [];
  let seed = 12345;
  for (let i = 0; i < steps && !state.outcome; i++) {
    const options = inputsFor(g, state);
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const input = options[seed % options.length]!;
    inputs.push(input);
    state = dispatch(g, state, input).state;
  }
  return { inputs, state: replay(g, lv, inputs) };
}

test("fixed inputs reach a fixed state, bit for bit", () => {
  const reached = Object.fromEntries(
    gameIds.sort().flatMap((id) => [0, 3].map((levelIndex) => [`${id}/${levelIndex + 1}`, fingerprint(walk(id, levelIndex, 60).state)])),
  );
  expect(reached).toMatchInlineSnapshot(`
    {
      "backroom-blackjack/1": "f00ad915401baa13",
      "backroom-blackjack/4": "72dfa3cf76aeabd8",
      "backroom-poker/1": "80a8652513ec1373",
      "backroom-poker/4": "0d04febec36ab6c0",
      "bramble-patch/1": "8f11ef35f661020f",
      "bramble-patch/4": "409a878f82ac91a2",
      "dawn-bell/1": "650e5fe4e58dee4d",
      "dawn-bell/4": "650e5fe4e58dee4d",
      "dripstone-chimes/1": "f53bd836697ce43d",
      "dripstone-chimes/4": "b00c143e0a2ae00d",
      "fernwick-glasshouse/1": "03319b17054a63d9",
      "fernwick-glasshouse/4": "5f64dcffac1ef844",
      "foghorn-night/1": "552fe94487419838",
      "foghorn-night/4": "552fe94487419838",
      "frost-bowl/1": "001e746d90c52dc2",
      "frost-bowl/4": "34ee5401ce1d967c",
      "glassworks/1": "cdb494434668dce3",
      "glassworks/4": "fc6d10136f77cfde",
      "glowroot/1": "e2c14f956a36a350",
      "glowroot/4": "908ced4308679611",
      "grove-doubles/1": "e8c7d082881f8379",
      "grove-doubles/4": "e8c7d082881f8379",
      "harbour-fresco/1": "d764f184cc91cd3f",
      "harbour-fresco/4": "eaddd97e0fac87c5",
      "hearthfrost/1": "3f83ffe8849b0a3e",
      "hearthfrost/4": "07163910d02de56b",
      "ivory-pairs/1": "a28e1ded28106a82",
      "ivory-pairs/4": "2666a07c1d2fa401",
      "ivy-trail/1": "5bbc669abb186ca9",
      "ivy-trail/4": "e645ec6a37aec9fe",
      "juniper-hop/1": "26826ff1e1317dd6",
      "juniper-hop/4": "724cda0a6701e5db",
      "kiln-hollow/1": "ae9b950b93ae1a92",
      "kiln-hollow/4": "f2fe54c91ef677dc",
      "lantern-keeper/1": "9b032765b5a399b7",
      "lantern-keeper/4": "8b46e68f1ea80308",
      "larkspur-rally/1": "5cedef38f6d4fb93",
      "larkspur-rally/4": "e83cd80e8ea351c3",
      "letter-loom/1": "684d3c91cc52da4c",
      "letter-loom/4": "8b2fd2c1e979e571",
      "millrace/1": "df30f218ff33d26d",
      "millrace/4": "57c909ab14e052f7",
      "mosaic-drop/1": "52c30ea33452ae12",
      "mosaic-drop/4": "37ca175afdef0152",
      "moth-watch/1": "5be3abdf868b0c9e",
      "moth-watch/4": "53e1cab59bc0bb19",
      "ninefold/1": "f5b80487fb371b7b",
      "ninefold/4": "cd90c1ef686ee9d1",
      "orchard-tumble/1": "8132075c2cd52c24",
      "orchard-tumble/4": "263a84d56a0254be",
      "pantry-run/1": "30eadec0eeccf538",
      "pantry-run/4": "84d3d46531549ff5",
      "pebble-pop/1": "2d8ced36d9367f74",
      "pebble-pop/4": "0b282753ecb9d343",
      "rime-road/1": "ecbca5af4f00a6d3",
      "rime-road/4": "004e7cd74cf266f1",
      "rustvault/1": "cd8b2111b10b9f6a",
      "rustvault/4": "4058392c9d24f335",
      "saltmarsh-patience/1": "7c106c49728a7d7f",
      "saltmarsh-patience/4": "35959278f56da03c",
      "scuttle-cove/1": "9d07a9f559c04d6c",
      "scuttle-cove/4": "288ca1d56d75432a",
      "stoneloft/1": "17f9fd7f4a5df4f2",
      "stoneloft/4": "c39404a5d6fa25f5",
      "stormglass-run/1": "f6fbc831ef03ad7a",
      "stormglass-run/4": "d8d52bb8be266535",
      "thimble-sampler/1": "d610aaa64b48a2a0",
      "thimble-sampler/4": "f8bfecdf99ee4c52",
      "thistle-drift/1": "12141b7498533c2d",
      "thistle-drift/4": "b8ced297d35e9767",
      "yewgate/1": "ad7262af1abd506b",
      "yewgate/4": "5106f323035902bf",
    }
  `);
});

test("a generated board is a fixed board", () => {
  const g = game("pebble-pop");
  const boards = levels(g)
    .filter((lv) => lv.generate)
    .map((lv) => [lv.title, fingerprint(startLevel(g, lv))]);
  expect(Object.fromEntries(boards)).toMatchInlineSnapshot(`
    {
      "Breakwater": "431598d2835f7864",
      "Cove": "17f9d69022e1005a",
      "Handful": "2918b22cf6c171b7",
      "Long Beach": "37e40a9358bc6beb",
      "Shoreline": "0d4fe05517279727",
    }
  `);
});

test("dispatch never modifies the state it is given, with or without frames", () => {
  for (const id of gameIds) {
    const g = game(id);
    const start = startLevel(g, levels(g).at(-1)!);
    const frozen = JSON.stringify(start);
    for (const input of inputsFor(g, start)) {
      const plain = dispatch(g, start, input);
      const framed = dispatch(g, start, input, { frames: true });
      expect(JSON.stringify(start)).toBe(frozen);
      expect(framed.state).toEqual(plain.state);
      expect(framed.sounds).toEqual(plain.sounds);
      // An input that changes nothing (a bump into a wall) has sounds but no steps to show.
      if (!plain.changed) expect(framed.frames).toEqual([]);
      else {
        expect(framed.frames.flatMap((f) => f.sounds)).toEqual(plain.sounds);
        expect(framed.frames.at(-1)!.state).toEqual(plain.state);
      }
    }
  }
});

test("two states with the same key play the same; counted variables are not part of the key", () => {
  const g = game("lantern-keeper");
  const start = startLevel(g, levels(g)[1]!);
  const move = (state: GameState, dir: string) => dispatch(g, state, { type: "input.move", dir }).state;
  const there = move(move(start, "left"), "right");
  expect(there.vars.moves).toBe(2);
  expect(stateKey(g, there)).toBe(stateKey(g, start));
  expect(stateKey(g, move(start, "left"))).not.toBe(stateKey(g, start));
});
