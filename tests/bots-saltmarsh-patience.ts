// A bot for a patience played by dragging: cards lie in piles, a card (and what lies on it) is carried to another
// pile, and the game says whether it may land there. The bot is told only where to look — which component names a
// card's pile, its order in the pile and its face, which archetype marks the places of the piles — and learns the
// rest by playing: what may be picked up from `carriedOf` (what the shell asks before it lets a pointer carry a
// card), and what may land on what from `dispatch`, remembering every answer. Then it searches depth first, best
// position first, until the game says it is won.
import { carriedOf, dispatch, posOf, type Cell, type Entity, type Game, type GameEvent, type GameState } from "../src/index.ts";

export type PatienceNames = {
  /** The archetype of a card, and its components: the pile it is in, its place in that pile from the bottom, its face. */
  card: string;
  pile: string;
  order: string;
  face: string;
  /** The archetype that marks where each pile is, and the component by which two such places are the same kind. */
  slot: string;
  alike: string;
  /** The variable that counts the cards brought home. */
  home: string;
  /** How far above a card's middle a pointer takes hold of it, in cells: where it shows under the cards lying on it. */
  grip: number;
};

type Pile = { at: Cell; kind: string; cards: Entity[] };
type Seen = { piles: Pile[]; key: string };

const num = (entity: Entity, name: string): number => Number(entity.c[name]);

/** The piles of a state: one for each place, with the cards on it from the bottom up. A pile is at the place its bottom card lies on. */
function look(state: GameState, names: PatienceNames): Seen {
  const piles: Pile[] = state.entities.filter((e) => e.type === names.slot).map((slot) => ({ at: posOf(slot)!, kind: String(slot.c[names.alike]), cards: [] }));
  const heaps = new Map<unknown, Entity[]>();
  for (const card of state.entities) {
    if (card.type !== names.card) continue;
    const heap = heaps.get(card.c[names.pile]) ?? [];
    heap.push(card);
    heaps.set(card.c[names.pile], heap);
  }
  for (const heap of heaps.values()) {
    heap.sort((a, b) => num(a, names.order) - num(b, names.order));
    const bottom = posOf(heap[0]!)!;
    const pile = piles.find((p) => p.at.x === bottom.x && p.at.y === bottom.y);
    if (pile) pile.cards = heap;
  }
  // Two places of one kind are as good as each other: positions that differ only in which holds what are the same.
  const written = piles.map((p) => `${p.kind}:${p.cards.map((c) => num(c, names.face)).join(",")}`);
  return { piles, key: [...written].sort().join("|") };
}

/**
 * Plays a patience to its win, or as far as the search got: the inputs of the best line found.
 * `budget` is how many positions it may look at.
 */
export function playPatience(game: Game, start: GameState, names: PatienceNames, budget = 4000): GameEvent[] {
  /** What the game answered when a card (alone or with others on it) was dropped on a place holding that. */
  const lands = new Map<string, boolean>();
  /** How many cards can be picked up together from the end of a pile, by what the pile holds. */
  const loose = new Map<string, number>();
  const faces = (cards: Entity[]) => cards.map((c) => num(c, names.face)).join(",");

  const looseOf = (state: GameState, pile: Pile): number => {
    const key = `${pile.kind}:${faces(pile.cards)}`;
    let count = loose.get(key);
    if (count === undefined) {
      // From the top down: once a card may not be taken with what lies on it, neither may one further down.
      count = 0;
      while (count < pile.cards.length && carriedOf(game, state, pile.cards[pile.cards.length - 1 - count]!.id).length === count + 1) count++;
      loose.set(key, count);
    }
    return count;
  };

  type Child = { input: GameEvent; state: GameState; seen: Seen; worth: number };

  /** How good a position looks: cards home first, then cards already lying where they may lie, then empty places. */
  const worthOf = (state: GameState, seen: Seen): number => {
    let ordered = 0;
    let empty = 0;
    for (const pile of seen.piles) {
      if (pile.cards.length === 0) empty++;
      for (let i = 1; i < pile.cards.length; i++)
        if (lands.get(`${num(pile.cards[i]!, names.face)}:1:${pile.kind}${num(pile.cards[i - 1]!, names.face)}`) === true) ordered++;
    }
    return Number(state.vars[names.home]) * 100 + ordered * 3 + empty * 8;
  };

  const childrenOf = (state: GameState, seen: Seen): Child[] => {
    const out: Child[] = [];
    seen.piles.forEach((source, s) => {
      const most = looseOf(state, source);
      for (let taken = 1; taken <= most; taken++) {
        const head = source.cards[source.cards.length - taken]!;
        const whole = taken === source.cards.length;
        seen.piles.forEach((target, t) => {
          if (t === s) return;
          const top = target.cards.at(-1);
          // A whole pile carried to an empty place of the same kind changes nothing.
          if (whole && !top && target.kind === source.kind) return;
          const known = `${num(head, names.face)}:${taken === 1 ? 1 : 2}:${top ? `${target.kind}${num(top, names.face)}` : `empty${t}`}`;
          if (lands.get(known) === false) return;
          const from = { x: posOf(head)!.x, y: posOf(head)!.y - names.grip };
          const input: GameEvent = { type: "input.drop", from, to: target.at };
          const result = dispatch(game, state, input);
          lands.set(known, result.changed);
          if (!result.changed) return;
          const next = look(result.state, names);
          out.push({ input, state: result.state, seen: next, worth: 0 });
        });
      }
    });
    for (const child of out) child.worth = worthOf(child.state, child.seen);
    return out.sort((a, b) => b.worth - a.worth);
  };

  const visited = new Set<string>();
  const first = look(start, names);
  visited.add(first.key);
  // Depth first, by hand: each level of the stack holds the moves still to try from one position.
  const stack: { moves: Child[]; next: number }[] = [{ moves: childrenOf(start, first), next: 0 }];
  const line: GameEvent[] = [];
  let looked = 1;
  while (stack.length > 0 && looked < budget) {
    const frame = stack.at(-1)!;
    const child = frame.moves[frame.next++];
    if (!child) {
      stack.pop();
      line.pop();
      continue;
    }
    if (visited.has(child.seen.key)) continue;
    visited.add(child.seen.key);
    looked++;
    line.push(child.input);
    if (child.state.outcome) return line;
    stack.push({ moves: childrenOf(child.state, child.seen), next: 0 });
  }
  return line;
}
