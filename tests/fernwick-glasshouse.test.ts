// Fernwick Glasshouse: a shop kept by the day. Its interface is lists made of the state, its economy is rows of data.
import { describe, expect, test } from "vitest";
import { bestOf, buttonsOf, dispatch, hudValues, inputsFor, loadGame, loadLevel, panelsOf, startLevel, type Game, type GameState } from "../src/index.ts";
import { game, gameDoc, levels } from "./helpers.ts";

const g = game("fernwick-glasshouse");
type Crop = { id: string; name: string; seed: number; days: number; yield: number; lo: number; hi: number; swing: number };
type Upgrade = { id: string; stat: string; by: number; costs: number[]; cap: number };
const data = g.data as unknown as { crops: Crop[]; upgrades: Upgrade[]; repay: number };
const crop = (id: string) => data.crops.find((c) => c.id === id)!;
const upgrade = (id: string) => data.upgrades.find((u) => u.id === id)!;

/** A scenario with a goal nobody reaches by accident, so that a test ends when it means to. */
const begin = (vars: Record<string, unknown> = {}, seed?: number, of: Game = g): GameState =>
  startLevel(
    of,
    loadLevel(of, {
      format: "mulmogamescript-level/0",
      game: of.id,
      title: "t",
      board: { width: 6, height: 3 },
      vars: { coins: 100, goal: 9999, lastDay: 30, ...vars },
    }),
    seed === undefined ? {} : { seed },
  );
const press = (state: GameState, name: string, of: Game = g) => dispatch(of, state, { type: "input.button", name });
/** Picks the item with that id from a list, turning to its tab first. */
const pick = (state: GameState, panel: string, id: string, of: Game = g) => {
  const tab = { seeds: "grow", market: "market", workshop: "shop" }[panel]!;
  let now = state;
  if (!panelsOf(of, now).some((p) => p.name === panel)) {
    const index = panelsOf(of, now)
      .find((p) => p.name === "tabs")!
      .items.findIndex((item) => item.with.id === tab);
    now = dispatch(of, now, { type: "input.pick", panel: "tabs", index }).state;
  }
  const index = panelsOf(of, now)
    .find((p) => p.name === panel)!
    .items.findIndex((item) => item.with.id === id);
  return dispatch(of, now, { type: "input.pick", panel, index });
};
const item = (state: GameState, panel: string, id: string, of: Game = g) =>
  panelsOf(of, state)
    .find((p) => p.name === panel)!
    .items.find((entry) => entry.with.id === id)!;
const market = (state: GameState, of: Game = g) => dispatch(of, state, { type: "input.pick", panel: "tabs", index: 1 }).state;
const vars = (state: GameState) =>
  state.vars as {
    coins: number;
    day: number;
    debt: number;
    beds: { crop: number; left: number }[];
    stock: number[];
    prices: number[];
    next: number[];
    levels: number[];
    tab: string;
  };
const days = (state: GameState, n: number, of: Game = g) => {
  let now = state;
  for (let i = 0; i < n; i++) now = press(now, "end", of).state;
  return now;
};

