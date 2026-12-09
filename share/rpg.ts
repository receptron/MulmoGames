// The RPG maker: the MCP server at /mcp/rpg. The same tools as /mcp, but everything said to the assistant is about one
// kind of work — a role-playing game of maps to walk, people to talk to, a shop, chests, a gate, fights and a boss —
// and that work has one shape: the rules and procedures of the template (share/rpg-template.ts), which are the same
// in every such game, and tables of data they read (`data.people`, `data.foes`, `data.items`, `data.lands`,
// `data.maps`, `data.endings`) beside the level's maps. The assistant writes the tables, the maps, the pictures, the
// voices and the music; and because the shape is known, the tables and the maps are checked against each other here
// (a door to no map, somebody with nothing to say, a flag nothing gives), which no general check could.
import { sectionOf } from "./novel.ts";
import { RPG_TEMPLATE } from "./rpg-template.ts";

export { RPG_TEMPLATE };

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const named = (value: unknown): value is string => typeof value === "string" && value !== "";
const whole = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const among = (names: string[]): string => (names.length > 0 ? names.map((name) => `'${name}'`).join(", ") : "(none)");

type Thing = { type: string; at: [number, number]; with: Json; map: string };
type Found = {
  doc: Json;
  data: Json;
  people: Record<string, Json>;
  foes: Record<string, Json>;
  items: Record<string, Json>;
  lands: Record<string, Json>;
  maps: Record<string, { rows: string[]; things: Thing[] }>;
  start: string;
};

/** The tables of a game built on the template and the maps of its level, or null for a game that is not. */
function tablesOf(game: unknown, levels: unknown): Found | null {
  const doc = record(game);
  const data = record(doc?.data);
  const people = record(data?.people);
  const foes = record(data?.foes);
  if (!doc || !data || !people || !foes || !record(record(doc.procedures)?.talk)) return null;
  const level = record(list(levels)[0]);
  const maps: Found["maps"] = {};
  for (const [name, map] of Object.entries(record(level?.maps) ?? {})) {
    const things = list(record(map)?.things).flatMap((thing): Thing[] => {
      const it = record(thing);
      const at = list(it?.at);
      return it && named(it.type) && typeof at[0] === "number" && typeof at[1] === "number"
        ? [{ type: it.type, at: [at[0], at[1]], with: record(it.with) ?? {}, map: name }]
        : [];
    });
    maps[name] = { rows: list(record(map)?.map).filter((row): row is string => typeof row === "string"), things };
  }
  const tables = (value: unknown): Record<string, Json> =>
    Object.fromEntries(Object.entries(record(value) ?? {}).flatMap(([name, entry]) => (record(entry) ? [[name, record(entry)!]] : [])));
  return {
    doc,
    data,
    people: tables(people),
    foes: tables(foes),
    items: tables(data.items),
    lands: tables(data.lands),
    maps,
    start: named(level?.start) ? level.start : "",
  };
}

export const isRpg = (game: unknown, levels: unknown = []): boolean => tablesOf(game, levels) !== null;

/**
 * What is wrong between the tables and the maps of a role-playing game built on the template: what playing a few
 * steps cannot find, since it is met only by walking there. Nothing is said of a game that is not built on it.
 */
