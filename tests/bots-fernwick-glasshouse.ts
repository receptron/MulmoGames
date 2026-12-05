// A bot for a game of keeping shop by the day: plant or stock from one list, sell from another, spend on improvements
// from a third, end the day. It knows no price and no rule. It plays whole seasons through `dispatch` by one plan after
// another — which crop first, which improvements in which order, when to stop planting, when to pay a loan down — and
// keeps changing one part of the plan at a time for as long as the season ends richer, until one of them wins.
import { buttonsOf, dispatch, hudValues, panelsOf, type Game, type GameEvent, type GameState } from "../src/index.ts";

export type ShopNames = {
  /** The three lists, each with the tab that brings it up (absent when it is always there). Items carry `id`. */
  plant: { panel: string; tab?: string };
  sell: { panel: string; tab?: string };
  build: { panel: string; tab?: string };
  /** The panel the tabs are in; its items carry `id` too. */
  tabs: string;
  /** Buttons: gather what is ready, end the day, pay some of a loan. */
  pick: string;
  end: string;
  repay: string;
  /** Read-outs: the money, the day ("3 of 12") and what is owed (absent when nothing is). */
  coins: string;
  day: string;
  debt: string;
};

export const fernwick: ShopNames = {
  plant: { panel: "seeds", tab: "grow" },
  sell: { panel: "market", tab: "market" },
  build: { panel: "workshop", tab: "shop" },
  tabs: "tabs",
  pick: "pick",
  end: "end",
  repay: "repay",
  coins: "Coins",
  day: "Day",
  debt: "Loan",
};

type Plan = {
  /** What to plant, the first that can be paid for first. */
  crops: string[];
  /** Improvements, bought in this order as soon as there is money for the next. */
  builds: string[];
  /** Coins kept back for seed when building. */
  reserve: number;
  /** Coins never spent on seed: tomorrow's rent. */
  keep: number;
  /** No planting in the last so many days: it would not ripen. */
  stop: number;
  /** A loan is paid down from this day on. */
  repayFrom: number;
  /** Hold what sells below the average seen so far, while there is room and time. */
  hold: boolean;
};

type Played = { inputs: GameEvent[]; won: boolean; worth: number };

