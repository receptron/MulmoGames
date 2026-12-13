// The sound novel maker: the MCP server at /mcp/novel. The same tools as /mcp, but everything said to the assistant is
// about one kind of work — a voiced, illustrated story of scenes and choices — and that work has one shape: a story
// told as a table of data (`data.story`), walked by a dozen actions that are the same in every novel. The assistant
// writes the table, the pictures, the voices and the music, and nothing else; and because the shape is known, the table
// itself is checked here (a choice that leads nowhere, a scene nothing reaches), which no general check could.
//
// The template is Foghorn Night's engine (games/foghorn-night), with what it kept in rules moved into data: the
// endings, the sound of a line, a line's face.

/** One line of the sample story, said in English: its words, and how they are pronounced. */
const line = (who: string | null, text: string, yomi: string, more: Record<string, unknown> = {}) => ({ who, text, yomi, ...more });

/**
 * A whole sound novel, small: a title to begin from, two pictures of places, a sheet of expressions for each of two people, their voices, two moods of
 * music, a sound and a shake of the picture, a choice that is remembered and two endings. It loads and plays as it is (`tests/novel.test.ts`), so what an assistant
 * is given to copy is known to work. Its pictures are references to uploads that do not exist: they are to be replaced.
 */
export const TEMPLATE = {
  game: {
    format: "mulmogamescript/0",
    id: "lamp-on-the-pier",
    title: "The Lamp on the Pier",
    description: "A sound novel: a harbour at night, a lamp nobody should have lit, and a letter.",
    howToPlay: "Tap the screen (or press Enter) to read on, and choose when you are asked. What you choose is remembered.",
    kits: [],
    assets: {
      sheets: {
        harbor: { src: "asset:REPLACEharb1", grid: [1, 1] },
        lamp: { src: "asset:REPLACElamp1", grid: [1, 1] },
        // A sheet for each character: four expressions of the same person, the first the one usually worn.
        mira: { src: "asset:REPLACEmira1", grid: [2, 2] },
        tam: { src: "asset:REPLACEtam01", grid: [2, 2] },
      },
    },
    data: {
      story: {
        // Where it begins: the picture of the first place, the title, and one thing to press.
        title: {
          bg: "harbor",
          music: "calm",
          lines: [],
          question: "The Lamp on the Pier",
          choices: [{ label: "Begin", to: "start" }],
        },
        start: {
          bg: "harbor",
          music: "calm",
          lines: [
            line(
              null,
              "The last ferry left an hour ago.",
              "en-US /ðə<t:The> ˈlæst<t: last> ˈfɛ.ɹi<t: ferry> ˈlɛft<t: left> ən<t: an> ˈaʊ.ɚ<t: hour> ə.ˈɡoʊ<t: ago.> ↘/",
            ),
            line(
              "Mira",
              "Then who lit the lamp on the pier?",
              "en-US /ˈðɛn<t:Then> ˈhuː<t: who> ˈlɪt<t: lit> ðə<t: the> ˈlæmp<t: lamp> ɑn<t: on> ðə<t: the> ˈpɪɹ<t: pier?> ↗/",
              { sound: "knock", shake: true, face: 1 },
            ),
          ],
          question: "What will you do?",
          questionYomi: "en-US /ˈwʌt<t:What> wɪl<t: will> ju<t: you> ˈdu<t: do?> ↗/",
          choices: [
            { label: "Walk out to the lamp", to: "pier" },
            { label: "Go home", to: "walk" },
          ],
        },
        pier: {
          bg: "lamp",
          music: "tense",
          lines: [
            line("Old Tam", "You came. Good.", "en-US /ˌju<t:You> ˈkeɪm<t: came.> ↘ ˈɡʊd<t: Good.> ↘/"),
            line("Old Tam", "Take this letter.", "en-US /ˈteɪk<t:Take> ðɪs<t: this> ˈlɛ.ɾɚ<t: letter.> ↘/", { face: 2 }),
          ],
          choices: [
            { label: "Take it", to: "walk", flag: "letter" },
            { label: "Refuse", to: "walk" },
          ],
        },
        walk: {
          bg: "harbor",
          music: "calm",
          lines: [
            line(
              null,
              "The planks creaked all the way back.",
              "en-US /ðə<t:The> ˈplæŋks<t: planks> ˈkɹikt<t: creaked> ˈɔl<t: all> ðə<t: the> ˈweɪ<t: way> ˈbæk<t: back.> ↘/",
            ),
          ],
          next: [{ needs: "letter", to: "kept" }, { to: "home" }],
        },
        kept: {
          bg: "lamp",
          lines: [
            line(
              null,
              "The letter was warm in her hand.",
              "en-US /ðə<t:The> ˈlɛ.ɾɚ<t: letter> wəz<t: was> ˈwɔɹm<t: warm> ɪn<t: in> hɚ<t: her> ˈhænd<t: hand.> ↘/",
            ),
          ],
          end: "kept",
        },
        home: {
          bg: "harbor",
          lines: [line(null, "She never learned who lit it.", "en-US /ˌʃi<t:She> ˈnɛ.vɚ<t: never> ˈlɝnd<t: learned> ˈhuː<t: who> ˈlɪt<t: lit> ɪt<t: it.> ↘/")],
          end: "home",
        },
      },
      // Who is drawn from which sheet; null for somebody never seen. A line's `face` is the expression worn as it is said.
      cast: { Mira: "mira", "Old Tam": "tam" },
      endings: {
        kept: "Ending 1: The Letter — she carried it home, and the lamp burned until morning.",
        home: "Ending 2: The Dark Pier — by dawn the lamp was out, and nobody spoke of it.",
      },
    },
    controls: { restart: true },
    procedures: {
      show: {
        args: [],
        do: [
          { let: { s: "data.story[scene]" } },
          { update: { entity: "'backdrop'", set: { picture: "s.bg" } } },
          { update: { entity: "'figure'", set: { who: "''", face: "0" } } },
          { set: { line: "0", mood: "s.music == null ? mood : s.music" } },
          { call: "tell" },
        ],
      },
      tell: {
        args: [],
        do: [
          { let: { s: "data.story[scene]" } },
          {
            if: {
              when: "line < length(s.lines)",
              then: [
                { let: { l: "s.lines[line]" } },
                { let: { sheet: "l.who == null ? null : data.cast[l.who]" } },
                { let: { f: "sheet == null ? null : l.face != null ? l.face : 0" } },
                { if: { when: "f != null", then: [{ update: { entity: "'figure'", set: { who: "l.who", face: "f" } } }] } },
                { if: { when: "l.sound != null", then: [{ sound: { name: "l.sound" } }] } },
                { if: { when: "l.shake == true", then: [{ shake: 0.5 }] } },
                {
                  say: {
                    who: "{l.who}",
                    text: "{l.text}",
                    yomi: "{l.yomi}",
                    voice: "{l.who == null ? 'narrator' : l.who}",
                    portrait: { sheet: "{sheet}", frame: "f" },
                    then: "read",
                  },
                },
              ],
              else: [
                {
                  if: {
                    when: "s.choices != null",
                    then: [
                      {
                        ask: {
                          text: "{s.question == null ? '…' : s.question}",
                          yomi: "{s.questionYomi}",
                          voice: "narrator",
                          choices: {
                            in: "filter(s.choices, c => (c.needs == null || contains(flags, c.needs)) && (c.lacks == null || !contains(flags, c.lacks)))",
                            as: "c",
                            label: "{c.label}",
                            emit: "chosen",
                            with: { to: "c.to", flag: "c.flag" },
                          },
                        },
                      },
                    ],
                    else: [
                      {
                        if: {
                          when: "s.end != null",
                          then: [{ set: { ending: "s.end" } }],
                          else: [{ set: { scene: "first(filter(s.next, n => n.needs == null || contains(flags, n.needs))).to" } }, { call: "show" }],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
    state: { scene: "title", line: 0, mood: "calm", flags: [], ending: "" },
    archetypes: {
      backdrop: {
        components: { picture: "harbor", cells: { w: 3, h: 2 } },
        view: {
          shape: "square",
          color: "#10151c",
          size: 1,
          layer: 0,
          // One place gives way to the next over this long, and a face comes and goes as gently.
          fade: 0.6,
          states: [
            { when: "it.picture == 'harbor'", sprite: { sheet: "harbor", frames: 0 } },
            { when: "it.picture == 'lamp'", sprite: { sheet: "lamp", frames: 0 } },
          ],
        },
      },
      // Whoever spoke last in the scene stands in it, wearing the expression of the line: their own sheet, drawn large over the place, its
      // lower edge on the picture's lower edge (the level puts it there) so that nobody is cut off in mid-air.
      figure: {
        components: { who: "", face: 0 },
        view: {
          shape: "square",
          color: "#10151c",
          size: 1,
          layer: 2,
          fade: 0.3,
          scale: "1.3",
          opacity: "it.who == '' ? 0 : 1",
          states: [
            { when: "it.who == 'Mira'", sprite: { sheet: "mira", by: "face", frames: { "0": 0, "1": 1, "2": 2, "3": 3 } } },
            { when: "it.who == 'Old Tam'", sprite: { sheet: "tam", by: "face", frames: { "0": 0, "1": 1, "2": 2, "3": 3 } } },
          ],
        },
      },
    },
    legend: {},
    rules: [
      { on: "start", do: [{ call: "show" }] },
      { on: "input.restart", do: [{ restart: true }] },
      { on: "read", do: [{ set: { line: "line + 1" } }, { call: "tell" }] },
      {
        on: "chosen",
        do: [
          { if: { when: "event.flag != null && !contains(flags, event.flag)", then: [{ set: { flags: "concat(flags, [event.flag])" } }] } },
          { set: { scene: "event.to" } },
          { call: "show" },
        ],
      },
    ],
    outcomes: [{ result: "end", when: "ending != ''", message: "{data.endings[ending]}" }],
    music: "mood",
    sounds: {
      calm: {
        jingle: {
          format: "jinglescript/1",
          tempo: 84,
          length: { beats: 16 },
          master: { reverb: "room", fadeOut: 0 },
          tracks: [
            { instrument: "ocean", gain: -12, notes: [{ at: 0, variant: "gentle", len: 16 }] },
            {
              instrument: "vibraphone",
              notes: [
                { at: 0, pitch: "D4" },
                { at: 2, pitch: "F#4" },
                { at: 4, pitch: "A4" },
                { at: 6, pitch: "D5", vel: 0.8 },
                { at: 8, pitch: "B4" },
                { at: 10, pitch: "A4" },
                { at: 12, pitch: "F#4", len: 2 },
              ],
            },
          ],
        },
        gain: 0.25,
      },
      tense: {
        jingle: {
          format: "jinglescript/1",
          tempo: 60,
          length: { beats: 8 },
          master: { fadeOut: 0 },
          tracks: [
            { instrument: "wind", gain: -6, notes: [{ at: 0, variant: "howl", len: 8 }] },
            {
              instrument: "organ",
              gain: -9,
              notes: [
                { at: 0, pitch: "C2", len: 4 },
                { at: 4, pitch: "D2", len: 2 },
                { at: 6, pitch: "C2", len: 2 },
              ],
            },
          ],
        },
        gain: 0.25,
      },
      knock: { sfx: "knock", variant: "door" },
    },
    voices: { narrator: "storyteller", Mira: "heroine", "Old Tam": "elder" },
    theme: { background: "#070b10", board: "#10151c", cell: "#10151c", font: "serif", letters: 40, text: "#e6e9ee", accent: "#9cc2d6", buttonShape: "square" },
  },
  levels: [
    {
      format: "mulmogamescript-level/0",
      game: "lamp-on-the-pier",
      title: "The Lamp on the Pier",
      author: "MulmoGames",
      board: { width: 3, height: 2 },
      things: [
        { type: "backdrop", at: [0, 0] },
        { type: "figure", at: [1, 0.85] },
      ],
    },
  ],
};

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const named = (value: unknown): value is string => typeof value === "string" && value !== "";

/** The most places of a story (a scene, and the flags had there) that are read to see where it can go. */
const MOST_PLACES = 20_000;
/** The fewest pictures of places and pieces of music a novel of some length has before it is told it has few. */
/** Writing whose words are not set apart by spaces (kana, kanji, hangul): its length is counted in characters. */
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const MIN_PLACES = 4;
const MIN_TUNES = 3;

/** The story table of a game built on the template, or null where a game is not: then nothing here is said of it. */
function storyOf(game: unknown): { story: Record<string, Json>; first: string; data: Json; doc: Json } | null {
  const doc = record(game);
  const data = record(doc?.data);
  const story = record(data?.story);
  const first = record(doc?.state)?.scene;
  if (!doc || !data || !story || !named(first)) return null;
  if (!Object.values(story).every((scene) => record(scene) !== null)) return null;
  return { story: story as Record<string, Json>, first, data, doc };
}

/** Whether a game is a sound novel as the template has one: a story kept as a table of scenes. */
export const isNovel = (game: unknown): boolean => storyOf(game) !== null;

/**
 * What is wrong with a story's table, which playing a few steps would not find: a scene that leads to one that is not
 * there, a scene with no way on or with several, a scene nothing reaches, an ending with no words, a picture, a tune,
 * a sound or a face that the game has not. Each with where it is and what is allowed there.
 */
export function storyProblems(game: unknown): string[] {
  const found = storyOf(game);
  if (!found) return [];
  const { story, first, data, doc } = found;
  const problems: string[] = [];
  const some = (names: string[]): string => (names.length > 0 ? names.join(", ") : "none");
  const scenes = Object.keys(story);
  const sheets = Object.keys(record(record(doc.assets)?.sheets) ?? {});
  const sounds = Object.keys(record(doc.sounds) ?? {});
  const voices = Object.keys(record(doc.voices) ?? {});
  const endings = record(data.endings);
  // Who is drawn from which sheet (`data.cast`); a novel from before had one sheet of faces and a frame for each (`data.faces`).
  const faces = record(data.faces);
  const cast = record(data.cast);
  const stands = list(record(record(record(doc.archetypes)?.figure)?.view)?.states).map(record);
  if (cast)
    for (const [who, sheet] of Object.entries(cast)) {
      if (sheet === null) continue;
      if (!named(sheet) || !sheets.includes(sheet)) {
        problems.push(`data.cast.${who}: '${String(sheet)}' is not a sheet of the game — sheets: ${some(sheets)} (or null for somebody never seen)`);
        continue;
      }
      const quoted = [`'${who}'`, `"${who}"`];
      if (
        !stands.some(
          (state) => typeof state?.when === "string" && quoted.some((name) => (state.when as string).includes(name)) && record(state.sprite)?.sheet === sheet,
        )
      )
        problems.push(
          `data.cast.${who}: the figure has no state for them, so they would not be seen standing — give archetypes.figure.view.states { "when": "it.who == '${who}'", "sprite": { "sheet": "${sheet}", "by": "face", "frames": { "0": 0, "1": 1, "2": 2, "3": 3 } } }`,
        );
    }
  // What the backdrop can show: a picture named by a state's condition (`it.picture == 'harbor'`, in either quotes), or a
  // frame of one sheet chosen by the picture's name (`sprite: { by: "picture", frames: { harbor: 0 } }`).
  const view = record(record(record(doc.archetypes)?.backdrop)?.view);
  const states = list(view?.states).map(record);
  const framed = [view, ...states].flatMap((part) => Object.keys(record(record(part?.sprite)?.frames) ?? {}));
  const shown = (picture: string): boolean =>
    framed.includes(picture) ||
    states.some((state) => typeof state?.when === "string" && (state.when.includes(`'${picture}'`) || state.when.includes(`"${picture}"`)));
  if (!Object.hasOwn(story, first)) problems.push(`state.scene: the story begins at '${first}', which is not a scene — scenes: ${some(scenes)}`);

  const leads = new Map<string, string[]>();
  for (const [name, scene] of Object.entries(story)) {
    const at = `data.story.${name}`;
    const to: string[] = [];
    const go = (where: string, target: unknown) => {
      if (!named(target) || !Object.hasOwn(story, target))
        problems.push(`${where}: leads to '${String(target)}', which is not a scene — scenes: ${some(scenes)}`);
      else to.push(target);
    };
    // (A scene may be a question alone — the title, with its one way in — and then has no lines.)
    const asks = Array.isArray(scene.choices) && named(scene.question);
    if (!Array.isArray(scene.lines) || (scene.lines.length === 0 && !asks))
      problems.push(
        `${at}.lines: a scene has at least one line: [{ who, text, yomi }] (only a scene that asks a \`question\` and gives \`choices\` may have none: [])`,
      );
    list(scene.lines).forEach((written, i) => {
      const said = record(written);
      if (!said || !named(said.text)) return void problems.push(`${at}.lines[${i}]: a line is { who (a name, or null for the narrator), text, yomi }`);
      if (said.who !== null && said.who !== undefined && !named(said.who)) problems.push(`${at}.lines[${i}].who: a name, or null for the narrator`);
      if (named(said.who) && !voices.includes(said.who)) problems.push(`${at}.lines[${i}].who: '${said.who}' has no voice — cast in voices: ${some(voices)}`);
      if (named(said.who) && said.face === undefined && !cast && faces && faces[said.who] === undefined)
        problems.push(`${at}.lines[${i}].who: '${said.who}' has no face in data.faces — give a frame of the 'faces' sheet, or null for none`);
      if (named(said.who) && cast && cast[said.who] === undefined)
        problems.push(
          `${at}.lines[${i}].who: '${said.who}' is not in data.cast — give the name of their sheet of expressions, or null for somebody never seen`,
        );
      if (
        cast &&
        said.face !== undefined &&
        said.face !== null &&
        !(typeof said.face === "number" && Number.isInteger(said.face) && said.face >= 0 && said.face <= 3)
      )
        problems.push(`${at}.lines[${i}].face: an expression is a frame of the speaker's sheet — 0, 1, 2 or 3`);
      if (said.sound !== null && said.sound !== undefined && !(named(said.sound) && sounds.includes(said.sound)))
        problems.push(`${at}.lines[${i}].sound: '${String(said.sound)}' is not a sound of the game — sounds: ${some(sounds)}`);
    });
    if (!named(scene.bg) || !shown(scene.bg))
      problems.push(
        `${at}.bg: '${String(scene.bg)}' is a picture the backdrop does not show — give archetypes.backdrop.view.states one for it ({ "when": "it.picture == '${String(scene.bg)}'", "sprite": { "sheet": "<a sheet>", "frames": 0 } }) — sheets: ${some(sheets)}`,
      );
    if (scene.music !== null && scene.music !== undefined && !(named(scene.music) && sounds.includes(scene.music)))
      problems.push(`${at}.music: '${String(scene.music)}' is not a sound of the game — sounds: ${some(sounds)}`);

    const ways = ["choices", "next", "end"].filter((way) => scene[way] !== null && scene[way] !== undefined);
    if (ways.length !== 1) problems.push(`${at}: a scene goes on in exactly one way — choices, next, or end — and this one has ${some(ways)}`);
    if (scene.choices !== null && scene.choices !== undefined) {
      const choices = list(scene.choices);
      if (choices.length < 1) problems.push(`${at}.choices: at least one choice: [{ label, to, flag?, needs?, lacks? }]`);
      choices.forEach((choice, i) => {
        const chosen = record(choice);
        if (!chosen || !named(chosen.label)) problems.push(`${at}.choices[${i}]: a choice is { label, to, flag?, needs?, lacks? }`);
        go(`${at}.choices[${i}].to`, chosen?.to);
      });
      if (choices.length > 6) problems.push(`${at}.choices: at most 6 choices`);
    }
    if (scene.next !== null && scene.next !== undefined) {
      const next = list(scene.next);
      next.forEach((way, i) => go(`${at}.next[${i}].to`, record(way)?.to));
      const last = record(next[next.length - 1]);
      if (!last || last.needs !== undefined) problems.push(`${at}.next: the last entry has no 'needs' — it is where the story goes when no other fits`);
    }
    if (scene.end !== null && scene.end !== undefined && !(named(scene.end) && endings && named(endings[scene.end])))
      problems.push(`${at}.end: '${String(scene.end)}' has no words in data.endings — endings: ${some(Object.keys(endings ?? {}))}`);
    leads.set(name, to);
  }

  // The story is read every way it can be read. A place in it is a scene and the flags the reader has by then: what is
  // offered and where a scene leads on depend on them, so a way that looks open on the page may never be.
  type Place = { scene: string; flags: string[]; to: string[]; ends: boolean; stuck: boolean };
  const places = new Map<string, Place>();
  const keyOf = (scene: string, flags: string[]): string => [scene, ...[...flags].sort()].join("\n");
  const waiting: { scene: string; flags: string[] }[] = [{ scene: first, flags: [] }];
  let whole = true;
  while (waiting.length > 0) {
    const { scene: name, flags } = waiting.pop()!;
    const scene = story[name];
    if (!scene || !Object.hasOwn(story, name) || places.has(keyOf(name, flags))) continue;
    if (places.size >= MOST_PLACES) {
      whole = false;
      break;
    }
    const has = (flag: unknown): boolean => named(flag) && flags.includes(flag);
    const asks = (flag: unknown): boolean => flag !== null && flag !== undefined;
    const place: Place = { scene: name, flags, to: [], ends: asks(scene.end), stuck: false };
    places.set(keyOf(name, flags), place);
    const go = (to: unknown, flag?: unknown): void => {
      if (!named(to) || !Object.hasOwn(story, to)) return;
      const held = named(flag) && !flags.includes(flag) ? [...flags, flag] : flags;
      place.to.push(keyOf(to, held));
      waiting.push({ scene: to, flags: held });
    };
    // As the template's `tell` goes on: the choices a reader with these flags is offered, or the first `next` that fits.
    if (asks(scene.choices)) {
      for (const choice of list(scene.choices).map(record))
        if (choice && (!asks(choice.needs) || has(choice.needs)) && (!asks(choice.lacks) || !has(choice.lacks))) go(choice.to, choice.flag);
      place.stuck = place.to.length === 0;
    } else if (!place.ends) {
      const way = list(scene.next)
        .map(record)
        .find((entry) => entry && (!asks(entry.needs) || has(entry.needs)));
      if (way) go(way.to);
      // (None fits: the last entry asks for a flag, which is said of the scene above.)
      else place.stuck = true;
    }
  }
  // A story of very many flags is not read whole: then each way is taken as open, as it is written.
  if (!whole) {
    places.clear();
    for (const name of scenes)
      places.set(name, { scene: name, flags: [], to: leads.get(name) ?? [], ends: story[name]?.end !== null && story[name]?.end !== undefined, stuck: false });
    const seen = new Set<string>();
    const walk = (name: string): void => {
      if (seen.has(name) || !places.has(name)) return;
      seen.add(name);
      places.get(name)!.to.forEach(walk);
    };
    walk(first);
    for (const name of scenes) if (!seen.has(name)) places.delete(name);
  }
  const having = (flags: string[]): string => (flags.length > 0 ? ` (having chosen ${flags.join(", ")})` : "");
  const reached = new Set([...places.values()].map((place) => place.scene));
  for (const name of scenes)
    if (!reached.has(name))
      problems.push(`data.story.${name}: no reader comes here from '${first}' — lead to it (by a way whose flags can be had), or take it out`);
  for (const name of reached) {
    const stuck = [...places.values()].find(
      (place) => place.scene === name && place.stuck && story[name]?.choices !== null && story[name]?.choices !== undefined,
    );
    if (stuck)
      problems.push(
        `data.story.${name}.choices: a reader${having(stuck.flags)} is offered none of these, and the story stops — leave one choice that is always there`,
      );
  }
  // And from every place the story comes to, it can come to an end: a way that only goes round holds the reader for ever.
  // (A place where the story stops is said above, and is not said again of every scene that leads to it.)
  const ending = new Set([...places].filter(([, place]) => place.ends || place.stuck).map(([key]) => key));
  for (let grew = true; grew;) {
    grew = false;
    for (const [key, place] of places) {
      if (ending.has(key) || !place.to.some((to) => ending.has(to))) continue;
      ending.add(key);
      grew = true;
    }
  }
  const endless = [...places].filter(([key, place]) => !ending.has(key) && !place.stuck).map(([, place]) => place);
  if (places.size > 0 && ![...places.values()].some((place) => place.ends))
    problems.push(`data.story: no scene that can be reached ends the story — give the last scenes "end": "<a name of data.endings>"`);
  else
    for (const name of new Set(endless.map((place) => place.scene))) {
      const flags = endless.find((place) => place.scene === name)!.flags;
      problems.push(`data.story.${name}: a reader here${having(flags)} can come to no ending: the story only goes round — lead on to a scene with "end"`);
    }
  return problems.map((problem) => `game: ${problem}`);
}

/** Fewer lines than this is a sketch of a novel. */
const MIN_LINES = 60;

/** A word about a novel that passed: what would make it more of one. */
export function storyNotes(game: unknown): string {
  const found = storyOf(game);
  if (!found)
    return " Note: this is not built on the sound novel template (a story table in `data.story`, begun at `state.scene`), so its story could not be checked scene by scene. Build it on the template of the guide.";
  const lines = Object.values(found.story).flatMap((scene) => list(scene.lines).map((written) => record(written) ?? {}));
  const silent = lines.filter((written) => !named(written.yomi)).length;
  const scenes = Object.values(found.story);
  // What the people wear as they speak, and whether every scene was cut to one length.
  const spoken = lines.filter((written) => named(written.who));
  const faceOf = (written: Json): number => (typeof written.face === "number" ? written.face : 0);
  const moved = spoken.filter((written) => faceOf(written) !== 0).length;
  const unworn = ["surprised", "glad", "grave"].filter((_, i) => !spoken.some((written) => faceOf(written) === i + 1));
  const longest = Math.max(0, ...scenes.map((scene) => list(scene.lines).length));
  // Whether a choice is ever remembered: a flag given by one, and read by a way on or by another choice.
  const ways = scenes.flatMap((scene) => [...list(scene.choices), ...list(scene.next)].map((way) => record(way) ?? {}));
  const asked = scenes.filter((scene) => list(scene.choices).length > 1).length;
  const remembered = ways.filter((way) => named(way.needs) || named(way.lacks)).length;
  // A question some reader is left one answer to (or none): several choices written, and all but one for those who
  // chose something earlier. A pair that shares a flag (`needs` it, `lacks` it) is one that is always there.
  const lone = Object.entries(found.story)
    .filter(([, scene]) => {
      const choices = list(scene.choices).map((choice) => record(choice) ?? {});
      if (choices.length < 2) return false;
      const open = choices.filter((choice) => !named(choice.needs) && !named(choice.lacks)).length;
      const paired = new Set(
        choices.filter((choice) => named(choice.needs) && choices.some((other) => other.lacks === choice.needs)).map((choice) => choice.needs),
      ).size;
      return open + paired < 2;
    })
    .map(([name]) => name);
  const counts = scenes.map((scene) => list(scene.lines).length).filter((count) => count > 0);
  const even = counts.length >= 5 && counts.every((count) => count === counts[0]);
  const places = new Set(scenes.map((scene) => scene.bg).filter(named)).size;
  const tunes = new Set(scenes.map((scene) => scene.music).filter(named)).size;
  // The narrator's lines, and those of them long enough to show something: a text in kana or kanji is counted by its
  // characters (a space in it does not make it words), another by its words.
  const told = lines.filter((written) => written.who == null && named(written.text)).map((written) => String(written.text));
  const long = told.filter((text) => (CJK.test(text) ? [...text].length >= 28 : text.trim().split(/\s+/).length >= 9)).length;
  const ends = new Set(
    Object.values(found.story)
      .map((scene) => scene.end)
      .filter(named),
  ).size;
  return [
    silent > 0 ? ` Note: ${silent} of its ${lines.length} lines have no \`yomi\` and are not spoken: write each line's \`yomi\`.` : "",
    ends < 2 ? " Note: it has one ending. Let what the reader chooses matter: at least two endings." : "",
    places < MIN_PLACES && lines.length >= MIN_LINES
      ? ` Note: it has ${places} picture${places === 1 ? "" : "s"} of places for ${scenes.length} scenes, so the same picture stays for scene after scene. Generate 5 or 6 places, and one picture of the moment the story turns on.`
      : "",
    tunes < MIN_TUNES && lines.length >= MIN_LINES
      ? ` Note: it has ${tunes} piece${tunes === 1 ? "" : "s"} of music. Give it four at least: the everyday, the uneasy, the climax and the ending.`
      : "",
    record(found.data.cast) && spoken.length >= 20 && moved < spoken.length / 4
      ? ` Note: its people are calm in ${spoken.length - moved} of their ${spoken.length} lines${unworn.length > 0 ? `, and nobody is ever ${unworn.join(" or ")}` : ""}. Each has a sheet of four expressions: give a line its \`face\` wherever what is said is not said calmly — 1 surprised or afraid, 2 glad, 3 grave (angry, resolved, grieving) — about one spoken line in three.`
      : "",
    even
      ? ` Note: every scene has exactly ${counts[0]} lines. Let the telling breathe: a passing scene may be short, and the scenes the story turns on are 12 to 16 lines.`
      : lines.length >= MIN_LINES && longest < 12
        ? ` Note: no scene is longer than ${longest} lines. The scenes the story turns on — the climax, the last meeting — are the longest: tell them in 12 to 16 lines.`
        : "",
    lone.length > 0
      ? ` Note: the question in scene ${lone.map((name) => `"${name}"`).join(", ")} offers some readers a single answer: its other choices have \`needs\` (or \`lacks\`) and are not shown to a reader without that flag, and a question with one answer reads as a fault. Keep at least two choices open to everybody, or give the hidden choice a twin with \`lacks\` of the same flag (the same wish, refused: "Try the box — it is locked").`
      : "",
    lines.length >= MIN_LINES && asked > 0 && remembered === 0
      ? " Note: nothing the reader chooses is remembered: every choice only picks the next scene. Give one choice a `flag`, and let a later scene go by it (`next: [{ needs, to }, { to }]`, or a choice with `needs`): what was chosen early then changes how it ends."
      : "",
    lines.length >= MIN_LINES && told.length > 0 && long < told.length / 3
      ? " Note: most of the narrator's lines are a few words. Tell it as a novel: whole sentences of what is seen, heard and felt (40 to 70 characters in Japanese, 12 to 25 words in English)."
      : "",
    lines.length < MIN_LINES
      ? ` Note: it is short — ${lines.length} lines in ${Object.keys(found.story).length} scenes. A sound novel here is 8 to 12 scenes and at least ${MIN_LINES} lines: tell more in each scene (the place, then the people talking) and check again, unless the user asked for something brief.`
      : "",
  ].join("");
}

/** The manuscript: what is agreed before anything is made. Said in the instructions, and again by the guide's tool to an assistant that asks for the guide first. */
export const NOVEL_MANUSCRIPT = [
  '**The story is agreed in words before anything is made of it.** A whole novel made at once — pictures, voices, music — is too much for the user to review, and costly to make again. So first write the story as a manuscript in the conversation, as plain text, calling no tool and generating no picture: the title and the premise in a line or two; the cast (each character\'s name, who they are, how they look and sound); then every scene in order, whole — a heading with the scene\'s name and its place, each line as it will be read (`Name: words`, the narrator\'s lines with no name), each question with its choices, where each choice leads and what is remembered; and each ending with its name. Write the lines themselves, not a summary of them: this text is what will be read and heard. No JSON, no `yomi`, no image prompts in the manuscript. Then ask the user what to change, change it, and show what changed (the whole scene again, not the whole story, unless they ask) — as often as they like. Go on to make the novel only when the user says so in their own words ("make it", "this is fine", "go on"): silence, thanks or a question is not that. Then use the agreed lines as they are — do not rewrite them while making the novel, beyond what the check requires, and say so if it required any.',
  'The manuscript is skipped only when the user asks for that outright ("just make it", "no manuscript", "skip the text"). A novel already made is changed the same way in small: say in a few lines what will change and show the new lines before making it again — a change to pictures, sounds or voices alone needs no manuscript, only a line saying what you will do.',
];

export const NOVEL_INSTRUCTIONS = [
  "This is the MulmoGames Sound Novel Maker: it makes one kind of work — an original sound novel (a visual novel): a story read line by line over painted scenes, with characters' portraits and voices, background music, sound effects, choices that are remembered and several endings. The novel is pure data (MulmoGameScript), played in the conversation and, if the user asks, shared as a page anyone can open.",
  "When the user asks for a story, a sound novel, a visual novel, an interactive story or a mystery to read while this is connected, make it here and show it with play_game — never as raw HTML, a canvas or custom code. The work itself is never left as text alone: the text comes first, as its manuscript (next).",
  ...NOVEL_MANUSCRIPT,
  "How to make one, once the user has agreed to the manuscript: 1) call get_authoring_guide once and follow it closely — it holds a complete novel to copy: keep its procedures and rules exactly and write only the story table, the pictures, the cast and the sounds; 2) the story is the manuscript the user agreed to — a manuscript is planned to this size: a premise, 2 to 4 characters, 8 to 12 scenes of 8 to 16 lines each — a quarter of an hour's reading, 60 lines at the very least, the narrator's lines whole sentences that show the place and what is felt; a few short lines are a synopsis, not a novel — with three or four choices, at least one remembered and answered scenes later, and 3 endings (2 to 4), the scenes the story turns on the longest, in the language the user writes in; 3) generate the pictures and attach each with upload_image: a landscape picture for each place — five or six in a novel, so that the picture changes as the story moves — one more for the moment the story turns on, and for EACH character one picture of their own: four expressions of the same person in a 2×2 grid (calm, surprised, glad, grave), each from the waist up isolated on an empty transparent background with NO scenery, room, city, sky or box behind them — whoever speaks is shown standing in the scene, wearing the expression of the line. Write down one rendering style (medium, brushwork, palette, lighting) and one description of each character (hair, eyes, clothes, age) and repeat them word for word in every image prompt, keeping setting/place words (city, street, lanterns, buildings, sky) for the place and climax prompts only — never in a character sheet prompt, or the image model will paint a background inside each portrait cell; 4) cast a voice for each character and write `yomi` for every line; give each mood of the story its own quiet music and add sound effects where something is heard; 5) call check_game and mend what it reports until it passes; 6) call play_game.",
  "The lines are spoken by the player's own browser, inside this conversation too: the voice is made ready from the moment the novel is shown (its model is fetched once, which takes a minute or so the first time), so the first lines may pass in silence. Write `yomi` for every line, and tell the user in a line that the voices begin a little after they start reading, and are heard at the shared address as well.",
  "If image generation or upload_image is not available, say so in a line and draw the scenes and the characters' sheets with `draw` sheets as the guide tells — a novel is never shown as plain shapes.",
].join("\n");

export const NOVEL_FIRST = [
  "# Writing a sound novel",
  "",
  "A sound novel here is always the same small machine and a story it reads. **Copy the template below whole. Keep `procedures`, `rules`, `outcomes`, `controls`, `legend`, `kits`, `music` and the level exactly as they are** — they walk any story — and write your own: `id`, `title`, `description`, `howToPlay`, `assets.sheets`, `data` (the story, the cast, the endings), `state.mood` (the music it begins with), the `states` of `archetypes.backdrop`, `sounds`, `voices` and `theme`. Keep `archetypes.figure` as it is but for its `states` — one for each character who is seen, naming their sheet — and keep `fade` on both archetypes (one place gives way to the next, a face comes and goes) and `theme.letters` (the words are written out as they are read; a tap shows the rest). The level's `game` is the game's `id`.",
  "",
  "## The story table: `data.story`",
  "",
  "A record of scenes by name; the story begins at `state.scene`, which is `title`: **keep the `title` scene** — the picture of the first place, no lines, the novel's title as its `question` and one choice that begins the story (its `label` in the story's language, its `to` the first scene). A scene is:",
  "",
  '- `bg` — the picture behind it: the name of a sheet in `assets.sheets`, which must also have a state in `archetypes.backdrop.view.states` (`{ "when": "it.picture == \'harbor\'", "sprite": { "sheet": "harbor", "frames": 0 } }` — one for every place).',
  "- `music` — the name of a sound to loop from this scene on; leave it out (or null) to keep what is playing. Change it when the mood changes.",
  "- `lines` — what is read, in order: `{ who, text, yomi, sound?, face?, shake? }`. `who` is a character's name as cast in `voices`, or null for the narrator. `text` is one or two sentences: a long passage is several lines. `yomi` is the line as YomiScript (below): write it for every line. `sound` is the name of a sound played as the line appears (a knock, thunder). `shake: true` shakes the picture as the line appears — a blow, a bell struck, the ground giving way: once or twice in a novel. `face` is the expression the speaker wears as they say it — a frame of their own sheet: 0 calm (what is shown without `face`), 1 surprised or afraid, 2 glad, 3 grave: angry, resolved or grieving. **Use it**: a line said in surprise, in joy or in anger shows it — about one spoken line in three wears something other than calm, and all four expressions appear in the novel. A face that never changes through a whole story is a mask.",
  "- then **exactly one** way on:",
  "  - `choices` — `[{ label, to, flag?, needs?, lacks? }]`, at most 6: the reader picks one and the story goes to scene `to`. `flag` is remembered once chosen. Every question must leave every reader at least two answers: a choice with `needs` is not there for a reader without the flag, so keep two choices open to all, or pair it with a choice that `lacks` the same flag. A choice with `needs` is offered only to a reader who has that flag, with `lacks` only to one who has not; leave one choice that is always there. `question` and `questionYomi` on the scene are the words asked above the choices.",
  "  - `next` — `[{ needs?, to }]`: no question; the story goes to the first entry whose `needs` the reader has, and the last entry has none. This is how a choice made early changes a scene much later.",
  '  - `end` — the name of an ending in `data.endings`, whose text is shown as the story closes: `"endings": { "kept": "Ending 1: The Letter — …" }`.',
  "",
  '`data.cast` gives each character the name of their own sheet of expressions (`{ "Mira": "mira", "Old Tam": "tam" }`), or null for somebody never seen (a voice on the radio); and `archetypes.figure.view.states` has one entry for each who is seen: `{ "when": "it.who == \'Mira\'", "sprite": { "sheet": "mira", "by": "face", "frames": { "0": 0, "1": 1, "2": 2, "3": 3 } } }`. **Whoever speaks stands in the scene**, wearing the line\'s expression: drawn large over the place until the scene changes, and small beside their words — so let people speak in the scenes they are in.',
  "",
  "## How long",
  "",
  "A sound novel is read for a quarter of an hour, not a minute: **8 to 12 scenes of 8 to 16 lines each, 60 lines at the very least** — not all of one length: a passing scene is short, and the scenes the story turns on (the climax, the last meeting) are the longest, 12 to 16 lines. Let a scene breathe — what the place looks and sounds like in the narrator's lines, then the people talking, back and forth, before anything is asked. **The narrator's lines are whole sentences, not notes**: 40 to 70 characters in Japanese, 12 to 25 words in English, each saying something seen, heard or felt — the light, the air, the silence, what somebody does with their hands. 'The mill had stopped.' is a synopsis; 'The mill wheel hung still over the water, and for the first time she could hear the bees in the clover.' is a novel. What people say may be short. Three or four choices in a novel are enough; what makes it long is the telling. At least one choice is remembered (`flag`) and changes something scenes later, and a novel of this length has three endings: the good one, the other, and one reached only by what was chosen early. check_game says so when a novel is short.",
  "",
  "check_game reads the table: every `to` must be a scene, every scene must be reached, every reachable path must come to an `end`.",
  "",
  "## The pictures",
  "",
  '- **Generate them, and attach each with `upload_image`**; put the reference it returns in `assets.sheets.<name>.src` with `"grid": [columns, rows]` — how many cells the picture is cut into, whatever its size: `[1, 1]` for a place, `[2, 2]` for the sheet of a character.',
  "- **A place**: one landscape picture (3:2, e.g. 1536×1024), no people in it and no text, and the lower third calm — the words are shown over it. One for each place, **5 or 6 in a novel**: no more than two scenes running should share a picture, and the same place at another hour (night, rain) is another picture. The level's board is 3 wide and 2 high to fit; keep it.",
  "- **The characters**: for EACH character who is seen, one square picture (1024×1024) of that one person four times, in a 2×2 grid of four equal quarters — top-left calm, top-right surprised or afraid, bottom-left glad, bottom-right grave (angry, resolved, grieving) — the same clothes, hair and framing in all four, from the waist up, facing the viewer, centred, with nothing reaching into the next quarter, **isolated on a completely empty transparent background** (PNG) — **no scenery, no room, no city, no sky, no framing box, no borders and no text inside any cell** (the character stands over the scene's own backdrop; if any background is painted behind them, regenerate the sheet without place/setting words). Two to four characters in a novel: with the places that is 8 to 10 pictures. A sheet is both the figure standing in the scene and the face beside the words.",
  "- **The moment the story turns on** (an event picture): one more landscape picture, of the climax as it happens — the people in it, seen from where the reader stands. Use it as that scene's `bg` and tell the scene in the narrator's lines (`who` null), so that nobody is drawn standing over it.",
  "- **One style, repeated**: decide the rendering style once (medium, brushwork, palette and lighting — for example: 'soft watercolour and ink, muted teal and amber, warm rim light') and put those very same style words in every prompt. Keep setting/place words (like '1920s harbour town', 'neon Tokyo street', 'lanterns', 'skyscrapers') in the place and climax prompts only — **never include setting or scenery words in a character sheet prompt**, or the image generator will paint a background inside each of the four cells instead of leaving them transparent. Describe each character once (hair, eyes, clothes, age) and repeat that verbatim wherever they appear.",
  "- At most 12 pictures in a novel and 6 MB in all, each a PNG, JPEG or WebP of at most 1 MB: ask for JPEG for the places. If a character's PNG is refused as too large, make it again smaller (768×768) before giving up its transparency. An address of the internet in `src` shows nothing.",
  "- If no picture can be generated or attached, draw them: a `draw` sheet (below) for the places and one for each character (four cells: the four expressions), with `cell` in place of `grid`. Never leave a novel without pictures.",
  "",
  "## The voices, the music and the sounds",
  "",
  "- Cast every character in `voices` (the presets are listed below) and keep `narrator` for the lines nobody says. Voices speak Japanese and English: write the novel in the user's language, and where that is neither, write it without `yomi` and say that it will be read, not heard.",
  "- **Write `yomi` on every line.** It is the longest part of the work and the one that makes a sound novel: do not skip lines.",
  "- Give each mood its own looping `jingle`, **four at least**: the everyday, the uneasy (searching, something wrong), the climax, and the ending — the scenes that close the story have music of their own. **Compose them for this story** — a melody of its own, not the template's notes with another name: one short theme that comes back slower or in a minor key where the story darkens ties a novel together. Any scene may have music of its own (a place, a person's theme): there is no limit but the game's size. Quiet (`gain` about 0.25), each named as a scene's `music`. `state.mood` is the one playing as the story begins.",
  "- A sound effect is an `sfx` or a short `jingle` named by a line's `sound`: wherever something is heard in the telling — a bell, wind, water, a door, a blow — let it be heard, several in every scene's worth of story rather than one in the whole novel.",
  "",
  "## Before you show it",
  "",
  "- An original story: its own title, people and places — not a retelling of an existing work.",
  "- Read your own table once: does every choice lead somewhere that answers it? Does a flag set early change something later?",
  "- Call check_game, mend everything it reports, then play_game.",
].join("\n");

/** The parts of the whole guide a novel is written from: how a line is spoken, how pictures are drawn, how sounds are made. */
const SECTIONS = ["### Lines that are spoken", "### Pictures the script draws", "## Sounds"];

/** One section of a guide in Markdown: from its heading to the next of its own depth or above. */
export function sectionOf(guide: string, heading: string): string {
  // (A guide checked out on Windows has its lines ended as Windows ends them.)
  const rows = guide.split(/\r?\n/);
  const from = rows.indexOf(heading);
  if (from < 0) return "";
  const depth = heading.indexOf(" ");
  const to = rows.findIndex((row, i) => i > from && /^#{1,6} /.test(row) && row.indexOf(" ") <= depth);
  return rows
    .slice(from, to < 0 ? rows.length : to)
    .join("\n")
    .trim();
}

/** What an assistant writes a sound novel from: how one is made, a whole one to copy, and the parts of the guide it draws on. */
export function novelGuide(whole: string): string {
  return [
    NOVEL_FIRST,
    "## The template: a whole sound novel",
    "The game document:",
    "```json\n" + JSON.stringify(TEMPLATE.game) + "\n```",
    "Its one level:",
    "```json\n" + JSON.stringify(TEMPLATE.levels[0]) + "\n```",
    "(Its three `src` are placeholders: replace each with a reference from upload_image.)",
    "# Reference",
    ...SECTIONS.map((heading) => sectionOf(whole, heading).replace(/^#+ /, "## ")),
  ].join("\n\n");
}