export function rpgProblems(game: unknown, levels: unknown): string[] {
  const found = tablesOf(game, levels);
  if (!found) return [];
  const { doc, data, people, foes, items, lands, maps } = found;
  const problems: string[] = [];
  const archetypes = record(doc.archetypes) ?? {};
  const legend = record(doc.legend) ?? {};
  const sheets = Object.keys(record(record(doc.assets)?.sheets) ?? {});
  const sounds = Object.keys(record(doc.sounds) ?? {});
  const endings = Object.keys(record(data.endings) ?? {});
  const names = Object.keys(maps);
  const things = Object.values(maps).flatMap((map) => map.things);
  const of = (type: string) => things.filter((thing) => thing.type === type);
  const where = (thing: Thing) => `the ${thing.type} at [${thing.at[0]}, ${thing.at[1]}] on the map '${thing.map}'`;
  const solidAt = (map: string, x: number, y: number): boolean => {
    const sign = maps[map]?.rows[y]?.[x];
    const kind = sign === undefined ? undefined : legend[sign];
    return (
      (named(kind) && record(record(archetypes[kind])?.components)?.solid === true) ||
      things.some(
        (thing) =>
          thing.type !== "hero" &&
          thing.map === map &&
          thing.at[0] === x &&
          thing.at[1] === y &&
          record(record(archetypes[thing.type])?.components)?.solid === true,
      )
    );
  };
  const inside = (map: string, x: unknown, y: unknown): boolean =>
    whole(x) && whole(y) && y >= 0 && y < (maps[map]?.rows.length ?? 0) && x >= 0 && x < (maps[map]?.rows[y]?.length ?? 0);

  if (names.length === 0)
    return [
      "levels.0.maps: a role-playing game's level has `maps` (each a `map` of rows and its `things`) and `start`, as in the template — this one has none",
    ];

  // The map every fight is on.
  if (!maps.arena)
    problems.push(
      `levels.0.maps: there is no map 'arena' — every fight travels there. Keep the template's: 11 rows of 15 'x' and one thing, { "type": "card", "at": [5, 0] }`,
    );
  else if (!maps.arena.things.some((thing) => thing.type === "card"))
    problems.push(`levels.0.maps.arena.things: the map 'arena' has no 'card' — the picture of what is fought. Add { "type": "card", "at": [5, 0] }`);

  // Where the play begins, and where a fallen hero wakes.
  const heroes = of("hero");
  if (heroes.length !== 1 || heroes[0]!.map !== found.start)
    problems.push(
      `levels.0: exactly one 'hero' must stand on the starting map '${found.start}' — there ${heroes.length === 1 ? `is one on '${heroes[0]!.map}'` : `are ${heroes.length}`}`,
    );
  const home = record(data.home);
  if (!home || !named(home.map) || !maps[home.map] || home.map === "arena")
    problems.push(`data.home.map: where a fallen hero wakes must be one of the level's maps — ${among(names.filter((name) => name !== "arena"))}`);
  else if (!inside(home.map, home.x, home.y) || solidAt(home.map, home.x as number, home.y as number))
    problems.push(
      `data.home: the cell (${String(home.x)}, ${String(home.y)}) on '${home.map}' is outside the map or on something solid — a fallen hero wakes there`,
    );

  // (The rules take the first map to be the one a fallen hero wakes on: begun elsewhere, the first fight would end on the wrong map.)
  if (home && named(home.map) && maps[home.map] && found.start !== "" && home.map !== found.start)
    problems.push(
      `data.home.map: '${home.map}' is not the starting map '${found.start}' — the game begins on the map a fallen hero wakes on: make \`levels.0.start\` and \`data.home.map\` the same map`,
    );
  // The music of a fight that has none of its own.
  if (Object.values(foes).some((foe) => foe.music === undefined) && !sounds.includes("fray"))
    problems.push(`sounds.fray: the fights loop the sound 'fray' (a foe without \`music\` of its own) and there is none — sounds: ${among(sounds)}`);
  // Every map has its music.
  const told = record(data.maps) ?? {};
  for (const name of names.filter((map) => map !== "arena")) {
    const music = record(told[name])?.music;
    if (!named(music)) problems.push(`data.maps.${name}: the map '${name}' has no entry here — add { "music": "<a sound>" }: the music looped there`);
    else if (!sounds.includes(music)) problems.push(`data.maps.${name}.music: there is no sound '${music}' — sounds: ${among(sounds)}`);
  }

  // Ways between maps.
  for (const door of of("door")) {
    const { to, tx, ty } = door.with;
    if (!named(to) || !maps[to] || to === "arena")
      problems.push(`${where(door)} leads to '${String(to)}', which is not a map of the level — maps: ${among(names.filter((name) => name !== "arena"))}`);
    else if (!inside(to, tx, ty)) problems.push(`${where(door)} arrives at (${String(tx)}, ${String(ty)}), outside the map '${to}'`);
    else if (solidAt(to, tx as number, ty as number))
      problems.push(
        `${where(door)} arrives at (${String(tx)}, ${String(ty)}) on '${to}', where something solid is: arrive on open ground beside the door back`,
      );
    else if (maps[to]!.things.some((thing) => thing.type === "door" && thing.at[0] === tx && thing.at[1] === ty))
      problems.push(`${where(door)} arrives on a door of '${to}': arrive on the cell beside it, or the player is sent straight back`);
  }

  // What stands on the maps is in the tables.
  for (const person of of("person"))
    if (!named(person.with.name) || !people[person.with.name])
      problems.push(`${where(person)} is named '${String(person.with.name)}', who is not in data.people — people: ${among(Object.keys(people))}`);
  for (const boss of of("boss")) {
    if (!named(boss.with.name) || !foes[boss.with.name])
      problems.push(`${where(boss)} is named '${String(boss.with.name)}', which is not in data.foes — foes: ${among(Object.keys(foes))}`);
    if (!named(boss.with.flag)) problems.push(`${where(boss)} has no \`flag\`: beaten, it must leave a flag (and be gone), or it stands there for ever`);
  }
  for (const chest of of("chest"))
    if (named(chest.with.item) && !items[chest.with.item])
      problems.push(`${where(chest)} holds '${chest.with.item}', which is not in data.items — items: ${among(Object.keys(items))}`);
  for (const gate of of("gate")) {
    const needs = gate.with.needs ?? "key";
    if (!named(needs) || !items[needs])
      problems.push(`${where(gate)} needs '${String(needs)}', which is not in data.items — items: ${among(Object.keys(items))}`);
  }

  // Ground where something is met.
  for (const [kind, archetype] of Object.entries(archetypes)) {
    const land = record(record(archetype)?.components)?.land;
    if (land !== undefined && (!named(land) || !lands[land]))
      problems.push(`archetypes.${kind}.components.land: '${String(land)}' is not in data.lands — lands: ${among(Object.keys(lands))}`);
  }
  for (const [name, land] of Object.entries(lands)) {
    const met = list(land.foes);
    if (met.length === 0) problems.push(`data.lands.${name}.foes: name at least one entry of data.foes that is met there`);
    for (const foe of met)
      if (!named(foe) || !foes[foe]) problems.push(`data.lands.${name}.foes: '${String(foe)}' is not in data.foes — foes: ${among(Object.keys(foes))}`);
  }
  // (The pictures a card shows: its sprite's, and those of its states — a second sheet of foes.)
  const cardView = record(record(archetypes.card)?.view);
  const frames = [cardView, ...list(cardView?.states).map(record)].flatMap((view) => Object.keys(record(record(view?.sprite)?.frames) ?? {}));
  for (const [name, foe] of Object.entries(foes)) {
    for (const field of ["hp", "atk", "def", "exp", "gold"]) if (typeof foe[field] !== "number") problems.push(`data.foes.${name}.${field}: must be a number`);
    if (frames.length > 0 && !frames.includes(String(foe.frame)))
      problems.push(
        `data.foes.${name}.frame: ${JSON.stringify(foe.frame)} is not a picture the 'card' shows — frames: ${frames.join(", ")}. A picture holds four (0 to 3): for more, attach a second picture and name its frames in a state of \`archetypes.card.view.states\`, as the guide tells`,
      );
    if (foe.music !== undefined && (!named(foe.music) || !sounds.includes(foe.music)))
      problems.push(`data.foes.${name}.music: there is no sound '${String(foe.music)}' — sounds: ${among(sounds)}`);
  }
  // What a fight goes by: spirit and skills, what a level gives, and what a foe does besides strike.
  const num = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
  const growth = record(data.growth) ?? {};
  const skills = Object.entries(record(data.skills) ?? {}).map(([name, skill]) => [name, record(skill) ?? {}] as const);
  if (record(doc.procedures)?.fight && record(doc.functions)?.skills) {
    if (!num(growth.sp) || growth.sp < 1) problems.push("data.growth.sp: the most spirit (SP) that can be held — a number, 6 in the template");
    const gifts = list(growth.choose).map(record);
    if (gifts.length === 0 || gifts.some((gift) => !named(gift?.name) || !["atk", "def", "hp"].some((field) => num(gift?.[field]))))
      problems.push(
        'data.growth.choose: what the player chooses from at each level — a list of at least one { "name", and one of "atk", "def", "hp": a number }',
      );
    for (const [name, skill] of skills) {
      const at = `data.skills.${name}`;
      if (!named(skill.name)) problems.push(`${at}.name: every skill has a name to show`);
      if (!num(skill.cost) || skill.cost < 1 || (num(growth.sp) && skill.cost > growth.sp))
        problems.push(`${at}.cost: the spirit it takes — a number from 1 to data.growth.sp (${String(growth.sp)}): more could never be held`);
      if (!(num(skill.times) && skill.times > 1) && skill.pierce !== true && !(num(skill.heal) && skill.heal > 0))
        problems.push(
          `${at}: a skill does one thing — "times": 2 (strikes so many times as hard), "pierce": true (strikes past the foe's defence) or "heal": 14`,
        );
    }
    for (const [name, foe] of Object.entries(foes)) {
      const heavy = record(foe.heavy);
      if (foe.heavy !== undefined && !(heavy && num(heavy.every) && heavy.every >= 2 && num(heavy.times) && heavy.times > 1 && named(heavy.says)))
        problems.push(
          `data.foes.${name}.heavy: { "every": 3, "times": 2, "says": "<what is seen as it gathers itself>" } — \`every\` 2 or more, \`times\` more than 1`,
        );
      const rage = record(foe.rage);
      if (foe.rage !== undefined && !(rage && num(rage.atk) && named(rage.says)))
        problems.push(`data.foes.${name}.rage: { "atk": 3, "says": "<what is seen as it rages>" } — its attack rises by \`atk\` once half its HP is gone`);
      if (foe.venom !== undefined && !(num(foe.venom) && foe.venom >= 1))
        problems.push(`data.foes.${name}.venom: the HP its venom takes every turn — a number, 1 or 2`);
    }
    // Whether it can be won at all: the fights worked out with every roll at its middle.
    problems.push(...balanceOf(found).problems);
  }
  // The hero, the townsfolk, the faces and the foes are pictures that were generated: shapes make none of them.
  const all = record(record(doc.assets)?.sheets) ?? {};
  const shown = [
    ...Object.values(people).map((person) => person.sheet),
    ...[cardView, ...list(cardView?.states).map(record)].map((view) => record(view?.sprite)?.sheet),
    ...["hero", "person"].map((kind) => record(record(record(archetypes[kind])?.view)?.sprite)?.sheet),
  ].filter(named);
  for (const sheet of new Set(shown))
    if (Array.isArray(record(all[sheet])?.draw))
      problems.push(
        `assets.sheets.${sheet}: the hero, the townsfolk, the faces and the foes are generated pictures, never \`draw\` — generate the picture as the guide tells, attach it with upload_image, and write its reference in \`src\` with the template's \`grid\``,
      );
  for (const [name, item] of Object.entries(items)) if (!named(item.name)) problems.push(`data.items.${name}.name: every item has a name to show`);

  // What people say, give, sell and end.
  const given = new Set<string>([
    ...of("boss")
      .map((boss) => boss.with.flag)
      .filter(named),
    ...Object.values(people).flatMap((person) =>
      list(person.talk)
        .map((entry) => record(entry)?.flag)
        .filter(named),
    ),
  ]);
  let ends = 0;
  for (const [name, person] of Object.entries(people)) {
    const talk = list(person.talk).map((entry) => record(entry) ?? {});
    const at = `data.people.${name}`;
    if (talk.length === 0) problems.push(`${at}.talk: give at least one entry — { "lines": [{ "text", "yomi" }] }`);
    if (person.sheet != null && (!named(person.sheet) || !sheets.includes(person.sheet)))
      problems.push(`${at}.sheet: there is no sheet '${String(person.sheet)}' — sheets: ${among(sheets)}; leave it out for somebody with no portrait`);
    talk.forEach((entry, i) => {
      const lines = list(entry.lines);
      if (lines.length === 0 || lines.some((line) => !named(record(line)?.text)))
        problems.push(`${at}.talk.${i}.lines: every entry has lines, each with its \`text\``);
      for (const field of ["needs", "lacks"] as const) {
        const flag = entry[field];
        if (flag != null && (!named(flag) || !given.has(flag)))
          problems.push(
            `${at}.talk.${i}.${field}: nothing gives the flag '${String(flag)}' — flags given (by a \`flag\` in talk, or by a boss beaten): ${among([...given])}`,
          );
      }
      if (entry.item != null && (!named(entry.item) || !items[entry.item]))
        problems.push(`${at}.talk.${i}.item: '${String(entry.item)}' is not in data.items — items: ${among(Object.keys(items))}`);
      if (entry.item != null && !named(entry.flag))
        problems.push(
          `${at}.talk.${i}: it gives an item and no \`flag\`, so it is given again every time — add a \`flag\`, and an entry above with \`needs\` of that flag for what is said afterwards`,
        );
      if (entry.gold != null && !named(entry.flag))
        problems.push(
          `${at}.talk.${i}: it gives gold and no \`flag\`, so it is given again every time — add a \`flag\`, and an entry above with \`needs\` of that flag`,
        );
      for (const sold of list(entry.shop))
        if (!named(sold) || typeof items[sold]?.price !== "number")
          problems.push(`${at}.talk.${i}.shop: '${String(sold)}' is not an entry of data.items with a \`price\``);
      if (entry.end != null) {
        ends++;
        if (!named(entry.end) || !endings.includes(entry.end))
          problems.push(`${at}.talk.${i}.end: there is no ending '${String(entry.end)}' in data.endings — endings: ${among(endings)}`);
      }
    });
    const last = talk.at(-1);
    if (last && (last.needs != null || last.lacks != null) && of("person").some((thing) => thing.with.name === name))
      problems.push(
        `${at}.talk: the last entry has \`needs\` or \`lacks\`, so ${name} says nothing at all to a player it does not fit — end the list with an entry that has neither`,
      );
  }
  if (ends === 0)
    problems.push(
      "data.people: nothing ends the game — give one entry of somebody's talk an `end` (the name of an entry of data.endings), behind a `needs` of the flag the last deed gives",
    );
  return problems;
}

