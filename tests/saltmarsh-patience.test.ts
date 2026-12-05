// Saltmarsh Patience: the rules of a patience played by dragging — what may be picked up, what travels with it,
// where it may land, and that a refused drop leaves everything where it was.
import { describe, expect, test } from "vitest";
import { carriedOf, dispatch, loadLevel, posOf, replay, Session, startLevel, type Entity, type GameState } from "../src/index.ts";
import { playPatience } from "./bots-saltmarsh-patience.ts";
import { game, levels } from "./helpers.ts";

const g = game("saltmarsh-patience");

/** A card by its name: '7h' is the seven of hearts. Suits are clubs, diamonds, hearts, spades; ranks from the ace. */
const v = (name: string): number => "cdhs".indexOf(name.at(-1)!) * 13 + "A23456789TJQK".indexOf(name[0]!);
const named = (value: number): string => `${"A23456789TJQK"[value % 13]}${"cdhs"[Math.floor(value / 13)]}`;

/** A table laid by hand: each creek's cards from the bottom up, as words. */
const table = (creeks: string[], berths = 2, suits = [0, 1, 2, 3]): GameState =>
  startLevel(
    g,
    loadLevel(g, {
      format: "mulmogamescript-level/0",
      game: g.id,
      title: "test",
      board: { width: Math.max(creeks.length, berths + suits.length), height: 8 },
      vars: { cols: Math.max(creeks.length, berths + suits.length), berths, suits, deal: creeks.map((creek) => (creek ? creek.split(" ").map(v) : [])) },
    }),
  );

const cards = (state: GameState): Entity[] => state.entities.filter((e) => e.type === "card");
const card = (state: GameState, name: string): Entity => cards(state).find((c) => c.c.value === v(name))!;
/** What a pile holds, from the bottom up: creeks are 0…, moorings 100…, the homes 200 + suit. */
const pile = (state: GameState, p: number): string =>
  cards(state)
    .filter((c) => c.c.pile === p)
    .sort((a, b) => Number(a.c.n) - Number(b.c.n))
    .map((c) => named(Number(c.c.value)))
    .join(" ");
/** Where a pointer takes hold of a card: on the strip of it that shows above the cards lying on it. */
const grip = (state: GameState, name: string) => ({ x: posOf(card(state, name))!.x, y: posOf(card(state, name))!.y - 0.6 });
const creek = (x: number) => ({ x, y: 3 });
const mooring = (x: number) => ({ x, y: 0.25 });
const drop = (state: GameState, name: string, to: { x: number; y: number }) => dispatch(g, state, { type: "input.drop", from: grip(state, name), to });
const tap = (state: GameState, name: string) => dispatch(g, state, { type: "input.select", cell: posOf(card(state, name))! });

