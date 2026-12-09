// The RPG maker at /mcp/rpg: what it tells a host it is, the game it gives to be copied — which must itself load, be
// played to its end by a scripted hero and pass its own check — and what it finds wrong between a game's maps and
// its tables.
import { describe, expect, test } from "vitest";
import { check, type Store } from "../share/api.ts";
import { MAKERS, RPG, serve, type McpEnv } from "../share/mcp.ts";
import { isRpg, RPG_TEMPLATE, rpgGuide, rpgNotes, rpgProblems } from "../share/rpg.ts";
import { loadGame, loadLevel, replay, resolveView } from "../src/index.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { oauth } from "../share/oauth.ts";
import { Hero } from "./bots-rpg.ts";
import { database } from "./sqlite.ts";

function memory(): Store {
  const kept = new Map<string, string>();
  return {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
  };
}
const WHOLE = readFileSync(join(import.meta.dirname, "..", "docs", "AUTHORING.md"), "utf8");
const env = (): McpEnv => ({
  GAMES: memory(),
  SHARE_WITHOUT_SIGN_IN: "1",
  guide: async () => WHOLE,
  view: async () => "<!doctype html><html><body></body></html>",
});
const rpc = async (e: McpEnv, method: string, params: unknown = {}) => {
  const response = await serve(
    new Request("https://games.example/mcp/rpg", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }),
    e,
    RPG,
  );
  return ((await response.json()) as { result: any }).result;
};
const tool = (e: McpEnv, name: string, args: unknown) => rpc(e, "tools/call", { name, arguments: args });
const template = (): { game: any; levels: any[] } => JSON.parse(JSON.stringify(RPG_TEMPLATE));
/** The problems of the template with something changed. */
const wrong = (change: (bundle: { game: any; levels: any[] }) => void): string => {
  const bundle = template();
  change(bundle);
  return rpgProblems(bundle.game, bundle.levels).join("\n");
};