type Fighter = { hp: number; maxHp: number; atk: number; def: number; level: number; sp: number; remedies: number[] };
type Told = { won: boolean; turns: number; left: number; used: number };
const amount = (value: unknown, otherwise = 0) => (typeof value === "number" && Number.isFinite(value) ? value : otherwise);

/**
 * A fight worked out with every roll at its middle (a blow's 0 to 2 is 1; no venom, nothing run from), the hero playing
 * as somebody who has understood it would: guarding the blow that was announced, mending when low, spending spirit on
 * the skill that does most. Not the play itself — an estimate that says when a fight cannot be won, or is no fight.
 */
function duel(hero: Fighter, foe: Json, skills: Json[], most: number): Told {
  const n = amount;
  const me = { ...hero, remedies: [...hero.remedies] };
  const heavy = record(foe.heavy);
  const rage = record(foe.rage);
  let foeHp = n(foe.hp, 1);
  let omen = false;
  let raged = false;
  let used = 0;
  for (let turn = 1; turn <= 200; turn++) {
    // The hero's turn.
    let guard = false;
    const known = skills.filter((skill) => me.level >= n(skill.level, 1) && me.sp >= n(skill.cost, 99));
    const plain = Math.max(1, me.atk + 1 - n(foe.def));
    const done = (skill: Json) => Math.max(1, me.atk * n(skill.times, 1) + 1 - (skill.pierce === true ? 0 : n(foe.def)));
    const blow = known.filter((skill) => skill.heal === undefined).sort((one, other) => done(other) - done(one))[0];
    const cure = known.find((skill) => n(skill.heal) > 0);
    if (omen) {
      guard = true;
      me.sp = Math.min(most, me.sp + 2);
    } else if (me.hp <= me.maxHp * 0.45 && me.remedies.length > 0) {
      me.hp = Math.min(me.maxHp, me.hp + me.remedies.pop()!);
      used++;
    } else if (me.hp <= me.maxHp * 0.45 && cure) {
      me.hp = Math.min(me.maxHp, me.hp + n(cure.heal));
      me.sp -= n(cure.cost);
    } else if (blow && done(blow) > plain * 1.25 && foeHp > plain) {
      foeHp -= done(blow);
      me.sp -= n(blow.cost);
    } else {
      foeHp -= plain;
      me.sp = Math.min(most, me.sp + 1);
    }
    if (foeHp <= 0) return { won: true, turns: turn, left: me.hp, used };
    // The foe's.
    if (rage && !raged && foeHp * 2 <= n(foe.hp)) raged = true;
    const power = n(foe.atk) + (raged ? n(rage?.atk) : 0);
    if (!omen && heavy && turn % Math.max(2, n(heavy.every, 3)) === 0) omen = true;
    else {
      const strike = Math.max(1, power * (omen ? n(heavy?.times, 1) : 1) + 1 - me.def);
      me.hp -= guard ? Math.ceil(strike / 2) : strike;
      omen = false;
    }
    if (me.hp <= 0) return { won: false, turns: turn, left: Math.max(0, foeHp), used };
  }
  return { won: false, turns: 200, left: foeHp, used };
}