describe("saltmarsh-patience", () => {
  test("a deal comes from the seed of the play: every card once, the same seed the same deal", () => {
    const lv = levels(g)[2]!;
    const dealt = (state: GameState) =>
      cards(state)
        .map((c) => `${String(c.c.value)}@${String(c.c.pile)}.${String(c.c.n)}`)
        .join();
    const start = startLevel(g, lv, { seed: 7 });
    expect(
      cards(start)
        .map((c) => Number(c.c.value))
        .sort((a, b) => a - b),
    ).toEqual(Array.from({ length: 52 }, (_, i) => i));
    expect(dealt(start)).toBe(dealt(startLevel(g, lv, { seed: 7 })));
    expect(dealt(start)).not.toBe(dealt(startLevel(g, lv, { seed: 8 })));
    expect(startLevel(g, lv)).toEqual(startLevel(g, lv));
    // Fewer suits, fewer cards: the first deal is laid by the level, in two red suits.
    expect(cards(startLevel(g, levels(g)[0]!))).toHaveLength(26);
  });

  test("a card lands on one that is one higher and of its colour; anything else is refused and nothing moves", () => {
    const state = table(["Kc 7h", "Kd 8d", "Ks 8s", "Kh 6c"]);
    // Red seven on black eight: refused. The state is the very same one, so the shell puts the card back.
    const refused = drop(state, "7h", creek(2));
    expect(refused.changed).toBe(false);
    expect(refused.state).toBe(state);
    expect(refused.sounds).toEqual(["no"]);
    // Onto a six, onto itself, onto a home that waits for an ace: all refused.
    expect(drop(state, "7h", creek(3)).changed).toBe(false);
    expect(drop(state, "7h", creek(0)).changed).toBe(false);
    expect(drop(state, "7h", { x: 6, y: 0.25 }).changed).toBe(false);
    // Red seven on red eight, though the suits differ.
    const moved = drop(state, "7h", creek(1));
    expect(moved.sounds).toEqual(["place"]);
    expect(pile(moved.state, 1)).toBe("Kd 8d 7h");
    expect(pile(moved.state, 0)).toBe("Kc");
    expect(moved.state.vars.moves).toBe(1);
    // It lies lower on the table than the card it is on, and nearer the viewer.
    const [under, over] = [card(moved.state, "8d"), card(moved.state, "7h")];
    expect(posOf(over)!.x).toBe(1);
    expect(posOf(over)!.y).toBeGreaterThan(posOf(under)!.y);
    expect(Number(over.c.z)).toBeGreaterThan(Number(under.c.z));
  });

  test("a run is carried whole by its highest card; a card with something else on it cannot be picked up", () => {
    const state = table(["Kc 9h 8d 7h", "Ks Td", "Kh 5s 9c"]);
    const ids = (...names: string[]) => names.map((name) => card(state, name).id);
    // What the shell is told to draw under the pointer.
    expect(carriedOf(g, state, card(state, "9h").id)).toEqual(ids("9h", "8d", "7h"));
    expect(carriedOf(g, state, card(state, "8d").id)).toEqual(ids("8d", "7h"));
    expect(carriedOf(g, state, card(state, "7h").id)).toEqual(ids("7h"));
    // The five has a nine on it: no run, so it stays, and so does the king under it.
    expect(carriedOf(g, state, card(state, "5s").id)).toEqual([]);
    expect(carriedOf(g, state, card(state, "Kh").id)).toEqual([]);
    expect(drop(state, "5s", creek(3)).changed).toBe(false);
    // Three cards in one drop, in their order.
    const moved = drop(state, "9h", creek(1)).state;
    expect(pile(moved, 1)).toBe("Ks Td 9h 8d 7h");
    expect(pile(moved, 0)).toBe("Kc");
    expect(moved.vars.moves).toBe(1);
    // Part of a run may be taken off it.
    expect(pile(drop(moved, "8d", creek(3)).state, 3)).toBe("8d 7h");
  });

  test("an empty creek takes any card or run; a mooring takes one card and no more", () => {
    const state = table(["Kc 9h 8d", "Ks 4c", "Kh 5s"], 2);
    expect(pile(drop(state, "9h", creek(3)).state, 3)).toBe("9h 8d");
    expect(drop(state, "9h", mooring(0)).changed, "a run does not fit a mooring").toBe(false);
    const moored = drop(state, "8d", mooring(0)).state;
    expect(pile(moored, 100)).toBe("8d");
    expect(posOf(card(moored, "8d"))).toEqual({ x: 0, y: 0.25 });
    expect(drop(moored, "4c", mooring(0)).changed, "it is taken").toBe(false);
    expect(pile(drop(moored, "4c", mooring(1)).state, 101)).toBe("4c");
    // From its mooring a card goes back to the table like any other.
    expect(pile(drop(moored, "8d", creek(0)).state, 0)).toBe("Kc 9h 8d");
    // A drop between the moorings and the homes is on nothing.
    expect(drop(state, "8d", { x: 3, y: 0.25 }).changed).toBe(false);
  });

  test("a suit goes home from the ace up, by a drop or a tap; what nothing can need any more goes by itself", () => {
    // The ace of clubs lay open, and the two under it: they went home as the cards were dealt. A two is never needed on the table.
    const state = table(["Kd 4c 3c", "Kh 9s 2c Ac", "Ks 2d"]);
    expect(pile(state, 200)).toBe("Ac 2c");
    expect(state.vars).toMatchObject({ home: 2, up: [2, 0, 0, 0], moves: 0 });
    // The three stays: the two of spades is not home, and might still want a black three to lie on.
    expect(pile(state, 0)).toBe("Kd 4c 3c");
    // A tap sends it home all the same; the four then waits in its turn.
    const tapped = tap(state, "3c");
    expect(tapped.sounds).toEqual(["home"]);
    expect(pile(tapped.state, 200)).toBe("Ac 2c 3c");
    expect(pile(tapped.state, 0)).toBe("Kd 4c");
    expect(tapped.state.vars).toMatchObject({ home: 3, moves: 1 });
    // Dragged to its home just as well; only to its own, and only in turn.
    expect(pile(drop(state, "3c", { x: 2, y: 0.25 }).state, 200)).toBe("Ac 2c 3c");
    expect(drop(state, "3c", { x: 3, y: 0.25 }).changed, "the diamonds' home").toBe(false);
    expect(drop(state, "2d", { x: 3, y: 0.25 }).changed, "no ace of diamonds yet").toBe(false);
    expect(tap(state, "2d").changed).toBe(false);
    expect(tap(state, "4c").changed, "not the card on top").toBe(false);
    // Cards at home stay there.
    expect(carriedOf(g, tapped.state, card(tapped.state, "3c").id)).toEqual([]);
    expect(drop(tapped.state, "3c", creek(0)).changed).toBe(false);
  });

  test("a tap is a short cut: home if the card can go, or else onto the first card that takes it, run and all", () => {
    const state = table(["Kc 9h 8d", "Ks Tc", "Kh Td", "Kd 5s"]);
    const moved = tap(state, "9h");
    expect(moved.sounds).toEqual(["place"]);
    expect(pile(moved.state, 2)).toBe("Kh Td 9h 8d");
    expect(moved.state.vars.moves).toBe(1);
    // Only onto a card: a tap never starts an empty creek or fills a mooring, and a card nothing takes stays.
    expect(tap(state, "5s").changed).toBe(false);
    expect(tap(state, "5s").sounds).toEqual(["no"]);
    expect(tap(state, "Kh").changed, "it has a card on it that is no run").toBe(false);
  });

  test("the last cards run home in one move, the play is won, and undo takes the whole move back", () => {
    const lv = loadLevel(g, {
      format: "mulmogamescript-level/0",
      game: g.id,
      title: "test",
      board: { width: 5, height: 8 },
      vars: { cols: 5, berths: 2, suits: [1, 2], deal: [["3d", "2d", "4h"].map(v), ["4d", "3h", "2h", "Ah"].map(v), [v("Ad")], [], []] },
    });
    const session = new Session(g, lv);
    expect(pile(session.state, 201) + "|" + pile(session.state, 202)).toBe("Ad|Ah 2h 3h");
    expect(session.state.outcome).toBeNull();
    // The four of hearts covers the diamonds: once it is moved away, everything follows by itself.
    const input = { type: "input.drop", from: grip(session.state, "4h"), to: mooring(0) };
    const before = session.state;
    expect(session.send(input).changed).toBe(true);
    expect(session.state.outcome).toEqual({ result: "win", message: "Every card is home, in 1 moves." });
    expect(session.state.vars).toMatchObject({ home: 8, moves: 1 });
    expect(session.send({ type: "input.undo" }).changed).toBe(true);
    expect(session.state).toBe(before);
    expect(replay(g, lv, [input]).outcome?.result).toBe("win");
  });

  test("a long creek closes up to stay on the table, and each card is still taken by the strip of it that shows", () => {
    const long = "Kc Qs Jc Ts 9c 8s 7c 6s 5c 4s 3c 2s Kh Qd Jh Td 9h";
    const state = table([long, "Ks", "Kd"]);
    const ys = long.split(" ").map((name) => posOf(card(state, name))!.y);
    expect(ys[0]).toBe(1.9);
    expect(ys.at(-1)!).toBeLessThanOrEqual(6.81);
    expect(ys[1]! - ys[0]!).toBeLessThan(0.42);
    // The queen of diamonds and the three cards on it, and nothing else.
    const moved = drop(state, "Qd", creek(2)).state;
    expect(pile(moved, 2)).toBe("Kd Qd Jh Td 9h");
    // The creek that lost them spreads out again; a short one lies at its ease.
    expect(posOf(card(moved, "Qs"))!.y - posOf(card(moved, "Kc"))!.y).toBeCloseTo(4.9 / 12);
    expect(posOf(card(moved, "Td"))!.y - posOf(card(moved, "Jh"))!.y).toBeCloseTo(0.42);
  });

  test("the bot learns what may land on what by playing, and wins a deal it has never seen", () => {
    const start = startLevel(g, levels(g)[1]!, { seed: 4 });
    const inputs = playPatience(g, start, { card: "card", pile: "pile", order: "n", face: "value", slot: "slot", alike: "kind", home: "home", grip: 0.6 });
    const end = inputs.reduce((state, input) => dispatch(g, state, input).state, start);
    expect(end.outcome?.result).toBe("win");
  });
});