/** Wins a scenario, or returns the richest season it found. */
export function keepShop(game: Game, start: GameState, names: ShopNames): GameEvent[] {
  const read = (state: GameState, label: string): number[] =>
    (
      hudValues(game, state)
        .find((item) => item.label === label)
        ?.value.match(/-?\d+/g) ?? []
    ).map(Number);
  const coins = (state: GameState) => read(state, names.coins)[0] ?? 0;
  const debt = (state: GameState) => read(state, names.debt)[0] ?? 0;

  const shown = (state: GameState, panel: string) => panelsOf(game, state).some((other) => other.name === panel);
  /** The input that brings up the list behind a tab. */
  const turnTo = (state: GameState, tab: string): GameEvent | null => {
    const index = panelsOf(game, state)
      .find((panel) => panel.name === names.tabs)
      ?.items.findIndex((item) => item.with.id === tab);
    return index === undefined || index < 0 ? null : { type: "input.pick", panel: names.tabs, index };
  };

  /** Plays the whole season by one plan; `due` is what a morning takes from the till, never to be spent. */
  const play = (plan: Plan, due = 0): Played => {
    let state = start;
    const inputs: GameEvent[] = [];
    const send = (input: GameEvent): boolean => {
      const result = dispatch(game, state, input);
      if (result.error) throw new Error(result.error);
      if (!result.changed) return false;
      state = result.state;
      inputs.push(input);
      return true;
    };
    const press = (name: string): boolean => {
      const button = buttonsOf(game, state).find((b) => b.name === name);
      return button !== undefined && !button.disabled && send({ type: "input.button", name });
    };
    /** The items of a list, bringing it up first when it is behind a tab. */
    const list = (which: { panel: string; tab?: string }) => {
      const tab = which.tab && !shown(state, which.panel) ? turnTo(state, which.tab) : null;
      if (tab) send(tab);
      return panelsOf(game, state).find((panel) => panel.name === which.panel)?.items ?? [];
    };
    const take = (which: { panel: string; tab?: string }, id: string, afford = 0): boolean => {
      const index = list(which).findIndex((item) => item.with.id === id && !item.disabled && coins(state) - Number(item.with.cost ?? 0) >= afford);
      return index >= 0 && send({ type: "input.pick", panel: which.panel, index });
    };
    // What each thing has sold for on the days seen: a price is high or low only against those.
    const seen = new Map<string, number[]>();
    let builds = [...plan.builds];
    for (let guard = 0; guard < 400 && !state.outcome; guard++) {
      if (state.messages.length > 0) {
        if (!send(state.messages[0]!.choices ? { type: "input.choose", index: 0 } : { type: "input.confirm" })) break;
        continue;
      }
      const [day = 1, last = day] = read(state, names.day);
      const late = day >= last - 1;
      for (let round = 0; round < 3 && !state.outcome; round++) {
        const picked = press(names.pick);
        // Gathering is refused when there is no room: then everything goes, whatever the price.
        const full = buttonsOf(game, state).some((b) => b.name === names.pick && b.disabled) && round > 0;
        let sold = false;
        for (const item of list(names.sell)) {
          const id = String(item.with.id);
          const price = Number(item.with.price);
          const before = seen.get(id) ?? [];
          if (round === 0) seen.set(id, [...before, price]);
          if (item.disabled || state.outcome) continue;
          const usual = before.length > 0 ? before.reduce((a, b) => a + b, 0) / before.length : price;
          if (plan.hold && !late && !full && price < usual) continue;
          sold = take(names.sell, id) || sold;
        }
        if (!picked && !sold) break;
      }
      if (state.outcome) break;
      // The next improvement of the plan is bought when there is money for it; one that is no longer on offer is passed over.
      for (;;) {
        const next = builds[0];
        if (next === undefined) break;
        const bought = take(names.build, next, plan.reserve + plan.keep + due);
        if (!bought && list(names.build).some((entry) => entry.with.id === next)) break;
        builds = builds.slice(1);
      }
      if (day <= last - plan.stop) for (const id of plan.crops) while (take(names.plant, id, plan.keep + due)) continue;
      if (day >= plan.repayFrom || late) while (press(names.repay)) continue;
      if (state.outcome) break;
      if (!press(names.end)) break;
    }
    // A season that ends early without a win is worth nothing, however much was in the till.
    const [day = 1, last = day] = read(state, names.day);
    return { inputs, won: state.outcome?.result === "win", worth: coins(state) - debt(state) - (day <= last ? 1e6 : 0) };
  };

  // What there is to plant and to build is read off the lists as the scenario starts.
  let opening = start;
  while (opening.messages.length > 0) opening = dispatch(game, opening, { type: "input.confirm" }).state;
  const idsOf = (which: { panel: string; tab?: string }): string[] => {
    const tab = which.tab && !shown(opening, which.panel) ? turnTo(opening, which.tab) : null;
    const state = tab ? dispatch(game, opening, tab).state : opening;
    return (panelsOf(game, state).find((panel) => panel.name === which.panel)?.items ?? []).map((item) => String(item.with.id));
  };
  const crops = idsOf(names.plant);
  const builds = idsOf(names.build);
  const last =
    (
      hudValues(game, opening)
        .find((item) => item.label === names.day)
        ?.value.match(/\d+/g) ?? []
    ).map(Number)[1] ?? 12;

  // What a morning costs (a rent) is learnt by letting one pass with nothing done.
  const idle = dispatch(game, opening, { type: "input.button", name: names.end }).state;
  const due = Math.max(0, coins(opening) - coins(idle));

  let plan: Plan = { crops: crops.slice(0, 1), builds: [], reserve: 0, keep: 0, stop: 1, repayFrom: last, hold: false };
  let best = play(plan, due);
  // A plan that goes under on the first mornings is no place to start from: keep something back until one lasts.
  for (const keep of [3, 6, 12]) {
    if (best.won || best.worth > -1e5) break;
    plan = { ...plan, keep };
    best = play(plan, due);
  }
  /** Tries plans that differ from the best in one part; true when one of them is better. */
  const improve = (variants: Plan[]): boolean => {
    let better = false;
    for (const variant of variants) {
      if (best.won) return true;
      const played = play(variant, due);
      if (played.won || played.worth > best.worth) {
        plan = variant;
        best = played;
        better = true;
      }
    }
    return better;
  };
  // Somewhere to start from: the best of nothing built and one, two or three of the same improvement.
  improve(builds.flatMap((id) => [1, 2, 3].map((times) => ({ ...plan, reserve: 12, builds: Array.from({ length: times }, () => id) }))));
  const orders = crops.flatMap((first) => [[first], ...crops.filter((other) => other !== first).map((second) => [first, second])]);
  for (let round = 0; round < 4 && !best.won; round++) {
    let changed = improve(orders.map((order) => ({ ...plan, crops: order })));
    changed = improve([2, 3, 4, 5].map((stop) => ({ ...plan, stop }))) || changed;
    // One more improvement at the end of the list, for as long as that pays.
    for (let more = 0; more < 8 && !best.won; more++) {
      const base = plan;
      // An improvement bought with the last coin leaves no seed to plant: each is tried with something kept back, too.
      const reserves = [...new Set([base.reserve, 12])];
      const longer = builds.map((id) => [...base.builds, id]);
      if (!improve(longer.flatMap((list) => reserves.map((reserve) => ({ ...base, builds: list, reserve }))))) break;
      changed = true;
    }
    // The same list in another order: each improvement moved to the front; then the list with one of them left out.
    changed = improve(plan.builds.map((id, i) => ({ ...plan, builds: [id, ...plan.builds.filter((_other, j) => j !== i)] })).slice(1)) || changed;
    changed = improve(plan.builds.map((_id, i) => ({ ...plan, builds: plan.builds.filter((_other, j) => j !== i) }))) || changed;
    changed = improve([4, 8, 16, 30].map((reserve) => ({ ...plan, reserve }))) || changed;
    changed = improve([3, 6, 12].map((keep) => ({ ...plan, keep }))) || changed;
    changed = improve([1, 0.25, 0.5, 0.75].map((part) => ({ ...plan, repayFrom: Math.max(1, Math.round(last * part)) }))) || changed;
    changed = improve([{ ...plan, hold: !plan.hold }]) || changed;
    if (!changed) break;
  }
  return best.inputs;
}