/** What the fights come to: the hero as the game begins against its weakest foe, and a hero grown and equipped against each that must be beaten. */
function balanceOf(found: NonNullable<ReturnType<typeof tablesOf>>): { problems: string[]; notes: string[] } {
  const { doc, data, foes, items, people, maps } = found;
  const n = amount;
  const state = record(doc.state) ?? {};
  const growth = record(data.growth) ?? {};
  const skills = Object.values(record(data.skills) ?? {}).map((skill) => record(skill) ?? {});
  const most = n(growth.sp, 6);
  const heals = (names: unknown[]) => names.filter(named).flatMap((name) => (n(items[name]?.heal) > 0 ? [n(items[name]?.heal)] : []));
  const fresh: Fighter = {
    hp: n(state.hp, 1),
    maxHp: n(state.maxHp, 1),
    atk: n(state.atk),
    def: n(state.def),
    level: 1,
    sp: 0,
    remedies: heals(list(state.items)),
  };
  // Grown: five levels gained, choosing strength and life in turn; everything there is to wield and wear; three of the best remedy sold.
  const gifts = list(growth.choose).map((gift) => record(gift) ?? {});
  const strong = [...gifts].sort((one, other) => n(other.atk) - n(one.atk))[0] ?? {};
  const hale = [...gifts].sort((one, other) => n(other.hp) - n(one.hp))[0] ?? {};
  const LEVELS = 5;
  const sold = Object.values(people).flatMap((person) => list(person.talk).flatMap((entry) => list(record(entry)?.shop)));
  const remedy = Math.max(0, ...heals(sold));
  const worn = Object.values(items);
  const maxHp = n(state.maxHp, 1) + LEVELS * n(growth.hp) + 2 * n(hale.hp);
  const ripe: Fighter = {
    hp: maxHp,
    maxHp,
    atk: n(state.atk) + LEVELS * n(growth.atk) + 3 * n(strong.atk) + worn.reduce((sum, item) => sum + n(item.atk), 0),
    def: n(state.def) + LEVELS * n(growth.def) + 3 * n(strong.def) + 2 * n(hale.def) + worn.reduce((sum, item) => sum + n(item.def), 0),
    level: 1 + LEVELS,
    sp: Math.floor(most / 2),
    remedies: remedy > 0 ? [remedy, remedy, remedy] : [],
  };
  const problems: string[] = [];
  const notes: string[] = [];
  const met = [...new Set(Object.values(found.lands).flatMap((land) => list(land.foes).filter(named)))].filter((name) => foes[name]);
  if (met.length > 0 && met.every((name) => !duel(fresh, foes[name]!, skills, most).won))
    problems.push(
      `data.foes: none of the foes met by chance (${met.join(", ")}) can be beaten by the hero as the game begins (${fresh.maxHp} HP, attack ${fresh.atk}, defence ${fresh.def}) — the first land's foes fall in three or four blows and leave the hero standing: lower their \`hp\` and \`atk\``,
    );
  const guarded = [
    ...new Set(Object.values(maps).flatMap((map) => map.things.filter((thing) => thing.type === "boss").map((thing) => thing.with.name))),
  ].filter((name): name is string => named(name) && !!foes[name]);
  for (const name of guarded) {
    const foe = foes[name]!;
    const told = duel(ripe, foe, skills, most);
    const atOnce = duel(fresh, foe, skills, most).won;
    if (!told.won)
      problems.push(
        `data.foes.${name}: it cannot be beaten — a hero of level ${ripe.level} with everything there is to wield and wear (${ripe.maxHp} HP, attack ${ripe.atk}, defence ${ripe.def}) and three remedies, guarding its heavy blows, falls after ${told.turns} turns with ${told.left} of its ${n(foe.hp)} HP left. Lower its \`hp\` or \`atk\`, or sell something stronger`,
      );
    else if (foe.boss === true && (told.turns <= 4 || atOnce))
      notes.push(
        ` Note: ${name} is no fight — ${atOnce ? "the hero beats it as the game begins" : `a grown hero beats it in ${told.turns} turns`}. A boss lasts eight to twelve turns, long enough for its heavy blow to come twice: raise its \`hp\`.`,
      );
    if (foe.boss === true && foe.heavy === undefined)
      notes.push(
        ` Note: ${name} only trades blows. Give a boss \`heavy\` (it gathers itself, and strikes twice as hard the turn after: the turn to guard) and \`rage\`, as the template's has — that is what makes its fight one to think in.`,
      );
  }
  const same = Object.values(foes).every((foe) => foe.heavy === undefined && foe.rage === undefined && foe.venom === undefined && n(foe.def) < 3);
  if (Object.keys(foes).length >= 3 && same)
    notes.push(
      " Note: every foe is fought the same way. Give some a nature of their own: a hard shell (`def` 4 or 5, so a skill that pierces is the answer), `venom`, a `heavy` blow to guard against.",
    );
  if (skills.length === 0)
    notes.push(
      " Note: there are no skills (`data.skills`), so spirit buys nothing and guarding is all it is for. Keep three: a heavy blow, one that pierces, one that heals.",
    );
  return { problems, notes };
}