describe("the RPG maker", () => {
  test("it says it makes role-playing games, and every tool says what it is for one", async () => {
    const said = await rpc(env(), "initialize", { protocolVersion: "2025-06-18" });
    expect(said.serverInfo).toMatchObject({ name: "mulmogames-rpg", title: "MulmoGames RPG Maker" });
    expect(said.instructions).toMatch(/RPG Maker[\s\S]*get_authoring_guide[\s\S]*2×2[\s\S]*upload_image[\s\S]*check_game[\s\S]*play_game/);
    expect(said.instructions).toMatch(/share_game only when the user asks/);
    expect(said.instructions).not.toMatch(/sound novel/i);
    const { tools } = await rpc(env(), "tools/list");
    expect(tools.map((t: { name: string }) => t.name)).toEqual(["get_authoring_guide", "upload_image", "check_game", "play_game", "share_game", "show_game"]);
    for (const t of tools) expect(`${t.title} ${t.description}`).toMatch(/RPG|role-playing/);
    expect(MAKERS.map((maker) => maker.path)).toEqual(["/mcp", "/mcp/novel", "/mcp/rpg"]);
  });

  test("its guide is a game to copy and the parts of the whole guide it draws on, and nothing of other games", async () => {
    const guide = (await tool(env(), "get_authoring_guide", {})).content[0].text as string;
    expect(guide).toBe(rpgGuide(WHOLE));
    expect(guide).toMatch(/^# Writing a role-playing game/);
    expect(guide).toContain(JSON.stringify(RPG_TEMPLATE.game));
    expect(guide).toContain(JSON.stringify(RPG_TEMPLATE.levels[0]));
    for (const heading of ["## Lines that are spoken", "## Pictures the script draws", "## Sounds"]) expect(guide).toContain(`\n${heading}\n`);
    expect(guide).not.toMatch(/Kit `physics`|## Camera|## Two players at once/);
  });

  test("the game it gives to be copied loads, passes its own check, and a scripted hero plays it to its end", async () => {
    expect(check(template())).toMatchObject({ ok: true });
    expect(isRpg(RPG_TEMPLATE.game, RPG_TEMPLATE.levels)).toBe(true);
    expect(rpgProblems(RPG_TEMPLATE.game, RPG_TEMPLATE.levels)).toEqual([]);
    // (What is said of it: it is a sample, with few people.)
    expect(rpgNotes(RPG_TEMPLATE.game, RPG_TEMPLATE.levels)).toMatch(/^ Note: only 4 people can be talked to\.[^N]*$/);

    const game = loadGame(template().game);
    const level = loadLevel(game, template().levels[0]);
    const bot = new Hero(game, level);
    expect(bot.state.vars.here).toBe("village");
    // Asked: the key is given once, and what is said afterwards is something else.
    bot.go(bot.where("person", "Odda"));
    expect(bot.state.vars).toMatchObject({ items: ["herb", "key"], flags: ["asked"] });
    expect(bot.said.at(-1)).toBe("You received the Cave Key.");
    bot.go(bot.where("person", "Odda"));
    expect(bot.state.vars.items).toEqual(["herb", "key"]);
    expect(bot.said.at(-1)).toMatch(/^The Reed Cave lies east/);
    // Out of the door: the place is known by its name, for its music.
    bot.go({ x: 7, y: 10 });
    expect(bot.state.map).toBe("moor");
    expect(bot.state.vars.here).toBe("moor");
    expect(bot.at()).toEqual({ x: 3, y: 1 });
    // Levels and gold are earned on the moor, with the spring for wounds.
    for (let lap = 0; bot.num("level") < 4 || bot.num("gold") < 62; lap++) {
      expect(lap, "earning levels and gold").toBeLessThan(400);
      if (bot.state.map === "village") {
        bot.go(bot.where("spring"));
        bot.go({ x: 7, y: 10 });
      }
      bot.go(lap % 2 === 0 ? { x: 9, y: 1 } : { x: 6, y: 2 });
      if (bot.state.map === "moor" && bot.num("hp") < 12) bot.go({ x: 3, y: 0 });
    }
    // (A fight was on a map of its own, with the picture of what was fought, and came back to where it began.)
    expect(bot.said.some((line) => /^A (Burr Hopper|Mire Lamp) bars the way!$/.test(line))).toBe(true);
    expect(Object.keys(bot.state.stash)).toContain("arena");
    expect(bot.state.vars.fighting).toBe(0);
    if (bot.state.map === "moor") bot.go({ x: 3, y: 0 });
    // What is worn counts from the moment it is bought, and is bought once.
    const before = { atk: bot.num("atk"), def: bot.num("def") };
    bot.go(bot.where("person", "Fenn"), "Ash Staff");
    bot.go(bot.where("person", "Fenn"), "Felt Coat");
    expect({ atk: bot.num("atk"), def: bot.num("def") }).toEqual({ atk: before.atk + 4, def: before.def + 2 });
    bot.go(bot.where("person", "Fenn"), "Ash Staff");
    expect(bot.said.at(-1)).toBe("You already have the Ash Staff.");
    bot.go(bot.where("person", "Fenn"), "Herb");
    bot.go(bot.where("spring"));
    expect(bot.num("hp")).toBe(bot.num("maxHp"));
    // Through the gate with the key, to the one who must be fought.
    bot.go({ x: 7, y: 10 });
    bot.go({ x: 18, y: 11 });
    expect(bot.state.map).toBe("cave");
    bot.go({ x: 12, y: 6 });
    expect(bot.said).toContain("The Cave Key turns. The gate grinds open.");
    bot.go(bot.where("boss", "Moth King"));
    expect(bot.said).toContain("The spark is mine. Its warmth is mine. Turn back.");
    expect(bot.has("spark"), bot.said.slice(-6).join(" / ")).toBe(true);
    expect(bot.state.map).toBe("cave");
    expect(bot.state.entities.some((entity) => entity.type === "boss" && entity.c.name === "Moth King")).toBe(false);
    // The fight with it was one to think in: it gathered itself and the hero guarded, it raged, a skill was spent — and a level gained asked what should grow.
    for (const words of ["The Moth King spreads its wings wide…", "You brace yourself.", "The Moth King shrieks, and the dust on its wings burns red!"])
      expect(bot.said).toContain(words);
    expect(bot.said.some((line) => /^The Moth King strikes with all its might: \d+! Your guard takes half of it\.$/.test(line))).toBe(true);
    expect(bot.said.some((line) => /^Heavy Blow! The Moth King takes \d+\.$/.test(line))).toBe(true);
    expect(bot.said).toContain("You reach level 2. What grows most?");
    expect(bot.said).toContain("You learn Needle Thrust.");
    // Home, where it ends.
    bot.go({ x: 1, y: 1 });
    bot.go({ x: 3, y: 0 });
    bot.go(bot.where("person", "Odda"));
    expect(bot.state.outcome).toEqual({ result: "end", message: "The Quiet Mill — the wheel turns, and the valley has its bread again." });
    expect(replay(game, level, bot.log)).toEqual(bot.state);
  });

  test("a line is said in its speaker's voice with their face; in a fight the hero is not seen and the foe's picture is", () => {
    const game = loadGame(template().game);
    const level = loadLevel(game, template().levels[0]);
    const bot = new Hero(game, level);
    bot.send({ type: "input.move", dir: "left" });
    bot.send({ type: "input.move", dir: "left" });
    bot.send({ type: "input.move", dir: "up" });
    bot.send({ type: "input.move", dir: "up" });
    bot.send({ type: "input.move", dir: "left" });
    // Walked into, she is not passed — and the hero faces her: the row of the walk that is shown.
    expect(
      resolveView(
        game,
        bot.state,
        bot.state.entities.find((entity) => entity.type === "hero")!,
      ).sprite,
    ).toMatchObject({
      sheet: "hero",
      frames: [4, 5, 6, 7],
      animate: "moving",
    });
    expect(bot.state.messages[0]).toMatchObject({ who: "Odda", voice: "Odda", portrait: { sheet: "faces", frame: 0 }, yomi: expect.stringMatching(/^en-US /) });
    bot.settle();
    // Walk the moor until something is met.
    bot.go({ x: 7, y: 10 });
    for (let step = 0; bot.state.vars.fighting !== 1; step++) {
      expect(step).toBeLessThan(400);
      bot.send({ type: "input.move", dir: step % 2 === 0 ? "right" : "left" });
      if (bot.at().x < 6) bot.send({ type: "input.move", dir: "right" });
    }
    expect(bot.state.map).toBe("arena");
    const drawn = (type: string) =>
      resolveView(
        game,
        bot.state,
        bot.state.entities.find((entity) => entity.type === type)!,
      );
    expect(drawn("hero").opacity).toBe(0);
    const foe = bot.state.vars.foe as string;
    expect(drawn("card").sprite).toMatchObject({ sheet: "foes", frames: [RPG_TEMPLATE.game.data.foes[foe as "Mire Lamp"].frame] });
    // Fallen, the hero wakes at home, whole, with half the gold — the game does not end.
    const fallen = dispatchUntilFallen(bot);
    expect(fallen.state.outcome).toBeNull();
    expect(fallen.state.map).toBe("village");
    expect(fallen.at()).toEqual({ x: 7, y: 6 });
    expect(fallen.num("hp")).toBe(fallen.num("maxHp"));
    expect(drawnOf(game, fallen).opacity).toBe(1);
  });

  test("what is wrong between the maps and the tables is said, with where and what there is", async () => {
    expect(wrong((b) => (b.levels[0].maps.village.things[5].with.to = "marsh"))).toMatch(
      /the door at \[7, 10\] on the map 'village' leads to 'marsh', which is not a map of the level — maps: 'village', 'moor', 'cave'/,
    );
    expect(wrong((b) => (b.levels[0].maps.village.things[5].with.ty = 0))).toMatch(/arrives on a door of 'moor'/);
    expect(wrong((b) => (b.levels[0].maps.village.things[5].with.tx = 0))).toMatch(/arrives at \(0, 1\) on 'moor', where something solid is/);
    expect(wrong((b) => (b.levels[0].maps.village.things[1].with.name = "Odo"))).toMatch(
      /is named 'Odo', who is not in data\.people — people: 'Odda', 'Fenn', 'Pip', 'Moth King'/,
    );
    expect(wrong((b) => (b.levels[0].maps.cave.things[3].with.name = "Moth Queen"))).toMatch(/is named 'Moth Queen', which is not in data\.foes/);
    expect(wrong((b) => (b.levels[0].maps.cave.things[3].with.flag = ""))).toMatch(/has no `flag`/);
    expect(wrong((b) => (b.levels[0].maps.moor.things[2].with.item = "gem"))).toMatch(/holds 'gem', which is not in data\.items/);
    expect(wrong((b) => (b.levels[0].maps.cave.things[2].with.needs = "rope"))).toMatch(/needs 'rope', which is not in data\.items/);
    expect(wrong((b) => delete b.levels[0].maps.arena)).toMatch(/there is no map 'arena'/);
    expect(wrong((b) => delete b.game.data.maps.moor)).toMatch(/data\.maps\.moor: the map 'moor' has no entry here/);
    expect(wrong((b) => (b.game.data.maps.moor.music = "meadow"))).toMatch(/data\.maps\.moor\.music: there is no sound 'meadow'/);
    expect(wrong((b) => (b.game.data.home.x = 0))).toMatch(/data\.home: the cell \(0, 6\) on 'village' is outside the map or on something solid/);
    expect(wrong((b) => b.game.data.lands.moor.foes.push("Bog Wight"))).toMatch(/data\.lands\.moor\.foes: 'Bog Wight' is not in data\.foes/);
    expect(wrong((b) => (b.game.archetypes.moor.components.land = "fen"))).toMatch(/archetypes\.moor\.components\.land: 'fen' is not in data\.lands/);
    expect(wrong((b) => (b.game.data.foes["Reed Biter"].frame = 5))).toMatch(
      /data\.foes\.Reed Biter\.frame: 5 is not a picture the 'card' shows — frames: 0, 1, 2, 3/,
    );
    expect(wrong((b) => (b.game.data.people.Odda.talk[0].needs = "ember"))).toMatch(
      /data\.people\.Odda\.talk\.0\.needs: nothing gives the flag 'ember' — flags given[^:]*: 'spark', 'warden', 'asked'/,
    );
    expect(wrong((b) => delete b.game.data.people.Odda.talk[2].flag)).toMatch(/talk\.2: it gives an item and no `flag`, so it is given again every time/);
    expect(wrong((b) => b.game.data.people.Odda.talk.pop())).toMatch(/the last entry has `needs` or `lacks`, so Odda says nothing at all/);
    expect(wrong((b) => (b.game.data.people.Fenn.talk[0].shop = ["key"]))).toMatch(/talk\.0\.shop: 'key' is not an entry of data\.items with a `price`/);
    expect(wrong((b) => (b.game.data.people.Odda.talk[0].end = "dawn"))).toMatch(/there is no ending 'dawn' in data\.endings — endings: 'home'/);
    expect(wrong((b) => delete b.game.data.people.Odda.talk[0].end)).toMatch(/nothing ends the game/);
    expect(wrong((b) => (b.game.data.people.Pip.sheet = "kids"))).toMatch(/data\.people\.Pip\.sheet: there is no sheet 'kids'/);
    expect(wrong((b) => (b.game.data.home = { map: "moor", x: 3, y: 3 }))).toMatch(/data\.home\.map: 'moor' is not the starting map 'village'/);
    expect(wrong((b) => delete b.game.sounds.fray)).toMatch(/sounds\.fray: the fights loop the sound 'fray'/);
    // What a fight goes by: a skill that does nothing or costs more spirit than can be held, a heavy blow half told, nothing to choose at a level.
    expect(wrong((b) => (b.game.data.skills.heavy = { name: "Heavy Blow", cost: 9 }))).toMatch(
      /data\.skills\.heavy\.cost: the spirit it takes — a number from 1 to data\.growth\.sp \(6\)[\s\S]*data\.skills\.heavy: a skill does one thing/,
    );
    expect(wrong((b) => (b.game.data.foes["Moth King"].heavy = { every: 3 }))).toMatch(/data\.foes\.Moth King\.heavy: \{ "every": 3, "times": 2, "says"/);
    expect(wrong((b) => (b.game.data.foes["Mire Lamp"].venom = "yes"))).toMatch(/data\.foes\.Mire Lamp\.venom: the HP its venom takes every turn/);
    expect(wrong((b) => delete b.game.data.growth.choose)).toMatch(/data\.growth\.choose: what the player chooses from at each level/);
    // Whether it can be won: the fights worked out. A boss nobody could beat, and foes that end the game as it begins.
    expect(wrong((b) => (b.game.data.foes["Moth King"].hp = 400))).toMatch(
      /data\.foes\.Moth King: it cannot be beaten — a hero of level 6 with everything there is to wield and wear \(\d+ HP, attack \d+, defence \d+\) and three remedies/,
    );
    expect(
      wrong((b) => {
        for (const name of ["Burr Hopper", "Mire Lamp", "Reed Biter"]) b.game.data.foes[name].atk = 30;
      }),
    ).toMatch(/none of the foes met by chance \(Burr Hopper, Mire Lamp, Reed Biter\) can be beaten by the hero as the game begins/);
    // The hero, the townsfolk, the faces and the foes are pictures that were generated: one drawn of shapes is refused.
    const blot = [[{ rect: [0, 0, 100, 100], fill: "#777" }]];
    for (const sheet of ["hero", "folk", "faces", "foes"])
      expect(wrong((b) => (b.game.assets.sheets[sheet] = { cell: 128, draw: blot }))).toContain(
        `assets.sheets.${sheet}: the hero, the townsfolk, the faces and the foes are generated pictures, never \`draw\``,
      );
    // Through the server, a game with such a fault is not shown.
    const broken = template();
    broken.levels[0].maps.village.things[5].with.to = "marsh";
    const refused = await tool(env(), "play_game", broken);
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toMatch(/leads to 'marsh'/);
  });

  test("a game that passed is told what would make it more of one, and a game not built on the template that it is not", async () => {
    const small = template();
    delete small.levels[0].maps.cave;
    delete small.game.data.maps.cave;
    small.levels[0].maps.moor.things = small.levels[0].maps.moor.things.filter(
      (thing: { type: string; with?: { to?: string } }) => thing.type !== "chest" && thing.with?.to !== "cave",
    );
    small.game.data.people.Fenn.talk[0] = { lines: small.game.data.people.Fenn.talk[0].lines };
    small.game.data.people.Pip.talk[0].lines[0].yomi = "";
    const notes = rpgNotes(small.game, small.levels);
    expect(notes).toMatch(/1 of the 8 lines people say have no `yomi`/);
    expect(notes).toMatch(/it has 2 maps/);
    expect(notes).toMatch(/nobody must be fought/);
    expect(notes).toMatch(/nobody sells anything/);
    expect(notes).toMatch(/there are no chests/);
    // A boss that is over at once and only trades blows, foes all alike, no skills: each is said.
    const dull = template();
    dull.game.data.foes["Moth King"] = { hp: 30, atk: 9, def: 2, exp: 40, gold: 60, frame: 3, boss: true };
    for (const name of ["Mire Lamp", "Reed Biter"]) Object.assign(dull.game.data.foes[name], { def: 0, venom: undefined });
    dull.game.data.skills = {};
    const dullNotes = rpgNotes(JSON.parse(JSON.stringify(dull.game)), dull.levels);
    expect(dullNotes).toMatch(/Moth King is no fight — a grown hero beats it in \d turns/);
    expect(dullNotes).toMatch(/Moth King only trades blows/);
    expect(dullNotes).toMatch(/every foe is fought the same way/);
    expect(dullNotes).toMatch(/there are no skills/);
    // A game told in another language with the machine's words left in English is told so; translated, it is not.
    const mixed = template();
    mixed.game.data.people.Pip.talk[0].lines[0] = { text: "広場の泉はどんな傷も治すよ。", yomi: "" };
    expect(rpgNotes(mixed.game, mixed.levels)).toMatch(/the game's own words are still in English \("bars the way…", "You strike the…"/);
    expect(rpgNotes(template().game, template().levels)).not.toMatch(/still in English/);
    // More foes than four: a second picture named by a state of the card.
    const more = template();
    more.game.data.foes["Reed Biter"].frame = 5;
    more.game.archetypes.card.view.states = [{ when: "it.frame >= 4", sprite: { sheet: "foes", by: "frame", frames: { 4: 0, 5: 1 } } }];
    expect(rpgProblems(more.game, more.levels)).toEqual([]);
    expect(rpgNotes({ data: {} }, [])).toMatch(/not built on the RPG template/);
    expect(rpgProblems({ data: {} }, [])).toEqual([]);
    expect((await tool(env(), "check_game", template())).content[0].text).toMatch(/loads and plays without a problem\.[\s\S]*only 4 people can be talked to/);
  });

  test("a host signing somebody in is told about the address it is connected to", async () => {
    const signing = { SCORES: database(), X_CLIENT_ID: "client", X_CLIENT_SECRET: "secret", GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const about = (await (await oauth(new Request("https://games.example/.well-known/oauth-protected-resource/mcp/rpg"), signing))!.json()) as {
      resource: string;
    };
    expect(about.resource).toBe("https://games.example/mcp/rpg");
    const shared = await tool({ ...env(), ...signing }, "share_game", template());
    expect(shared.isError).toBe(true);
    expect(shared._meta["mcp/www_authenticate"][0]).toContain('resource_metadata="https://games.example/.well-known/oauth-protected-resource/mcp/rpg"');
  });
});

/** Fights without ever mending until the hero falls, from where the bot stands in a fight. */
function dispatchUntilFallen(bot: Hero): Hero {
  for (let turn = 0; bot.state.vars.fighting === 1 || bot.state.messages.length > 0; turn++) {
    if (turn > 5000) throw new Error("the fight never ends");
    const message = bot.state.messages[0];
    if (!message) break;
    if (!message.choices) bot.send({ type: "input.confirm" });
    else {
      // (Running is what never wins: the foe has its blow each time it fails, and the fight is met again.)
      const run = message.choices.findIndex((choice) => choice.label === "Run");
      bot.send({ type: "input.choose", index: run });
    }
    if (bot.state.vars.fighting === 0 && bot.state.messages.length === 0) {
      if (bot.state.map === "village") break;
      // Slipped away: walk until something else is met.
      for (let step = 0; bot.num("fighting") !== 1 && step < 400; step++) bot.send({ type: "input.move", dir: step % 2 === 0 ? "right" : "left" });
    }
  }
  return bot;
}
const drawnOf = (game: ReturnType<typeof loadGame>, bot: Hero) =>
  resolveView(
    game,
    bot.state,
    bot.state.entities.find((entity) => entity.type === "hero")!,
  );