describe("fernwick-glasshouse", () => {
  test("a scenario opens with its brief; the lists are made of the state and of the rows of data", () => {
    const first = startLevel(g, levels(g)[0]!);
    expect(first.messages[0]!.text).toMatch(/Two beds/);
    expect(panelsOf(g, first), "nothing to press while the brief is read").toEqual([]);
    const state = dispatch(g, first, { type: "input.confirm" }).state;
    expect(vars(state).beds).toEqual([
      { crop: -1, left: 0 },
      { crop: -1, left: 0 },
    ]);
    // One price for every crop there is, each inside its row's bounds.
    vars(state).prices.forEach((price, i) => {
      expect(price).toBeGreaterThanOrEqual(data.crops[i]!.lo);
      expect(price).toBeLessThanOrEqual(data.crops[i]!.hi);
    });
    expect(panelsOf(g, state).map((p) => p.name)).toEqual(["tabs", "seeds"]);
    expect(panelsOf(g, state)[0]!.items.map((entry) => entry.label)).toEqual(["● Grow", "Market", "Workshop"]);
    // The first scenario sells two crops; the label carries the seed's cost, the days and what a bed gives.
    const seeds = panelsOf(g, state)[1]!;
    expect(seeds).toMatchObject({ title: "Plant a bed (2 empty)", layout: "list" });
    expect(seeds.items.map((entry) => entry.with.id)).toEqual(["cress", "mint"]);
    expect(seeds.items[0]!.label).toMatch(/^Cress · seed 2 · 1 day · gives 2 × \d+/);
    expect(hudValues(g, state).map((h) => [h.label, h.value])).toEqual([
      ["Day", "1 of 12"],
      ["Shed", "0/8"],
      ["Goal", "10"],
      ["Coins", "10 / 120"],
    ]);
    // The workshop lists every improvement with its price; what ten coins cannot buy is there, and cannot be picked.
    const shop = dispatch(g, state, { type: "input.pick", panel: "tabs", index: 2 }).state;
    const workshop = panelsOf(g, shop).find((p) => p.name === "workshop")!;
    expect(workshop.items.map((entry) => entry.with.id)).toEqual(data.upgrades.map((u) => u.id));
    expect(workshop.items.every((entry) => entry.disabled)).toBe(true);
    expect(inputsFor(g, shop).filter((input) => input.panel === "workshop")).toEqual([]);
  });

  test("a seed costs coins and takes a bed; with no bed left, or no coins, the entry stays but is not enabled", () => {
    let state = begin({ coins: crop("mint").seed + crop("cress").seed, base: { beds: 2, shed: 8 } });
    state = pick(state, "seeds", "mint").state;
    expect(vars(state).coins).toBe(crop("cress").seed);
    expect(vars(state).beds[0]).toEqual({ crop: 1, left: crop("mint").days });
    expect(item(state, "seeds", "mint").disabled, "not enough coins for mint").toBe(true);
    expect(item(state, "seeds", "cress").disabled).toBeUndefined();
    state = pick(state, "seeds", "cress").state;
    expect(vars(state).beds[1]).toEqual({ crop: 0, left: 1 });
    expect(panelsOf(g, state)[1]!.title).toBe("Plant a bed (0 empty)");
    expect(pick(state, "seeds", "cress").changed, "no bed is empty").toBe(false);
    // The picture is the state: the plant of each bed carries its crop for its colour.
    expect(state.entities.filter((e) => e.type === "plant").map((e) => e.c.kind)).toEqual(["mint", "cress", "", "", "", ""]);
  });

  test("a day lets crops ripen; picking fills the shed, and a full shed leaves the crop in its bed", () => {
    let state = begin({ base: { beds: 3, shed: 5 } });
    for (const id of ["cress", "cress", "mint"]) state = pick(state, "seeds", id).state;
    expect(buttonsOf(g, state).find((b) => b.name === "pick")).toMatchObject({ label: "Pick 0 ripe", disabled: true });
    expect(press(state, "pick").changed).toBe(false);
    state = days(state, 1);
    expect(vars(state).day).toBe(2);
    expect(buttonsOf(g, state).find((b) => b.name === "pick")).toEqual(expect.objectContaining({ label: "Pick 2 ripe" }));
    expect(buttonsOf(g, state).find((b) => b.name === "pick")!.disabled).toBeUndefined();
    state = days(state, 1);
    // Two trays of cress fit (2 + 2 of 5); three bunches of mint do not.
    const picked = press(state, "pick");
    expect(vars(picked.state).stock.slice(0, 2)).toEqual([4, 0]);
    expect(vars(picked.state).beds.map((b) => b.crop)).toEqual([-1, -1, 1]);
    expect(picked.toasts.join()).toMatch(/shed is full/);
    expect(buttonsOf(g, picked.state).find((b) => b.name === "pick")).toMatchObject({ label: "Pick 1 ripe", disabled: true });
    // Selling makes room.
    state = pick(picked.state, "market", "cress").state;
    expect(vars(press(state, "pick").state).stock.slice(0, 2)).toEqual([0, 3]);
  });

  test("a crop sells at the day's price; prices move each morning inside their bounds, by the seed of the play", () => {
    let state = begin({ base: { beds: 1, shed: 8 } }, 7);
    state = days(pick(state, "seeds", "cress").state, 1);
    state = market(press(state, "pick").state);
    const entry = item(state, "market", "cress");
    expect(entry.with).toMatchObject({ units: 2, price: vars(state).prices[0] });
    expect(entry.label).toMatch(new RegExp(`^Sell 2 Cress × ${vars(state).prices[0]}[▲▼]? = ${2 * vars(state).prices[0]!} coins$`));
    expect(item(state, "market", "mint").disabled, "nothing of it to sell").toBe(true);
    const before = vars(state).coins;
    const sold = pick(state, "market", "cress");
    expect(vars(sold.state).coins).toBe(before + 2 * vars(state).prices[0]!);
    expect(sold.toasts).toEqual([`Sold 2 cress for ${2 * vars(state).prices[0]!} coins.`]);
    // Twenty mornings: every price stays inside its row, and they do move.
    const seen: number[][] = [];
    let now = begin({}, 7);
    for (let i = 0; i < 20; i++) {
      seen.push(vars(now).prices);
      // What the almanac would show is what the morning brings.
      const next = vars(now).next;
      now = days(now, 1);
      expect(vars(now).prices).toEqual(next);
    }
    data.crops.forEach((row, i) => {
      const prices = seen.map((list) => list[i]!);
      expect(Math.min(...prices)).toBeGreaterThanOrEqual(row.lo);
      expect(Math.max(...prices)).toBeLessThanOrEqual(row.hi);
      expect(new Set(prices).size).toBeGreaterThan(1);
    });
    // The same seed deals the same season; another seed another.
    expect(vars(days(begin({}, 7), 5)).prices).toEqual(seen[5]);
    expect([1, 2, 3].some((seed) => JSON.stringify(vars(days(begin({}, seed), 5)).prices) !== JSON.stringify(seen[5]))).toBe(true);
  });

  test("improvements change the numbers the rules read: a bed, the yield, the days, the price, the shed, tomorrow's price", () => {
    let state = begin({ coins: 1000, base: { beds: 2, shed: 8 } });
    const coins = vars(state).coins;
    state = pick(state, "workshop", "bed").state;
    expect(vars(state).coins).toBe(coins - upgrade("bed").costs[0]!);
    expect(vars(state).beds).toHaveLength(3);
    // The second of a kind costs more.
    expect(item(state, "workshop", "bed").with.cost).toBe(upgrade("bed").costs[1]);
    const plain = item(market(state), "market", "mint").with.price as number;
    for (const id of ["compost", "lamps", "sign", "shed", "almanac"]) state = pick(state, "workshop", id).state;
    // Heat lamps and the almanac are bought once: they leave the list. Compost has a second step.
    expect(panelsOf(g, state)[1]!.items.map((entry) => entry.with.id)).toEqual(["bed", "shed", "compost", "sign"]);
    expect(hudValues(g, state).find((h) => h.label === "Shed")!.value).toBe("0/16");
    const priced = item(market(state), "market", "mint");
    expect(priced.with.price).toBe(plain + 1);
    // Dearer than yesterday, by the sign's coin: the label says so, and what the almanac knows of tomorrow.
    expect(priced.label).toBe(`Mint × ${plain + 1}▲ · tomorrow ${vars(state).next[1]! + 1}`);
    state = pick(state, "seeds", "mint").state;
    expect(vars(state).beds[0]).toEqual({ crop: 1, left: crop("mint").days - 1 });
    expect(item(state, "seeds", "mint").label).toMatch(/1 day · gives 4 ×/);
    state = press(days(state, 1), "pick").state;
    expect(vars(state).stock[1]).toBe(crop("mint").yield + 1);
    // Six beds are all the glasshouse has room for: the entry goes when the last is built.
    for (let i = 0; i < 3; i++) state = pick(state, "workshop", "bed").state;
    expect(vars(state).beds).toHaveLength(6);
    expect(panelsOf(g, state)[1]!.items.map((entry) => entry.with.id)).not.toContain("bed");
  });

  test("a new crop or a new improvement is a row of data, not a rule", () => {
    const doc = structuredClone(gameDoc("fernwick-glasshouse")) as {
      data: { crops: Crop[]; upgrades: (Upgrade & Record<string, unknown>)[]; fairs: unknown[] };
    };
    // No fair days here: the fig's price is then the 9 of its row.
    doc.data.fairs = [];
    doc.data.crops.push({ id: "fig", name: "Fig", seed: 5, days: 2, yield: 6, lo: 9, hi: 9, swing: 0 });
    doc.data.upgrades.push({ id: "bees", name: "Beehive", blurb: "every bed gives 3 more", stat: "yield", by: 3, costs: [10], mark: "Bees", cap: 9 });
    const more = loadGame(doc);
    let state = begin({ crops: [4], base: { beds: 1, shed: 20 } }, undefined, more);
    expect(item(state, "seeds", "fig", more).label).toBe("Fig · seed 5 · 2 days · gives 6 × 9");
    state = pick(state, "workshop", "bees", more).state;
    state = pick(state, "seeds", "fig", more).state;
    state = press(days(state, 2, more), "pick", more).state;
    expect(vars(state).stock[4]).toBe(9);
    expect(vars(pick(state, "market", "fig", more).state).coins).toBe(100 - 10 - 5 + 81);
  });

  test("rent is taken each morning and a till that cannot pay loses; a loan grows, is paid down by the button, and paying it off wins", () => {
    let state = begin({ coins: 8, rent: 3 });
    state = days(state, 2);
    expect(vars(state).coins).toBe(2);
    expect(state.outcome).toBeNull();
    state = days(state, 1);
    expect(state.outcome).toMatchObject({ result: "lose", message: expect.stringMatching(/rent/) });

    let owing = begin({ coins: 30, goal: 0, debt: 50, rate: 10 });
    expect(hudValues(g, owing).find((h) => h.label === "Loan")!.value).toBe("50 +10%");
    expect(buttonsOf(g, owing).find((b) => b.name === "repay")).toMatchObject({ label: `Repay ${data.repay}` });
    owing = press(owing, "repay").state;
    expect(vars(owing)).toMatchObject({ coins: 30 - data.repay, debt: 50 - data.repay });
    // Ten coins are left: the button names its price and is not enabled.
    expect(buttonsOf(g, owing).find((b) => b.name === "repay")).toMatchObject({ label: `Repay ${data.repay}`, disabled: true });
    expect(press(owing, "repay").changed).toBe(false);
    owing = days(owing, 1);
    expect(vars(owing).debt).toBe(33);
    const rich = begin({ coins: 60, goal: 0, debt: 30, rate: 10, lastDay: 9 });
    const paid = press(press(rich, "repay").state, "repay").state;
    expect(paid.outcome).toMatchObject({ result: "win", message: "The loan is paid on day 1, 8 to spare. The market paid 0 coins in all." });
    expect(bestOf(g, paid)).toBe(8);
    // With no loan there is no such button.
    expect(buttonsOf(g, begin()).map((b) => b.name)).toEqual(["pick", "end"]);
  });

  test("the goal wins the moment the till holds it; the last day, or nothing left to plant or sell, loses", () => {
    let state = begin({ coins: 4, goal: 8, lastDay: 3, crops: [0], base: { beds: 2, shed: 8 } });
    state = pick(pick(state, "seeds", "cress").state, "seeds", "cress").state;
    state = press(days(state, 1), "pick").state;
    const sold = pick(state, "market", "cress").state;
    expect(vars(sold).coins).toBe(4 * vars(state).prices[0]!);
    expect(sold.outcome).toMatchObject({ result: "win" });
    expect(bestOf(g, sold)).toBe(1);
    expect(days(begin({ lastDay: 3 }), 3).outcome).toMatchObject({ result: "lose", message: "The season ends 9899 coins short." });
    expect(begin({ coins: 1 }).outcome).toMatchObject({ result: "lose", message: "No seed, nothing growing and nothing to sell." });
    // A scenario must have something to reach.
    expect(() => begin({ goal: 0 })).toThrow(/goal/);
  });
});