const MIN_MAPS = 3;
const MIN_PEOPLE = 5;
const MIN_FOES = 4;

/** A word more about a role-playing game that passed: what would make it more of one. */
export function rpgNotes(game: unknown, levels: unknown): string {
  const found = tablesOf(game, levels);
  if (!found)
    return " Note: this is not built on the RPG template (tables in `data.people` and `data.foes`, the procedure `talk`), so its maps and tables could not be checked against each other. Build it on the template in the guide unless the user asked for something else.";
  const { people, foes, maps, items } = found;
  const places = Object.keys(maps).filter((name) => name !== "arena");
  const things = Object.values(maps).flatMap((map) => map.things);
  const count = (type: string) => things.filter((thing) => thing.type === type).length;
  const lines = Object.values(people).flatMap((person) => list(person.talk).flatMap((entry) => list(record(entry)?.lines).map((line) => record(line) ?? {})));
  const silent = lines.filter((line) => !named(line.yomi)).length;
  const sells = Object.values(people).some((person) => list(person.talk).some((entry) => list(record(entry)?.shop).length > 0));
  const worn = Object.values(items).filter((item) => typeof item.atk === "number" || typeof item.def === "number").length;
  // The machine's own words left in English in a game told in another language.
  const doc = found.doc;
  const told = lines.some((line) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(String(line.text ?? "")));
  const machine = JSON.stringify([doc.rules, doc.procedures, doc.controls, doc.hud]);
  const left = [
    "bars the way",
    "You strike the",
    "hits you for",
    "is beaten",
    "You received",
    "You slip away",
    "'Fight'",
    "'Run'",
    "'Guard'",
    "You brace yourself",
    "Which skill",
    "What grows most",
    "Nothing today",
    "You have {gold} gold",
  ].filter((words) => machine.includes(words));
  return [
    told && left.length > 0
      ? ` Note: the people speak another language, but the game's own words are still in English (${left
          .slice(0, 4)
          .map((words) => `"${words.replaceAll("'", "")}…"`)
          .join(
            ", ",
          )}${left.length > 4 ? ", and more" : ""}). Translate every text of \`say\` and \`ask\`, every label and the words in quotes inside \`{…}\` in \`rules\`, \`procedures\`, \`controls\` and \`hud\` — the words only.`
      : "",
    silent > 0 ? ` Note: ${silent} of the ${lines.length} lines people say have no \`yomi\`, so they are read in silence. Write \`yomi\` for every line.` : "",
    places.length < MIN_MAPS
      ? ` Note: it has ${places.length} map${places.length === 1 ? "" : "s"}. A role-playing game here has a town, the country around it and a place to dare (a cave, a tower) — ${MIN_MAPS} maps at least, 4 or 5 for a quest of any length.`
      : "",
    Object.keys(people).length < MIN_PEOPLE
      ? ` Note: only ${Object.keys(people).length} people can be talked to. A town is alive with people: ${MIN_PEOPLE} at the least, each with something of their own to say — a hint, a rumour, a worry — and some who say something new once the quest has moved on (\`needs\`).`
      : "",
    Object.keys(foes).length < MIN_FOES
      ? ` Note: only ${Object.keys(foes).length} kinds of foe. Give each land two of its own, stronger the farther from town, and a boss: ${MIN_FOES} at least.`
      : "",
    count("boss") === 0
      ? " Note: nobody must be fought (no thing of type `boss`). A quest ends in a fight the player has grown toward: put a boss at the far end of the last map, behind a gate."
      : "",
    !sells
      ? " Note: nobody sells anything (no `shop` in anybody's talk). Gold is only worth earning if it buys something: a remedy, and something to wear that makes the next land survivable."
      : "",
    sells && worn === 0
      ? " Note: no item has `atk` or `def`. Sell at least one thing to wield and one to wear: buying them is how a player feels stronger."
      : "",
    ...(record(found.doc.functions)?.skills ? balanceOf(found).notes : []),
    count("chest") === 0 ? " Note: there are no chests. Hide two or three off the straight way: a reason to walk the whole map." : "",
  ].join("");
}

