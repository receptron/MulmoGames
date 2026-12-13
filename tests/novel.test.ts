// The sound novel maker at /mcp/novel: what it tells a host it is, the novel it gives to be copied — which must itself
// load, be read to every ending and pass its own check — and what it finds wrong in a story's table.
import { describe, expect, test } from "vitest";
import { check, type Store } from "../share/api.ts";
import { MAKERS, NOVEL, serve, type McpEnv } from "../share/mcp.ts";
import { isNovel, novelGuide, storyNotes, storyProblems, TEMPLATE } from "../share/novel.ts";
import { oauth } from "../share/oauth.ts";
import { dispatch, loadGame, loadLevel, resolveView, Session, startLevel, type GameState } from "../src/index.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
const rpc = async (e: McpEnv, method: string, params: unknown = {}, address = "https://games.example/mcp/novel") => {
  const response = await serve(new Request(address, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), e, NOVEL);
  return ((await response.json()) as { result: any }).result;
};
const tool = (e: McpEnv, name: string, args: unknown) => rpc(e, "tools/call", { name, arguments: args });
const template = (): { game: any; levels: any[] } => JSON.parse(JSON.stringify(TEMPLATE));

/** Reads a novel to its end, taking the choice with each label in turn; says how it ended. */
function read(bundle: { game: unknown; levels: unknown[] }, picks: string[]): GameState {
  const game = loadGame(bundle.game);
  let state = startLevel(game, loadLevel(game, bundle.levels[0]));
  const left = [...picks];
  for (let i = 0; i < 200 && !state.outcome; i++) {
    const message = state.messages[0];
    if (!message) throw new Error("the story stopped with nothing to read");
    const index = message.choices ? message.choices.findIndex((choice) => choice.label === left[0]) : -1;
    if (message.choices && index < 0) throw new Error(`no choice '${left[0]}' among ${message.choices.map((choice) => choice.label).join(", ")}`);
    if (message.choices) left.shift();
    const next = dispatch(game, state, message.choices ? { type: "input.choose", index } : { type: "input.confirm" });
    if (next.error) throw new Error(next.error);
    state = next.state;
  }
  return state;
}

describe("the sound novel maker", () => {
  test("it says it makes sound novels, and every tool says what it is for a novel", async () => {
    const said = await rpc(env(), "initialize", { protocolVersion: "2025-06-18" });
    expect(said.serverInfo).toMatchObject({ name: "mulmogames-novel", title: "MulmoGames Sound Novel Maker" });
    expect(said.instructions).toMatch(/Sound Novel Maker[\s\S]*get_authoring_guide[\s\S]*upload_image[\s\S]*2×2[\s\S]*check_game[\s\S]*play_game/);
    // The story is agreed in words first: nothing is made of it until the user says so.
    expect(said.instructions).toMatch(/agreed in words before anything is made[\s\S]*manuscript[\s\S]*only when the user says so[\s\S]*get_authoring_guide/);
    expect(said.instructions).toMatch(/share_game only when the user asks/);
    expect(said.instructions).not.toMatch(/RPG/);
    const { tools } = await rpc(env(), "tools/list");
    expect(tools.map((t: { name: string }) => t.name)).toEqual(["get_authoring_guide", "upload_image", "check_game", "play_game", "share_game", "show_game"]);
    for (const t of tools) expect(`${t.title} ${t.description}`).toMatch(/novel/i);
    // What a tool takes, and how a host is to treat it, is as at /mcp.
    expect(tools[1]._meta).toEqual({ "openai/fileParams": ["image"] });
    expect(tools[3]._meta["openai/outputTemplate"]).toBeDefined();
    expect(MAKERS.map((maker) => maker.path)).toEqual(["/mcp", "/mcp/novel", "/mcp/rpg"]);
  });

  test("the guide is not to be had before the user agreed to the story in words", async () => {
    // An assistant that reads no instructions still meets the rule: in what the tools say, and in what the first one answers.
    const { tools } = await rpc(env(), "tools/list");
    expect(tools[0].description).toMatch(/NOT the first step[\s\S]*manuscript[\s\S]*`agreed`/);
    expect(tools[0].inputSchema.required).toEqual(["agreed"]);
    for (const args of [{}, { agreed: "" }, { agreed: "  " }, { agreed: 1 }]) {
      const said = (await tool(env(), "get_authoring_guide", args)).content[0].text as string;
      expect(said).toMatch(/^Not yet[\s\S]*agreed in words before anything is made[\s\S]*again with `agreed`/);
      expect(said).not.toContain(JSON.stringify(TEMPLATE.game));
    }
  });

  test("its guide is a novel to copy and the parts of the whole guide a novel draws on, and nothing of other games", async () => {
    const guide = (await tool(env(), "get_authoring_guide", { agreed: "That reads well. Make it." })).content[0].text as string;
    expect(guide).toBe(novelGuide(WHOLE));
    expect(guide).toMatch(/^# Writing a sound novel/);
    expect(guide).toContain(JSON.stringify(TEMPLATE.game));
    for (const heading of ["## Lines that are spoken", "## Pictures the script draws", "## Sounds"]) expect(guide).toContain(`\n${heading}\n`);
    expect(guide).toMatch(/How YomiScript is written/);
    expect(guide).toMatch(/\| `foghorn` \|/);
    expect(guide).not.toMatch(/Kit `physics`|## Camera|## Two players at once/);
    expect(guide.length).toBeLessThan(WHOLE.length * 0.6);
    // However the checkout ends its lines (Windows), the same sections are found.
    const plain = WHOLE.replaceAll("\r", "");
    expect(novelGuide(plain.replaceAll("\n", "\r\n"))).toBe(novelGuide(plain));
  });

  test("the novel it gives to be copied loads, passes its own check and is read to each of its endings", async () => {
    expect(check(template())).toMatchObject({ ok: true });
    expect(isNovel(TEMPLATE.game)).toBe(true);
    expect(storyProblems(TEMPLATE.game)).toEqual([]);
    // (The one thing said of it: it is a sample, and short.)
    expect(storyNotes(TEMPLATE.game)).toMatch(/^ Note: it is short — 7 lines in 6 scenes\. .* at least 60 lines.*$/);
    const kept = read(template(), ["Begin", "Walk out to the lamp", "Take it"]);
    expect(kept.outcome).toMatchObject({ result: "end", message: expect.stringMatching(/^Ending 1/) });
    expect(kept.vars.flags).toEqual(["letter"]);
    expect(read(template(), ["Begin", "Walk out to the lamp", "Refuse"]).outcome?.message).toMatch(/^Ending 2/);
    expect(read(template(), ["Begin", "Go home"]).outcome?.message).toMatch(/^Ending 2/);
    // A line is said in its speaker's voice with its face, the narrator's with none, and one line may have another face.
    const game = loadGame(template().game);
    let state = startLevel(game, loadLevel(game, template().levels[0]));
    // It begins at its title: the first place behind it, the title asked, and one thing to choose.
    expect(state.messages[0]).toMatchObject({ text: "The Lamp on the Pier", choices: [{ label: "Begin" }] });
    expect(state.entities.find((entity) => entity.type === "backdrop")?.c.picture).toBe("harbor");
    state = dispatch(game, state, { type: "input.choose", index: 0 }).state;
    expect(state.messages[0]).toMatchObject({ text: "The last ferry left an hour ago.", voice: "narrator" });
    expect(state.messages[0]).not.toHaveProperty("who");
    expect(state.messages[0]).not.toHaveProperty("portrait");
    const second = dispatch(game, state, { type: "input.confirm" });
    expect(second.sounds).toContain("knock");
    // (A line may shake the picture as it is said.)
    expect(second.shake).toBeGreaterThan(0);
    expect(dispatch(game, second.state, { type: "input.confirm" }).shake ?? 0).toBe(0);
    state = second.state;
    expect(state.messages[0]).toMatchObject({ who: "Mira", voice: "Mira", portrait: { sheet: "mira", frame: 1 } });
    expect(state.vars.mood).toBe("calm");
    state = dispatch(game, dispatch(game, state, { type: "input.confirm" }).state, { type: "input.choose", index: 0 }).state;
    expect(state.vars.mood).toBe("tense");
    expect(state.entities.find((entity) => entity.type === "backdrop")?.c.picture).toBe("lamp");
    state = dispatch(game, state, { type: "input.confirm" }).state;
    expect(state.messages[0]).toMatchObject({ who: "Old Tam", portrait: { sheet: "tam", frame: 2 } });
    // A place gives way to the next and a face comes gently (the renderer's doing: the state knows nothing of it), and
    // the words are written out as they are read.
    const drawn = (type: string) =>
      resolveView(
        game,
        state,
        state.entities.find((entity) => entity.type === type)!,
      );
    expect(drawn("backdrop").fade).toBe(0.6);
    expect(drawn("figure").fade).toBe(0.3);
    expect(game.theme?.letters).toBe(40);
    // Whoever speaks stands in the scene, and nobody does when the scene changes.
    const figure = (in_: GameState) => {
      const { who, face } = in_.entities.find((entity) => entity.type === "figure")!.c;
      return `${String(who)}:${String(face)}`;
    };
    expect(figure(state)).toBe("Old Tam:2");
    // (Each from a sheet of their own: the one drawn is the speaker's, at the line's expression.)
    expect(drawn("figure").sprite).toMatchObject({ sheet: "tam", frames: [2] });
    state = dispatch(game, dispatch(game, state, { type: "input.confirm" }).state, { type: "input.choose", index: 0 }).state;
    expect(state.vars.scene).toBe("walk");
    expect(figure(state)).toBe(":0");
    expect(drawn("figure").opacity).toBe(0);
    // Shown through the server: checked, and its pictures named for the view.
    const shown = await tool(env(), "play_game", template());
    expect(shown.isError).toBeUndefined();
    expect(shown._meta.play.title).toBe("The Lamp on the Pier");
    expect((await tool(env(), "check_game", template())).content[0].text).toMatch(
      /loads and plays without a problem\. Note: it is short[^N]* Show it with play_game\.$/,
    );
  });

  test("a story that does not hold together is told where: a way to nowhere, a scene never reached, a missing picture, voice or ending", async () => {
    const broken = (change: (story: any, game: any) => void): string[] => {
      const { game } = template();
      change(game.data.story, game);
      return storyProblems(game);
    };
    expect(broken((story) => (story.start.choices[0].to = "peir"))).toEqual([
      "game: data.story.start.choices[0].to: leads to 'peir', which is not a scene — scenes: title, start, pier, walk, kept, home",
      "game: data.story.pier: no reader comes here from 'title' — lead to it (by a way whose flags can be had), or take it out",
      "game: data.story.kept: no reader comes here from 'title' — lead to it (by a way whose flags can be had), or take it out",
    ]);
    expect(broken((story) => delete story.walk.next)[0]).toMatch(
      /data\.story\.walk: a scene goes on in exactly one way — choices, next, or end — and this one has none/,
    );
    expect(broken((story) => (story.kept.choices = [{ label: "Again", to: "start" }]))[0]).toMatch(/exactly one way.*has choices, end/);
    expect(broken((story) => (story.walk.next = [{ needs: "letter", to: "kept" }]))).toEqual([
      "game: data.story.walk.next: the last entry has no 'needs' — it is where the story goes when no other fits",
      "game: data.story.home: no reader comes here from 'title' — lead to it (by a way whose flags can be had), or take it out",
    ]);
    expect(broken((story) => (story.pier.choices = story.pier.choices.map((c: object) => ({ ...c, needs: "key" }))))).toEqual([
      "game: data.story.kept: no reader comes here from 'title' — lead to it (by a way whose flags can be had), or take it out",
      "game: data.story.pier.choices: a reader is offered none of these, and the story stops — leave one choice that is always there",
    ]);
    expect(broken((story) => (story.home.end = "lost"))).toEqual(["game: data.story.home.end: 'lost' has no words in data.endings — endings: kept, home"]);
    expect(broken((story) => (story.pier.bg = "cellar"))[0]).toMatch(
      /data\.story\.pier\.bg: 'cellar' is a picture the backdrop does not show.*sheets: harbor, lamp, mira, tam/,
    );
    // However the backdrop says it: a condition in either quotes, or one sheet's frames by the picture's name.
    expect(
      broken((_, game) => game.archetypes.backdrop.view.states.forEach((state: { when: string }) => (state.when = state.when.replaceAll("'", '"')))),
    ).toEqual([]);
    expect(
      broken((_, game) => {
        delete game.archetypes.backdrop.view.states;
        game.archetypes.backdrop.view.sprite = { sheet: "harbor", by: "picture", frames: { harbor: 0, lamp: 0 } };
      }),
    ).toEqual([]);
    // A sheet alone is not shown: the backdrop needs a state for it.
    expect(broken((_, game) => game.archetypes.backdrop.view.states.pop())).toHaveLength(2);
    expect(broken((story) => (story.start.music = "storm"))).toEqual([
      "game: data.story.start.music: 'storm' is not a sound of the game — sounds: calm, tense, knock",
    ]);
    expect(broken((story) => (story.start.lines[1].sound = "bang"))[0]).toMatch(/lines\[1\]\.sound: 'bang' is not a sound/);
    expect(broken((story) => (story.start.lines[1].who = "Mirra"))).toEqual([
      "game: data.story.start.lines[1].who: 'Mirra' has no voice — cast in voices: narrator, Mira, Old Tam",
      "game: data.story.start.lines[1].who: 'Mirra' is not in data.cast — give the name of their sheet of expressions, or null for somebody never seen",
    ]);
    // Who is seen has a sheet that is there and a state of the figure that draws them from it; an expression is one of four.
    expect(broken((_, game) => (game.data.cast.Mira = "mirra"))[0]).toMatch(
      /data\.cast\.Mira: 'mirra' is not a sheet of the game — sheets: harbor, lamp, mira, tam/,
    );
    expect(broken((_, game) => game.archetypes.figure.view.states.pop())[0]).toMatch(
      /data\.cast\.Old Tam: the figure has no state for them.*"when": "it\.who == 'Old Tam'", "sprite": \{ "sheet": "tam"/,
    );
    expect(broken((story) => (story.start.lines[1].face = 4))[0]).toMatch(/lines\[1\]\.face: an expression is a frame of the speaker's sheet — 0, 1, 2 or 3/);
    expect(broken((_, game) => (game.data.cast.Mira = null))).toEqual([]);
    // A novel from before — one sheet of faces, a frame for each — is read as it was.
    expect(
      broken((_, game) => {
        delete game.data.cast;
        game.data.faces = { Mira: 0 };
      }),
    ).toEqual(["game: data.story.pier.lines[0].who: 'Old Tam' has no face in data.faces — give a frame of the 'faces' sheet, or null for none"]);
    expect(broken((story) => (story.kept.lines = []))[0]).toMatch(/data\.story\.kept\.lines: a scene has at least one line/);
    // (Only a scene that is a question alone — the title — has none.)
    expect(broken((story) => delete story.title.question)[0]).toMatch(/data\.story\.title\.lines: a scene has at least one line/);
    expect(broken((_, game) => (game.state.scene = "opening"))[0]).toMatch(/state\.scene: the story begins at 'opening', which is not a scene/);
    const never = broken((story) => {
      for (const name of ["kept", "home"]) {
        delete story[name].end;
        story[name].next = [{ to: "start" }];
      }
    });
    expect(never.at(-1)).toMatch(/no scene that can be reached ends the story/);
    // One way that ends does not excuse another that only goes round: said of every scene on the way into it.
    const round = (...names: string[]) =>
      names.map((name) => `game: data.story.${name}: a reader here can come to no ending: the story only goes round — lead on to a scene with "end"`);
    expect(
      broken((story) => {
        delete story.home.end;
        story.home.next = [{ to: "home" }];
      }),
    ).toEqual(round("walk", "home"));
    // A way out that asks for a flag nobody can have is no way out.
    expect(
      broken((story) => {
        delete story.home.end;
        story.home.next = [{ needs: "impossible", to: "kept" }, { to: "home" }];
      }),
    ).toEqual(round("walk", "home"));
    // A scene only a flag leads to is not reached where the flag is never given.
    expect(broken((story) => delete story.pier.choices[0].flag)).toEqual([
      "game: data.story.kept: no reader comes here from 'title' — lead to it (by a way whose flags can be had), or take it out",
    ]);
    // A choice offered only to a reader without a flag, to one who has it.
    expect(
      broken((story) => {
        story.kept.choices = [{ label: "Read it", to: "home", lacks: "letter" }];
        delete story.kept.end;
      }),
    ).toEqual([
      "game: data.story.kept.choices: a reader (having chosen letter) is offered none of these, and the story stops — leave one choice that is always there",
    ]);

    // The server refuses to show such a novel, and says why; the server for any game knows nothing of stories.
    const { game, levels } = template();
    game.data.story.start.choices[0].to = "peir";
    const checked = await tool(env(), "check_game", { game, levels });
    expect(checked.structuredContent.ok).toBe(false);
    expect(checked.content[0].text).toMatch(/leads to 'peir'/);
    const shown = await tool(env(), "play_game", { game, levels });
    expect(shown.isError).toBe(true);
    expect(shown.content[0].text).toMatch(/was not shown[\s\S]*leads to 'peir'/);
    const general = await serve(
      new Request("https://games.example/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check_game", arguments: { game, levels } } }),
      }),
      env(),
    );
    // (It stumbles over it, without the word for what is wrong.)
    expect(((await general.json()) as { result: any }).result.content[0].text).not.toMatch(/peir/);
  });

  test("a novel read to its end is begun again, and so is one that has no rule of its own for it", () => {
    const again = (doc: { game: any; levels: any[] }) => {
      const game = loadGame(doc.game);
      const session = new Session(game, loadLevel(game, doc.levels[0]));
      const first = JSON.stringify(session.state);
      for (let i = 0; i < 60 && !session.state.outcome; i++)
        session.send(session.state.messages[0]?.choices ? { type: "input.choose", index: 0 } : { type: "input.confirm" });
      expect(session.state.outcome?.result).toBe("end");
      expect(session.send({ type: "input.restart" }).changed).toBe(true);
      expect(JSON.stringify(session.state)).toBe(first);
      // And in the middle of a line.
      session.send(session.state.messages[0]?.choices ? { type: "input.choose", index: 0 } : { type: "input.confirm" });
      expect(session.send({ type: "input.restart" }).changed).toBe(true);
      expect(JSON.stringify(session.state)).toBe(first);
    };
    again(template());
    // (The novels made before the template had the rule have none: a game that offers starting again starts again.)
    const before = template();
    before.game.rules = before.game.rules.filter((rule: { on: string }) => rule.on !== "input.restart");
    again(before);
    // A game that does not offer it is not begun again by an input it never asked for.
    const never = template();
    never.game.rules = before.game.rules;
    never.game.controls = {};
    const game = loadGame(never.game);
    const session = new Session(game, loadLevel(game, never.levels[0]));
    session.send({ type: "input.choose", index: 0 });
    expect(session.send({ type: "input.restart" }).changed).toBe(false);
  });

  test("a novel that passes is told what it lacks: lines not spoken, a single ending; and a game that is no novel is told so", async () => {
    const { game, levels } = template();
    delete game.data.story.start.lines[0].yomi;
    game.data.story.home.end = "kept";
    delete game.data.endings.home;
    const text = (await tool(env(), "check_game", { game, levels })).content[0].text as string;
    expect(text).toMatch(/1 of its 7 lines have no `yomi`/);
    expect(text).toMatch(/it has one ending/);
    // A novel of full length is told what makes it thin: the same picture scene after scene, two pieces of music,
    // a narrator who writes notes. (The sample is short, and is told only that.)
    const long = template();
    const said = (words: string) => ({ who: null, text: words, yomi: long.game.data.story.walk.lines[0].yomi });
    long.game.data.story.walk.lines = Array.from({ length: 60 }, () => said("The planks creaked."));
    const thin = storyNotes(long.game);
    expect(thin).toMatch(/it has 2 pictures of places for 6 scenes/);
    expect(thin).toMatch(/it has 2 pieces of music\. Give it four at least/);
    expect(thin).toMatch(/most of the narrator's lines are a few words/);
    expect(thin).not.toMatch(/it is short/);
    // People who speak much and never change their faces, and scenes all cut to one length, are said too.
    const flat = template();
    const talk = (face?: number) => ({
      who: "Mira",
      text: "Then who lit the lamp on the pier?",
      yomi: flat.game.data.story.start.lines[1].yomi,
      ...(face === undefined ? {} : { face }),
    });
    for (const scene of Object.values(flat.game.data.story) as { lines: unknown[] }[])
      if (scene.lines.length > 0) scene.lines = Array.from({ length: 12 }, () => talk());
    expect(storyNotes(flat.game)).toMatch(
      /its people are calm in 60 of their 60 lines, and nobody is ever surprised or glad or grave\..*about one spoken line in three.*every scene has exactly 12 lines/,
    );
    // The same of stories sketched here: so many lines a scene, each wearing what `face` says, a choice remembered or not.
    const sketch = (lengths: number[], face: (i: number) => number, remembered = true) => ({
      state: { scene: "s0" },
      data: {
        cast: { Mira: "mira" },
        endings: { a: "A", b: "B" },
        story: Object.fromEntries(
          lengths.map((length, n) => [
            `s${n}`,
            {
              bg: `place${n % 5}`,
              music: `tune${n % 4}`,
              lines: Array.from({ length }, (_, i) => ({ who: "Mira", text: "Then who lit the lamp on the pier?", yomi: "x", face: face(i) })),
              ...(n === 0
                ? {
                    choices: [
                      { label: "One", to: "s1", flag: "kept" },
                      { label: "Other", to: "s1" },
                    ],
                  }
                : n < lengths.length - 1
                  ? { next: remembered && n === 1 ? [{ needs: "kept", to: "s2" }, { to: "s2" }] : [{ to: `s${n + 1}` }] }
                  : { end: n % 2 === 0 ? "a" : "b" }),
            },
          ]),
        ),
      },
    });
    const noted = (lengths: number[], face: (i: number) => number, remembered = true) => storyNotes(sketch(lengths, face, remembered));
    // One line in three worn otherwise, scenes of several lengths with a long one, a choice remembered: nothing is said.
    expect(noted([8, 10, 14, 9, 16, 8], (i) => (i % 3 === 0 ? 1 + (i % 2) : 0))).not.toMatch(
      /are calm in|every scene has exactly|no scene is longer|is remembered/,
    );
    // A question that leaves a reader without the flag one answer is named; two open choices, or a twin that lacks
    // the flag, are not.
    const asking = (choices: object[]) => {
      const story = sketch([8, 10, 14, 9, 16, 8], (i) => (i % 3 === 0 ? 1 + (i % 2) : 0));
      Object.assign((story.data.story as Record<string, object>).s0!, { choices });
      return storyNotes(story);
    };
    const open = { label: "Go on", to: "s1" };
    const kept = { label: "Take it", to: "s1", flag: "kept" };
    expect(asking([kept, open])).not.toMatch(/a single answer/);
    expect(asking([{ label: "Open the box", to: "s1", needs: "kept" }, open])).toMatch(/the question in scene "s0" offers some readers a single answer/);
    expect(asking([{ label: "Open the box", to: "s1", needs: "kept" }, { label: "Try the box", to: "s1", lacks: "kept" }, open])).not.toMatch(
      /a single answer/,
    );
    // Seldom anything but calm, and one expression never: said with the count and which.
    expect(noted([8, 10, 14, 9, 16, 8], (i) => (i === 0 ? 1 + (i % 2) : 0))).toMatch(
      /its people are calm in 59 of their 65 lines, and nobody is ever glad or grave/,
    );
    // Scenes of several lengths and none of them long.
    expect(noted([11, 10, 11, 9, 11, 10], () => 1)).toMatch(/no scene is longer than 11 lines\. The scenes the story turns on/);
    // No choice remembered.
    expect(noted([8, 10, 14, 9, 16, 8], () => 1, false)).toMatch(/nothing the reader chooses is remembered: every choice only picks the next scene/);
    // Told in whole sentences — counted in words, or in characters where words are not set apart — that is not said.
    for (const words of [
      "The planks creaked under her all the way back to the dark end of the quay.",
      "桟橋の板は、暗い岸壁の端まで歩くあいだずっと、彼女の足の下できしみ続けていた。",
      "午前 6 時、桟橋の板は暗い岸壁の端まで、彼女の足の下できしみ続けていた。",
    ]) {
      long.game.data.story.walk.lines = Array.from({ length: 60 }, () => said(words));
      expect(storyNotes(long.game)).not.toMatch(/a few words/);
    }
    const other = template();
    other.game.data.tale = other.game.data.story;
    other.game = JSON.parse(JSON.stringify(other.game).replaceAll("data.story", "data.tale"));
    delete other.game.data.story;
    expect(isNovel(other.game)).toBe(false);
    expect((await tool(env(), "check_game", other)).content[0].text).toMatch(/not built on the sound novel template/);
  });

  test("a host signing somebody in is told about the address it is connected to, and its token is good at both", async () => {
    const db = database();
    const signing = { SCORES: db, X_CLIENT_ID: "client", X_CLIENT_SECRET: "secret", GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const about = async (path: string) => (await (await oauth(new Request(`https://games.example${path}`), signing))!.json()) as { resource: string };
    expect((await about("/.well-known/oauth-protected-resource/mcp/novel")).resource).toBe("https://games.example/mcp/novel");
    expect((await about("/.well-known/oauth-protected-resource/mcp")).resource).toBe("https://games.example/mcp");
    expect((await about("/.well-known/oauth-protected-resource")).resource).toBe("https://games.example/mcp");
    // Sharing with nobody signed in sends the host to this maker's own metadata.
    const shared = await tool({ ...env(), ...signing }, "share_game", template());
    expect(shared.isError).toBe(true);
    expect(shared._meta["mcp/www_authenticate"][0]).toContain('resource_metadata="https://games.example/.well-known/oauth-protected-resource/mcp/novel"');
    const refused = await serve(
      new Request("https://games.example/mcp/novel", { method: "POST", headers: { authorization: "Bearer mgo_unknown" }, body: "{}" }),
      { ...env(), ...signing },
      NOVEL,
    );
    expect(refused.status).toBe(401);
    expect(refused.headers.get("www-authenticate")).toContain("/.well-known/oauth-protected-resource/mcp/novel");
  });
});