export const RPG_INSTRUCTIONS = [
  "This is the MulmoGames RPG Maker: it makes one kind of work — an original role-playing game: a hero walking maps seen from above (a town, the country, a cave), people to talk to who say something new as the quest moves on, a shop, chests, a locked gate, foes met by chance and fought turn by turn (strike, guard, a skill, a remedy, run), levels gained with something chosen at each, a boss whose heavy blow must be guarded, and an ending. The game is pure data (MulmoGameScript), played by the MulmoGames engine inside this conversation.",
  "When the user asks for an RPG, a role-playing game, a quest or an adventure with fights while this is connected, make it here and show it with play_game — never as raw HTML, a canvas or custom code, and never as text alone.",
  "How to make one: 1) call get_authoring_guide once and follow it closely — it holds a complete RPG to copy: keep its rules, procedures, functions, state and controls exactly and write only the tables of data (people, foes, skills, growth, items, lands, maps, endings), the level's maps, the pictures and the sounds; 2) plan before writing: a premise and what the quest is for, 3 to 5 maps, 5 to 8 people, 4 to 8 foes and a boss, what is sold, and the flags that move the quest on; 3) generate the four pictures, each square — the hero's walk (a 4×4 grid: four ways faced, four steps each), four townsfolk (2×2), four faces (2×2), four foes (2×2) — and attach each with upload_image; 4) write the maps row by row and count each row's length; 5) call check_game and mend everything it reports, notes included; 6) show it with play_game; 7) share_game only when the user asks.",
  "The lines people say are spoken by the player's own browser, inside this conversation too: the voice is made ready from the moment the game is shown (its model is fetched once, which takes a minute or so the first time). Write `yomi` for every line somebody says, and tell the user in a line that the voices begin shortly.",
  "The hero, the townsfolk, the faces and the foes are always generated pictures attached with upload_image — never drawn with `draw`, however short the request: check_game refuses one that is drawn. Generate the four pictures before writing the script.",
].join("\n");

export const RPG_FIRST = [
  "# Writing a role-playing game",
  "",
  "A role-playing game here is always the same small machine and the world it runs. **Copy the template below whole. Keep `rules`, `procedures`, `functions`, `controls`, `camera`, `outcomes`, `hud`, `music`, `kits` and the names in `state` exactly as they are** — they run any such game — and write your own: `id`, `title`, `description`, `howToPlay`, `data` (every table), the level's `maps` (and its `title` and `author`), `assets.sheets`, `sounds`, `voices`, `theme` (colours and font), and the ground in `archetypes` and `legend` — the template's kinds of ground may be recoloured, renamed, removed or added to. In `state` only what the hero begins with is yours: `hp` and `maxHp`, `atk`, `def`, `gold`, and `items` (names of entries of `data.items`; the template begins with one `herb`). The level's `game` is the game's `id`.",
  "",
  "**The words the rules themselves show** — the texts of `say` and `ask` in `rules` and `procedures` ('You strike the {foe} for {d}.'), the choices' labels ('Fight', 'Run', 'Nothing today'), the button's label and the `hud` labels — are in English. Where the game is in another language, translate each of them in place: the words only, in whatever order the language wants them, keeping every `{…}` and every name inside it as it is, and nothing else of the rule. A gate's `says` and the words in quotes inside a `{…}` (`' Attack rises by '`, `'Nothing today'`, `' gold'`) are such words too. check_game notes English left in a game told in another language.",
  "",
  "## The maps",
  "",
  "The level has `start` (the map the hero begins on) and `maps`: each a `map` — rows of signs from `legend`, every row of one map the same length — and its `things`. Keep the map `arena` exactly as it is: every fight is there.",
  "",
  "- **Ground** is a sign of the `legend`, an archetype with a tile of the sheet `tiles`. `solid: true` cannot be walked on (trees, water, walls, rock). Ground with `land: '<name>'` is where foes are met: the name of an entry of `data.lands`. A town's ground has no `land`. Add ground of your own (sand, snow, a floor of boards) as an archetype, a sign in `legend` and one more cell drawn in `tiles`.",
  "- **Close every map with solid ground** all round, except where a `door` stands. A town is 14 to 20 across and 10 to 14 down; the country is larger (20 to 30 across); a cave is passages one cell wide with a few rooms. Leave a clear way from every door to everything the quest needs.",
  '- `{ "type": "hero", "at": [x, y] }` — once, on the starting map. `at` is [column, row] from 0.',
  '- `{ "type": "door", "at": [x, y], "with": { "to": "<map>", "tx": x, "ty": y } }` — stepping on it goes to the cell (`tx`, `ty`) of the map `to`. **Arrive on open ground beside the door that leads back, never on it.** Put a door in the gap of a map\'s edge; every map has a door back.',
  '- `{ "type": "person", "at": [x, y], "with": { "name": "<an entry of data.people>", "look": 1 } }` — walked into, they talk. `look` is their small picture on the map, a cell of the sheet `folk` (0 to 3); two people may share one.',
  '- `{ "type": "chest", "at": [x, y], "with": { "gold": 12, "item": "herb" } }` — walked into, it gives them (`item` may be `""`) and is gone.',
  '- `{ "type": "gate", "at": [x, y], "with": { "needs": "key", "says": "An iron gate. It is locked." } }` — opens for whoever carries the item `needs`. Put it in a passage one cell wide, so that there is no way round.',
  '- `{ "type": "spring", "at": [x, y] }` — stepped on, it heals. One in the town.',
  '- `{ "type": "boss", "at": [x, y], "with": { "name": "<an entry of data.foes>", "flag": "<a flag>" } }` — walked into, it says what `data.people` has under the same name (if anything) and is fought; beaten, it is gone and the player has the flag.',
  "",
  "check_game reads the maps against the tables: every door must lead to a map and arrive on open ground, every person, boss, chest and gate must name something in the tables.",
  "",
  "## The tables: `data`",
  "",
  "- `home` — `{ map, x, y }`: where the hero wakes, healed and with half their gold, after falling in a fight. The town, beside the spring — on the level's `start` map, where the game begins.",
  "- `maps` — one entry for every map but `arena`: `{ music }`, the name of the sound looped there.",
  "- `lands` — `{ danger, foes }`: `danger` is the chance in a hundred that a step there meets something (5 to 8: more is a chore), `foes` the names of those met. Each land has its own, stronger the farther from town.",
  '- `foes` — by name: `{ hp, atk, def, exp, gold, frame }`, `frame` its picture in the sheet `foes` (0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right). `boss: true` cannot be run from; `music` names a sound for that fight alone. **A foe may have a nature of its own**, so that one way of fighting does not beat them all: a hard shell (`def` 4 or 5: a plain blow does 1 or 2, a skill that pierces does its all); `venom: 1` (its blow may poison: so many HP every turn until a remedy or a healing skill is used); `heavy: { every: 3, times: 2, says: "The Moth King spreads its wings wide…" }` (every third turn it does not strike but is seen to gather itself — `says` — and the turn after strikes twice as hard: the turn to guard); `rage: { atk: 3, says: "…" }` (half beaten, its attack rises). Give at least two foes a nature, and the boss `heavy` and `rage`.',
  "- `items` — by a short name: `{ name, price }` and what it is: `heal` (so many HP; used up, in a fight or with the Heal button), `atk` or `def` (worn from the moment it is had; bought once), or neither (a key, a letter: something a gate `needs` — given by somebody's talk or found in a chest). Leave `price` out of what is never sold.",
  "- `people` — by the name shown: `{ sheet, frame, talk }`. `sheet` and `frame` are their portrait (the sheet `faces`, 0 to 3; leave both out for nobody's face). `talk` is a list tried from the top: the first entry whose `needs` (a flag the player has) and `lacks` (a flag they have not) both hold is said. An entry is `{ needs?, lacks?, lines, flag?, item?, gold?, heal?, shop?, end? }`: `lines` are `[{ text, yomi }]`, one or two sentences each; then `flag` is remembered, `item` and `gold` are given, `heal: true` mends, `shop` (a list of item names) offers them for sale, `end` (the name of an entry of `endings`) ends the game. **The last entry has no `needs` or `lacks`** — what they say to anybody. **An entry that gives an `item` or `gold` has a `flag`**, and an entry above it with `needs` of that flag says what they say afterwards: otherwise it is given again every time. One entry may do several of these at once. Somebody fought (a `boss`) has an entry here too, by the same name, for what they say before the fight: lines only.",
  '- `endings` — by name, the words shown as the game ends: `"home": "The Quiet Mill — the wheel turns again."`',
  "- `growth` — what every level adds (`hp`, `atk`, `def`), how fast levels come (`exp`: level × level × this is the experience the next one takes), the most spirit that can be held (`sp`), and `choose`: what the player picks one of at each level — `[{ name, atk }, { name, def }, { name, hp }]`, each a way to grow (strength, guard, life), with names of your world.",
  "- `skills` — what spirit (SP) is spent on in a fight, by a short name: `{ name, cost, level? }` and one thing it does — `times: 2` (strikes twice as hard), `pierce: true` (strikes past the foe's defence) or `heal: 14`. `level` is the level it is learnt at (left out: known from the start). Keep three, renamed for your world. Spirit comes from fighting (1 a blow) and from guarding (2), and is kept from one fight to the next.",
  "",
  "**A fight is five choices**: strike; guard (the blow that comes is halved, and spirit gathers); a skill; a remedy; run. It is worth thinking in only if the foes differ — see `foes` above.",
  "",
  "**Somebody who stands in the way** is a `boss` thing, and need not be the last one: put an ordinary strong foe (without `boss: true`, so it can be run from) before a chest or on a bridge — seen from afar, fought when the player chooses to, gone once beaten. Two or three of these and fewer fights by chance make a map a place of decisions.",
  "",
  "**The quest is flags.** In the template: Odda's last entry gives the key and the flag `asked`; the boss beaten gives `spark`; Odda's first entry `needs: 'spark'` and has `end`. Write yours the same way and longer: somebody who will not help until something is brought (`needs`), a second gate with a second key from a chest, a rumour that changes once the boss has fallen.",
  "",
  "## How strong",
  "",
  "The hero begins with what `state` says (22 HP, attack 5, defence 1) and each level adds `growth` and one of `growth.choose`. A blow does the striker's `atk`, plus 0 to 2, less the other's `def`, and never less than 1; guarded, half. So that it can be won and is not won at once:",
  "",
  "- The first land's foes: 6 to 10 HP, `atk` 4 or 5, `def` 0, 2 or 3 `exp`, 4 to 6 gold — three or four blows to beat, and three fights can be survived on the way back to the spring.",
  "- Each land farther on: about half as much again of everything.",
  "- What is sold costs four to eight fights' gold; a weapon adds 3 to 5 `atk`, something worn 2 or 3 `def`, a remedy heals 15 and costs two fights' gold.",
  "- The boss: 80 to 110 HP, `atk` 8 to 10, `def` 2 or 3, `heavy` every third turn and `rage` — eight to twelve turns at level 4 or 5 with what the shop sells and two or three remedies, lost by whoever does not guard. check_game works the fights out and says when one cannot be won or is over at once.",
  "",
  "## The pictures",
  "",
  "- **Four pictures are generated**, all in one style, each square (1024×1024): the hero walking, the townsfolk, the faces, the foes. **The ground and the things on a map are drawn by the script** (the sheets `tiles` and `things`: `draw`, a list of cells of shapes — see the reference below): keep the template's, recolour them for your world, and add a cell for each new kind of ground.",
  '- **A figure that stands on a map or in a fight is cut out of its picture** (`"cutout": true` on the sheets `hero`, `folk` and `foes`): whatever plain colour is around it in its cell is made see-through. So ask for **one flat background colour that the figure does not wear** — plain magenta (#ff00ff) is safe — with no shadow on the ground, no gradient, no border and no lines between the cells.',
  '- **The hero walking** (`assets.sheets.hero`, `"grid": [4, 4]`): ask for *a sprite sheet of one character for a top-down role-playing game, seen from a little above, in a 4×4 grid of sixteen equal square cells. Row 1: walking toward the viewer. Row 2: walking to the left. Row 3: walking to the right. Row 4: walking away, seen from behind. In each row, four steps of a walk: standing, left foot forward, standing, right foot forward. The same character, the same size and at the same place in every cell, whole from head to feet, centred, filling most of its cell.* The rules face the hero the way they are sent and play the row while they move; the first cell of a row is the hero at rest.',
  "- **The townsfolk** (`assets.sheets.folk`, `\"grid\": [2, 2]`): one picture of four different people standing, facing the viewer, each whole from head to feet and centred in its quarter, in the hero's size and style. A person's `look` (0 to 3) says which.",
  '- **The faces**: generate one square picture (1024×1024) of four portraits in a 2×2 grid of four equal quarters — the four who speak most (the boss among them, if it speaks) — each head and shoulders on a plain background, no text, no frame lines. Attach it with `upload_image` and put the reference in `assets.sheets.faces.src`, with `"grid": [2, 2]`. For more than four, a second picture is a second sheet (`faces2`), named by those people\'s `sheet`.',
  '- **The foes**: one square picture (1024×1024) of four creatures in a 2×2 grid, each whole and centred in its quarter on the flat background colour, in one style, no text. Attach it and put the reference in `assets.sheets.foes.src` with `"grid": [2, 2]` and `"cutout": true`. For more than four, attach a second picture as the sheet `foes2`, give those foes `frame` 4 to 7, and add to `archetypes.card.view` the states `"states": [{ "when": "it.frame >= 4", "sprite": { "sheet": "foes2", "by": "frame", "frames": { "4": 0, "5": 1, "6": 2, "7": 3 } } }]` (name only the frames that are there).',
  "- **One style, repeated**: decide the art style once (for example: 'storybook gouache, warm earth colours, soft edges') and put the very same words in all four prompts, with the hero described in the same words wherever they appear. Keep words of the place (a harbour, a desert, lanterns, a sky) out of all four prompts: with them the generator paints scenery inside each cell, and nothing can be cut out. A transparent background (PNG) is as good as the flat colour, where the generator gives one.",
  "- Each a PNG, JPEG or WebP of at most 1 MB: ask for JPEG. An address of the internet in `src` shows nothing.",
  "- **None of the four is ever drawn with `draw`**: shapes make a face of a dozen blots, and check_game refuses it. Generate the four pictures first, before the script is written, whether or not the user spoke of pictures.",
  "",
  "## The voices, the music and the sounds",
  "",
  "- Cast everybody who speaks in `voices` (the presets are listed below), by the same name as in `data.people`. Voices speak Japanese and English: write the game in the user's language, and where that is neither, write it without `yomi` and say that it will be read, not heard.",
  "- **Write `yomi` on every line of `data.people`.** What the machine says itself (blows, gold, levels) is read in silence.",
  "- Every map has its own looping `jingle` in `data.maps`, the fights have `fray`, and the boss has its own (`data.foes.<name>.music`). **Compose them for this world** — a melody of its own, not the template's notes under another name; 16 or 32 beats, `fadeOut: 0`, `gain` about 0.2.",
  "- Keep the short sounds the rules play — `talk`, `door`, `foe`, `hit`, `hurt`, `win`, `heal`, `coin` — under those names; change how they sound if you like.",
  "",
  "## Before you show it",
  "",
  "- An original world: its own title, people, places and creatures — not a retelling of an existing game.",
  "- Walk your own maps once in your head: from the hero to the one who gives the quest, to the shop, out of the door, across the country, through the gate to the boss, and back. Is every row of a map the same length? Does every door arrive beside the door back?",
  "- Call check_game, mend everything it reports, then play_game.",
].join("\n");

/** The parts of the whole guide a role-playing game is written from. */
const SECTIONS = ["### Lines that are spoken", "### Pictures the script draws", "## Sounds"];

/** What an assistant writes a role-playing game from: how one is made, a whole one to copy, and the parts of the guide it draws on. */
export function rpgGuide(whole: string): string {
  return [
    RPG_FIRST,
    "## The template: a whole role-playing game",
    "The game document:",
    "```json\n" + JSON.stringify(RPG_TEMPLATE.game) + "\n```",
    "Its one level:",
    "```json\n" + JSON.stringify(RPG_TEMPLATE.levels[0]) + "\n```",
    "(The `src` of `hero`, `folk`, `faces` and `foes` are placeholders: replace each with a reference from upload_image.)",
    "# Reference",
    ...SECTIONS.map((heading) => sectionOf(whole, heading).replace(/^#+ /, "## ")),
  ].join("\n\n");
}
