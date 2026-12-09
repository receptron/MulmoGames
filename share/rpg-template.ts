// The role-playing game an assistant is given to copy (share/rpg.ts): a small whole one, whose rules and procedures
// walk any such game — maps to walk, people to talk to, a shop, chests, a locked gate, fights met by chance and a
// boss — and whose own content is all in tables of data (`data.people`, `data.foes`, `data.items`, `data.lands`,
// `data.maps`, `data.endings`) and in the level's maps. It loads and is played to its end by `tests/rpg.test.ts`.

type Shape = Record<string, unknown>;
const rect = (x: number, y: number, w: number, h: number, fill: string, more: Shape = {}): Shape => ({ rect: [x, y, w, h], fill, ...more });
const circle = (x: number, y: number, r: number, fill: string, more: Shape = {}): Shape => ({ circle: [x, y, r], fill, ...more });
const ellipse = (x: number, y: number, rx: number, ry: number, fill: string, more: Shape = {}): Shape => ({ ellipse: [x, y, rx, ry], fill, ...more });
const polygon = (points: number[], fill: string): Shape => ({ polygon: points, fill });
const stroke = (points: number[], color: string, width: number): Shape => ({ line: points, stroke: color, width });
const base = (fill: string): Shape => rect(0, 0, 100, 100, fill);

const GRASS = "#5f9f52";
const tufts = (color: string): Shape[] => [
  stroke([18, 30, 22, 20, 26, 30], color, 3),
  stroke([62, 44, 66, 34, 70, 44], color, 3),
  stroke([34, 78, 38, 68, 42, 78], color, 3),
  stroke([80, 84, 84, 74, 88, 84], color, 3),
];
const WATER = [
  base("#3d7fc4"),
  { path: "M8 30 Q 20 22 32 30 T 56 30", stroke: "#8fc0ee", width: 4 },
  { path: "M44 66 Q 56 58 68 66 T 92 66", stroke: "#8fc0ee", width: 4 },
];
const CAVE = [base("#6b6258"), circle(24, 30, 4, "#5a5249"), circle(70, 62, 5, "#5a5249"), circle(44, 84, 3, "#7d7368")];

/** The ground and what stands on it: one cell a kind, drawn by the script (nothing is fetched for a tile). */
const TILES: Shape[][] = [
  [base(GRASS), ...tufts("#4a8442")],
  [base("#c9b27c"), circle(26, 34, 4, "#b39c68"), circle(68, 58, 5, "#b39c68"), circle(40, 82, 3, "#d9c693")],
  [base(GRASS), rect(44, 62, 12, 26, "#6b4a2a"), circle(50, 42, 30, "#2f6b34"), circle(38, 34, 12, "#3f8544")],
  WATER,
  [
    base("#565c7d"),
    stroke([0, 34, 100, 34], "#3d4260", 4),
    stroke([0, 68, 100, 68], "#3d4260", 4),
    stroke([50, 0, 50, 34], "#3d4260", 4),
    stroke([24, 34, 24, 68], "#3d4260", 4),
    stroke([76, 34, 76, 68], "#3d4260", 4),
    stroke([50, 68, 50, 100], "#3d4260", 4),
  ],
  [base("#a9b86f"), circle(30, 30, 3, "#95a45d"), circle(72, 70, 3, "#95a45d")],
  [base("#4c8a4a"), ...tufts("#2f6b34"), polygon([8, 96, 16, 60, 24, 96], "#3a7a3c"), polygon([52, 96, 60, 56, 68, 96], "#3a7a3c")],
  CAVE,
  [...CAVE, polygon([10, 92, 22, 30, 50, 12, 80, 28, 92, 92], "#3a3348"), polygon([30, 60, 50, 22, 62, 60], "#4d4563")],
  [...WATER, rect(0, 14, 100, 72, "#a07848"), stroke([0, 38, 100, 38], "#7a5a34", 4), stroke([0, 62, 100, 62], "#7a5a34", 4)],
  [base("#0d0f16")],
];

/** Things on a map: a way to another map, a chest, a locked gate, a spring that heals, somebody who must be fought. */
const THINGS: Shape[][] = [
  [rect(18, 20, 64, 80, "#5a3a1a", { round: 30 }), rect(28, 32, 44, 68, "#1b1410", { round: 22 })],
  [rect(14, 40, 72, 44, "#b9812e", { round: 6 }), rect(14, 30, 72, 22, "#e0af68", { round: 10 }), rect(44, 46, 12, 16, "#5a3a1a")],
  [rect(6, 10, 88, 86, "#3a3348"), ...[22, 40, 58, 76].map((x) => stroke([x, 10, x, 96], "#b9b3cf", 6)), circle(50, 54, 9, "#e0af68")],
  [circle(50, 54, 38, "#3d7fc4"), circle(50, 54, 26, "#7dcfff"), circle(44, 48, 8, "#d9f6ff")],
  [
    ellipse(50, 60, 34, 36, "#3b1d3f"),
    polygon([18, 40, 30, 4, 42, 34], "#3b1d3f"),
    polygon([82, 40, 70, 4, 58, 34], "#3b1d3f"),
    circle(38, 52, 6, "#ffd34d"),
    circle(62, 52, 6, "#ffd34d"),
  ],
];

const said = (text: string, yomi: string) => ({ text, yomi });

export const RPG_TEMPLATE = {
  game: {
    format: "mulmogamescript/0",
    id: "the-quiet-mill",
    title: "The Quiet Mill",
    description: "A role-playing game: the spark that turns the mill was carried off into the Reed Cave. Walk, talk, trade, fight, and bring it home.",
    howToPlay:
      "Walk with the arrow keys or the pad. Walk into people to talk, into chests to open them. In a fight, choose what to do. Heal (H) uses a remedy.",
    kits: ["grid"],
    camera: { follow: "hero", view: { width: 15, height: 11 } },
    controls: {
      dpad: true,
      restart: true,
      buttons: {
        heal: {
          label: "Heal ({length(filter(items, i => data.items[i].heal != null))})",
          keys: ["h"],
          place: "bottom-right",
          size: "medium",
          when: "fighting == 0",
        },
      },
    },
    state: {
      hp: 22,
      maxHp: 22,
      atk: 5,
      def: 1,
      level: 1,
      exp: 0,
      gold: 0,
      items: ["herb"],
      flags: [],
      here: "",
      fighting: 0,
      foe: "",
      foeHp: 0,
      won: "",
      // In a fight: spirit for skills, whether guarding, the turn, a heavy blow coming, a foe enraged, venom in the blood.
      sp: 0,
      guard: 0,
      turn: 0,
      omen: 0,
      raged: 0,
      venom: 0,
      backMap: "",
      backX: 0,
      backY: 0,
      ending: "",
    },
    assets: {
      sheets: {
        // The ground and the things on a map are drawn by the script.
        tiles: { cell: 96, draw: TILES },
        things: { cell: 96, draw: THINGS },
        // Generated pictures, each cut in a 2 × 2 grid: the faces of those who speak, and what is fought.
        faces: { src: "asset:REPLACEface1", grid: [2, 2] },
        foes: { src: "asset:REPLACEfoes1", grid: [2, 2], cutout: true },
        // The hero walking: four rows (down, left, right, up) of four steps.
        hero: { src: "asset:REPLACEhero1", grid: [4, 4], cutout: true },
        // Four of the people who stand on the maps.
        folk: { src: "asset:REPLACEfolk1", grid: [2, 2], cutout: true },
      },
    },
    data: {
      // Where the hero wakes after falling in a fight.
      home: { map: "village", x: 7, y: 6 },
      // What each level gained adds, and how much experience the next one takes (level × level × `exp`).
      growth: {
        hp: 4,
        atk: 1,
        def: 0,
        exp: 5,
        // The most spirit that can be held.
        sp: 6,
        // At each level the player chooses one.
        choose: [
          { name: "Strength", atk: 2 },
          { name: "Guard", def: 1 },
          { name: "Life", hp: 8 },
        ],
      },
      // What spirit (SP) is spent on in a fight: `cost`, from which `level` it is known, and what it does — strikes
      // `times` as hard, strikes past the foe's defence (`pierce`), or heals.
      skills: {
        heavy: { name: "Heavy Blow", cost: 3, times: 2 },
        needle: { name: "Needle Thrust", cost: 2, pierce: true, level: 2 },
        breath: { name: "Second Wind", cost: 4, heal: 14, level: 3 },
      },
      // Every map of the level: the music that loops there.
      maps: { village: { music: "town" }, moor: { music: "field" }, cave: { music: "deep" } },
      // Ground where something may be met: how often in a hundred steps, and what.
      lands: {
        moor: { danger: 7, foes: ["Burr Hopper", "Mire Lamp"] },
        cave: { danger: 8, foes: ["Mire Lamp", "Reed Biter"] },
      },
      // What is fought: `frame` is its picture in the sheet `foes`. `boss: true` cannot be run from.
      foes: {
        "Burr Hopper": { hp: 7, atk: 4, def: 0, exp: 2, gold: 4, frame: 0 },
        // Its touch may poison (`venom`: so much every turn until a remedy is used).
        "Mire Lamp": { hp: 10, atk: 4, def: 0, exp: 3, gold: 6, frame: 1, venom: 1 },
        // A hard shell (`def` high): a plain blow does little, a skill that pierces does much.
        "Reed Biter": { hp: 14, atk: 6, def: 5, exp: 7, gold: 10, frame: 2 },
        // Every third turn it gathers itself (`heavy.says`), and the turn after strikes `times` as hard: the turn to guard.
        // Half beaten, it rages (`rage`): its attack rises.
        "Moth King": {
          hp: 96,
          atk: 9,
          def: 3,
          exp: 40,
          gold: 60,
          frame: 3,
          boss: true,
          music: "battle",
          heavy: { every: 3, times: 2, says: "The Moth King spreads its wings wide…" },
          rage: { atk: 3, says: "The Moth King shrieks, and the dust on its wings burns red!" },
        },
      },
      // What is carried: `heal` is used up to mend; `atk` or `def` is worn from the moment it is had; neither is a key.
      items: {
        herb: { name: "Herb", price: 8, heal: 15 },
        staff: { name: "Ash Staff", price: 30, atk: 4 },
        coat: { name: "Felt Coat", price: 24, def: 2 },
        key: { name: "Cave Key" },
      },
      // Who can be talked to. `talk` is tried from the top: the first entry whose `needs` (a flag the player has) and
      // `lacks` (one they have not) hold is said — its `lines`, then what it gives, sells or ends.
      people: {
        Odda: {
          sheet: "faces",
          frame: 0,
          talk: [
            {
              needs: "spark",
              lines: [
                said(
                  "The spark! You carried it all this way.",
                  "en-US /ðə<t:The> ˈspɑɹk<t: spark!> ↘ ju<t: You> ˈkæ.ɹid<t: carried> ɪt<t: it> ˈɔl<t: all> ðɪs<t: this> ˈweɪ<t: way.> ↘/",
                ),
                said(
                  "Listen. The mill is turning again.",
                  "en-US /ˈlɪ.sən<t:Listen.> ↘ ðə<t: The> ˈmɪl<t: mill> ɪz<t: is> ˈtɝ.nɪŋ<t: turning> ə.ˈɡɛn<t: again.> ↘/",
                ),
              ],
              end: "home",
            },
            {
              needs: "asked",
              lines: [
                said(
                  "The Reed Cave lies east, over the bridge. See Fenn about a staff first.",
                  "en-US /ðə<t:The> ˈɹid<t: Reed> ˈkeɪv<t: Cave> ˈlaɪz<t: lies> ˈist<t: east,> ‖ ˈoʊ.vɚ<t: over> ðə<t: the> ˈbɹɪdʒ<t: bridge.> ↘ ˈsi<t: See> ˈfɛn<t: Fenn> ə.ˈbaʊt<t: about> ə<t: a> ˈstæf<t: staff> ˈfɝst<t: first.> ↘/",
                ),
              ],
            },
            {
              lines: [
                said(
                  "You came. Since the Moth King took the spark, the mill has not turned.",
                  "en-US /ju<t:You> ˈkeɪm<t: came.> ↘ ˈsɪns<t: Since> ðə<t: the> ˈmɔθ<t: Moth> ˈkɪŋ<t: King> ˈtʊk<t: took> ðə<t: the> ˈspɑɹk<t: spark,> ‖ ðə<t: the> ˈmɪl<t: mill> hæz<t: has> ˈnɑt<t: not> ˈtɝnd<t: turned.> ↘/",
                ),
                said(
                  "Take this key to the gate in the Reed Cave, and bring the spark home.",
                  "en-US /ˈteɪk<t:Take> ðɪs<t: this> ˈki<t: key> tu<t: to> ðə<t: the> ˈɡeɪt<t: gate> ɪn<t: in> ðə<t: the> ˈɹid<t: Reed> ˈkeɪv<t: Cave,> ‖ ænd<t: and> ˈbɹɪŋ<t: bring> ðə<t: the> ˈspɑɹk<t: spark> ˈhoʊm<t: home.> ↘/",
                ),
              ],
              item: "key",
              flag: "asked",
            },
          ],
        },
        Fenn: {
          sheet: "faces",
          frame: 1,
          talk: [
            {
              lines: [
                said(
                  "Staves, coats and remedies. What will it be?",
                  "en-US /ˈsteɪvz<t:Staves,> ‖ ˈkoʊts<t: coats> ænd<t: and> ˈɹɛ.mə.diz<t: remedies.> ↘ ˈwʌt<t: What> wɪl<t: will> ɪt<t: it> ˈbi<t: be?> ↗/",
                ),
              ],
              shop: ["staff", "coat", "herb"],
            },
          ],
        },
        Pip: {
          sheet: "faces",
          frame: 2,
          talk: [
            {
              lines: [
                said(
                  "The spring in the square mends any wound. Just step into it!",
                  "en-US /ðə<t:The> ˈspɹɪŋ<t: spring> ɪn<t: in> ðə<t: the> ˈskwɛɹ<t: square> ˈmɛndz<t: mends> ˈɛ.ni<t: any> ˈwund<t: wound.> ↘ ˈdʒʌst<t: Just> ˈstɛp<t: step> ˈɪn.tu<t: into> ɪt<t: it!> ↘/",
                ),
              ],
            },
          ],
        },
        // Somebody who is fought (an entity of type `boss` by this name) says this before the fight.
        "Moth King": {
          sheet: "faces",
          frame: 3,
          talk: [
            {
              lines: [
                said(
                  "The spark is mine. Its warmth is mine. Turn back.",
                  "en-US /ðə<t:The> ˈspɑɹk<t: spark> ɪz<t: is> ˈmaɪn<t: mine.> ↘ ɪts<t: Its> ˈwɔɹmθ<t: warmth> ɪz<t: is> ˈmaɪn<t: mine.> ↘ ˈtɝn<t: Turn> ˈbæk<t: back.> ↘/",
                ),
              ],
            },
          ],
        },
      },
      endings: { home: "The Quiet Mill — the wheel turns, and the valley has its bread again." },
    },
    functions: {
      // Whether somebody may be told an entry of talk, a choice or a way: by the flags they have.
      open: { args: ["t"], value: "(t.needs == null || contains(flags, t.needs)) && (t.lacks == null || !contains(flags, t.lacks))" },
      remedies: { args: [], value: "filter(items, i => data.items[i].heal != null)" },
      // The skills known and affordable now.
      skills: {
        args: [],
        value: "filter(keys(data.skills), k => level >= (data.skills[k].level == null ? 1 : data.skills[k].level) && sp >= data.skills[k].cost)",
      },
    },
    procedures: {
      // Says what somebody has to say now, and does what comes of it.
      talk: {
        args: ["name"],
        do: [
          { let: { p: "data.people[name]" } },
          { let: { t: "first(filter(p.talk, t => open(t)))" } },
          {
            if: {
              when: "t != null",
              then: [
                {
                  each: {
                    in: "t.lines",
                    as: "l",
                    do: [
                      { say: { who: "{name}", text: "{l.text}", yomi: "{l.yomi}", portrait: { sheet: "{p.sheet}", frame: "p.frame == null ? 0 : p.frame" } } },
                    ],
                  },
                },
                { if: { when: "t.flag != null && !contains(flags, t.flag)", then: [{ set: { flags: "concat(flags, [t.flag])" } }] } },
                { if: { when: "t.gold != null", then: [{ set: { gold: "gold + t.gold" } }, { sound: "coin" }, { say: "You received {t.gold} gold." }] } },
                { if: { when: "t.item != null", then: [{ call: { name: "take", with: { item: "t.item" } } }] } },
                { if: { when: "t.heal == true", then: [{ set: { hp: "maxHp" } }, { sound: "heal" }, { say: "You are whole again." }] } },
                {
                  if: {
                    when: "t.shop != null",
                    then: [
                      {
                        ask: {
                          who: "{name}",
                          text: "You have {gold} gold.",
                          portrait: { sheet: "{p.sheet}", frame: "p.frame == null ? 0 : p.frame" },
                          choices: {
                            in: "concat(t.shop, [''])",
                            as: "i",
                            label: "{i == '' ? 'Nothing today' : data.items[i].name + ' — ' + data.items[i].price + ' gold'}",
                            emit: "shop.buy",
                            with: { item: "i" },
                          },
                        },
                      },
                    ],
                  },
                },
                { if: { when: "t.end != null", then: [{ set: { ending: "t.end" } }] } },
              ],
            },
          },
        ],
      },
      // Puts something in the bag; what is worn (`atk`, `def`) counts from now.
      take: {
        args: ["item"],
        do: [
          { let: { i: "data.items[item]" } },
          { set: { items: "concat(items, [item])", atk: "atk + (i.atk == null ? 0 : i.atk)", def: "def + (i.def == null ? 0 : i.def)" } },
          { sound: "coin" },
          {
            say: "You received the {i.name}.{i.atk != null ? ' Attack rises by ' + i.atk + '.' : ''}{i.def != null ? ' Defence rises by ' + i.def + '.' : ''}",
          },
        ],
      },
      // Uses the first remedy in the bag.
      mend: {
        args: [],
        do: [
          { let: { item: "first(remedies())" } },
          { set: { hp: "min(maxHp, hp + data.items[item].heal)", items: "removeAt(items, indexOf(items, item))" } },
          { sound: "heal" },
          { say: "You use the {data.items[item].name}. HP is now {hp}." },
        ],
      },
      // Begins a fight: the place is remembered, and the fight is on a map of its own (`arena`).
      fight: {
        args: ["name", "flag"],
        do: [
          { let: { h: "first(entities('hero'))" } },
          {
            set: {
              foe: "name",
              foeHp: "data.foes[name].hp",
              won: "flag",
              fighting: "1",
              guard: "0",
              turn: "0",
              omen: "0",
              raged: "0",
              venom: "0",
              backMap: "here",
              backX: "h.pos.x",
              backY: "h.pos.y",
            },
          },
          { travel: { to: "'arena'", at: "cell(7, 9)" } },
          { update: { entity: "'hero'", set: { hidden: "true" } } },
          { update: { entity: "'card'", set: { frame: "data.foes[name].frame" } } },
          { sound: "foe" },
          { say: "A {name} bars the way!" },
          { emit: "battle.menu" },
        ],
      },
      // Ends it: back to where it began.
      leave: {
        args: [],
        do: [{ set: { fighting: "0" } }, { travel: { to: "backMap", at: "cell(backX, backY)" } }, { update: { entity: "'hero'", set: { hidden: "false" } } }],
      },
    },
    archetypes: {
      grass: { view: { shape: "square", color: "#5f9f52", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 0 } } },
      path: { view: { shape: "square", color: "#c9b27c", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 1 } } },
      tree: { components: { solid: true }, view: { shape: "square", color: "#2f6b34", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 2 } } },
      water: { components: { solid: true }, view: { shape: "square", color: "#3d7fc4", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 3 } } },
      wall: { components: { solid: true }, view: { shape: "square", color: "#565c7d", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 4 } } },
      ground: { view: { shape: "square", color: "#a9b86f", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 5 } } },
      // Ground with `land` is where something may be met: the name of an entry of `data.lands`.
      moor: { components: { land: "moor" }, view: { shape: "square", color: "#4c8a4a", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 6 } } },
      cave: { components: { land: "cave" }, view: { shape: "square", color: "#6b6258", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 7 } } },
      rock: { components: { solid: true }, view: { shape: "square", color: "#3a3348", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 8 } } },
      bridge: { view: { shape: "square", color: "#a07848", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 9 } } },
      dark: { view: { shape: "square", color: "#0d0f16", size: 1, layer: 0, sprite: { sheet: "tiles", frames: 10 } } },
      // A way to another map: stepping on it goes to `to`, at cell (`tx`, `ty`).
      door: { components: { to: "", tx: 0, ty: 0 }, view: { shape: "rounded", color: "#5a3a1a", size: 1, layer: 1, sprite: { sheet: "things", frames: 0 } } },
      // Walked into, it gives `gold` and `item` (the name of an entry of `data.items`, or '').
      chest: {
        components: { solid: true, gold: 0, item: "" },
        view: { shape: "rounded", color: "#e0af68", size: 1, layer: 2, sprite: { sheet: "things", frames: 1 } },
      },
      // Opens for whoever carries the item `needs`; `says` is read by anybody else.
      gate: {
        components: { solid: true, needs: "key", says: "It is locked." },
        view: { shape: "rounded", color: "#3a3348", size: 1, layer: 2, sprite: { sheet: "things", frames: 2 } },
      },
      // Stepped on, it heals.
      spring: { view: { shape: "ring", color: "#7dcfff", size: 1, layer: 1, sprite: { sheet: "things", frames: 3 } } },
      // Somebody to talk to: `name` is an entry of `data.people`, `look` their picture in the sheet `folk`.
      person: {
        components: { solid: true, name: "", look: 0 },
        view: { shape: "circle", color: "#ff9e64", size: 1.5, layer: 2, sprite: { sheet: "folk", by: "look", frames: { 0: 0, 1: 1, 2: 2, 3: 3 } } },
      },
      // Somebody who must be fought: `name` is an entry of `data.foes` (and of `data.people`, for what they say first);
      // beaten, they are gone and the player has `flag`.
      boss: {
        components: { solid: true, name: "", flag: "" },
        view: { shape: "diamond", color: "#3b1d3f", size: 1.2, layer: 3, sprite: { sheet: "things", frames: 4 } },
      },
      hero: {
        components: { solid: true, travels: true, hidden: false, facing: "down" },
        view: {
          shape: "circle",
          color: "#2f5fd0",
          size: 1.5,
          layer: 4,
          opacity: "it.hidden ? 0 : 1",
          // Walking: the row of the way faced, its four steps played while the hero moves, the first at rest.
          sprite: {
            sheet: "hero",
            by: "facing",
            frames: { down: [0, 1, 2, 3], left: [4, 5, 6, 7], right: [8, 9, 10, 11], up: [12, 13, 14, 15] },
            fps: 8,
            animate: "moving",
          },
        },
      },
      // The picture of what is fought, on the map `arena`.
      card: {
        components: { cells: { w: 5, h: 5 }, frame: 0 },
        view: { shape: "rounded", color: "#2b2f4a", size: 1, layer: 2, fade: 0.2, sprite: { sheet: "foes", by: "frame", frames: { 0: 0, 1: 1, 2: 2, 3: 3 } } },
      },
    },
    legend: { ".": "grass", ",": "path", T: "tree", "~": "water", "#": "wall", _: "ground", w: "moor", ":": "cave", "%": "rock", "=": "bridge", x: "dark" },
    rules: [
      { on: "start", do: [{ set: { here: "data.home.map" } }] },
      { on: "map.entered", do: [{ set: { here: "event.map" } }] },
      { on: "input.restart", do: [{ restart: true }] },
      {
        on: "input.move",
        when: "fighting == 0",
        do: [{ update: { entity: "'hero'", set: { facing: "event.dir" } } }, { "grid.step": { entity: "'hero'", dir: "event.dir" } }],
      },
      // A step: a way to another map, a spring, or something met.
      {
        on: "grid.moved",
        when: "fighting == 0",
        let: { door: "first(at(event.to, 'door'))", land: "first(filter(at(event.to), it.land != null))" },
        do: [
          {
            if: {
              when: "door != null",
              then: [{ sound: "door" }, { travel: { to: "door.to", at: "cell(door.tx, door.ty)" } }],
              else: [
                {
                  if: {
                    when: "size(at(event.to, 'spring')) > 0 && hp < maxHp",
                    then: [{ set: { hp: "maxHp" } }, { sound: "heal" }, { say: "The spring closes your wounds. You are whole again." }],
                    else: [
                      {
                        if: {
                          when: "land != null && random(100) < data.lands[land.land].danger",
                          then: [{ call: { name: "fight", with: { name: "pick(data.lands[land.land].foes)", flag: "''" } } }],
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
      // Walking into something.
      {
        on: "grid.blocked",
        let: { b: "event.blocker" },
        when: "b != null && fighting == 0",
        do: [
          { if: { when: "is(b, 'person')", then: [{ sound: "talk" }, { call: { name: "talk", with: { name: "b.name" } } }] } },
          {
            if: {
              when: "is(b, 'chest')",
              then: [
                { if: { when: "b.gold > 0", then: [{ set: { gold: "gold + b.gold" } }, { sound: "coin" }, { say: "The chest holds {b.gold} gold." }] } },
                { if: { when: "b.item != ''", then: [{ call: { name: "take", with: { item: "b.item" } } }] } },
                { destroy: "b" },
              ],
            },
          },
          {
            if: {
              when: "is(b, 'gate')",
              then: [
                {
                  if: {
                    when: "contains(items, b.needs)",
                    then: [{ sound: "door" }, { say: "The {data.items[b.needs].name} turns. The gate grinds open." }, { destroy: "b" }],
                    else: [{ say: "{b.says}" }],
                  },
                },
              ],
            },
          },
          {
            if: {
              when: "is(b, 'boss')",
              then: [
                { if: { when: "data.people[b.name] != null", then: [{ call: { name: "talk", with: { name: "b.name" } } }] } },
                { call: { name: "fight", with: { name: "b.name", flag: "b.flag" } } },
              ],
            },
          },
        ],
      },
      {
        on: "input.button",
        when: "event.name == 'heal' && fighting == 0",
        do: [
          {
            if: {
              when: "length(remedies()) > 0 && hp < maxHp",
              then: [{ call: "mend" }],
              else: [{ say: "{length(remedies()) > 0 ? 'You are not hurt.' : 'You have nothing to heal with.'}" }],
            },
          },
        ],
      },
      // The shop: one thing bought at a time.
      {
        on: "shop.buy",
        when: "event.item != ''",
        let: { i: "data.items[event.item]" },
        do: [
          {
            if: {
              when: "i.heal == null && contains(items, event.item)",
              then: [{ say: "You already have the {i.name}." }],
              else: [
                {
                  if: {
                    when: "gold < i.price",
                    then: [{ say: "That takes {i.price} gold. You have {gold}." }],
                    else: [{ set: { gold: "gold - i.price" } }, { call: { name: "take", with: { item: "event.item" } } }],
                  },
                },
              ],
            },
          },
        ],
      },
      // The fight, a turn at a time.
      // A fight, a turn at a time: what the player does, then what the foe does.
      {
        on: "battle.menu",
        do: [
          {
            ask: {
              text: "{foe}: {foeHp} HP.   You: {hp} / {maxHp} HP, {sp} SP.{omen == 1 ? '   It is about to strike hard!' : ''}",
              choices: {
                in: "concat(['fight', 'guard'], length(skills()) > 0 ? ['skill'] : [], length(remedies()) > 0 ? ['mend'] : [], ['run'])",
                as: "c",
                label:
                  "{c == 'fight' ? 'Fight' : c == 'guard' ? 'Guard' : c == 'skill' ? 'Skill' : c == 'run' ? 'Run' : data.items[first(remedies())].name + ' (' + length(remedies()) + ')'}",
                emit: "battle.chose",
                with: { what: "c" },
              },
            },
          },
        ],
      },
      {
        on: "battle.chose",
        let: { d: "max(1, atk + random(3) - data.foes[foe].def)", away: "random(3)" },
        do: [
          {
            if: {
              when: "event.what == 'fight'",
              then: [
                { set: { foeHp: "max(0, foeHp - d)", sp: "min(data.growth.sp, sp + 1)" } },
                { sound: "hit" },
                { shake: 0.3 },
                { say: "You strike the {foe} for {d}." },
                { if: { when: "foeHp == 0", then: [{ emit: "battle.won" }], else: [{ emit: "battle.foe" }] } },
              ],
            },
          },
          // Guarding halves the blow that comes and gathers spirit for a skill.
          {
            if: {
              when: "event.what == 'guard'",
              then: [{ set: { guard: "1", sp: "min(data.growth.sp, sp + 2)" } }, { say: "You brace yourself." }, { emit: "battle.foe" }],
            },
          },
          {
            if: {
              when: "event.what == 'skill'",
              then: [
                {
                  ask: {
                    text: "Which skill? You have {sp} SP.",
                    choices: {
                      in: "concat(skills(), ['back'])",
                      as: "k",
                      label: "{k == 'back' ? 'Back' : data.skills[k].name + ' (' + data.skills[k].cost + ' SP)'}",
                      emit: "battle.cast",
                      with: { skill: "k" },
                    },
                  },
                },
              ],
            },
          },
          { if: { when: "event.what == 'mend'", then: [{ call: "mend" }, { set: { venom: "0" } }, { emit: "battle.foe" }] } },
          {
            if: {
              when: "event.what == 'run'",
              then: [
                {
                  if: {
                    when: "data.foes[foe].boss != true && away > 0",
                    then: [{ say: "You slip away." }, { call: "leave" }],
                    else: [{ say: "{data.foes[foe].boss == true ? 'There is no running from this.' : 'You cannot get past it!'}" }, { emit: "battle.foe" }],
                  },
                },
              ],
            },
          },
        ],
      },
      // A skill: spirit is spent; it heals, or strikes `times` as hard, or past the foe's defence (`pierce`).
      {
        on: "battle.cast",
        do: [
          {
            if: {
              when: "event.skill == 'back'",
              then: [{ emit: "battle.menu" }],
              else: [
                { let: { k: "data.skills[event.skill]" } },
                { set: { sp: "sp - k.cost" } },
                {
                  if: {
                    when: "k.heal != null",
                    then: [
                      { set: { hp: "min(maxHp, hp + k.heal)", venom: "0" } },
                      { sound: "heal" },
                      { say: "{k.name}! HP is now {hp}." },
                      { emit: "battle.foe" },
                    ],
                    else: [
                      { let: { d: "max(1, atk * (k.times == null ? 1 : k.times) + random(3) - (k.pierce == true ? 0 : data.foes[foe].def))" } },
                      { set: { foeHp: "max(0, foeHp - d)" } },
                      { sound: "hit" },
                      { shake: 0.6 },
                      { say: "{k.name}! The {foe} takes {d}." },
                      { if: { when: "foeHp == 0", then: [{ emit: "battle.won" }], else: [{ emit: "battle.foe" }] } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
      // The foe's turn. One that is hurt may rage (`rage`); one with `heavy` gathers itself a turn, then strikes
      // `times` as hard — the turn to guard; one with `venom` may poison, which burns every turn until mended.
      {
        on: "battle.foe",
        let: { f: "data.foes[foe]" },
        do: [
          { set: { turn: "turn + 1" } },
          {
            if: {
              when: "f.rage != null && raged == 0 && foeHp * 2 <= f.hp",
              then: [{ set: { raged: "1" } }, { sound: "foe" }, { say: "{f.rage.says}" }],
            },
          },
          { let: { power: "f.atk + (raged == 1 ? f.rage.atk : 0)" } },
          {
            if: {
              when: "omen == 0 && f.heavy != null && turn % f.heavy.every == 0",
              then: [{ set: { omen: "1" } }, { sound: "foe" }, { say: "{f.heavy.says}" }],
              else: [
                { let: { blow: "max(1, power * (omen == 1 ? f.heavy.times : 1) + random(3) - def)" } },
                { let: { d: "guard == 1 ? ceil(blow / 2) : blow", bites: "f.venom != null && venom == 0 && guard == 0 && omen == 0 && random(3) == 0" } },
                { set: { hp: "max(0, hp - d)" } },
                { sound: "hurt" },
                { shake: 0.6 },
                {
                  say: "{omen == 1 ? 'The ' + foe + ' strikes with all its might: ' + d + '!' : 'The ' + foe + ' hits you for ' + d + '.'}{guard == 1 ? ' Your guard takes half of it.' : ''}",
                },
                { set: { omen: "0" } },
                { if: { when: "bites && hp > 0", then: [{ set: { venom: "f.venom" } }, { say: "Venom is in the wound!" }] } },
              ],
            },
          },
          {
            if: {
              when: "venom > 0 && hp > 0",
              then: [{ set: { hp: "max(0, hp - venom)" } }, { say: "The venom burns for {venom}." }],
            },
          },
          { set: { guard: "0" } },
          {
            if: {
              when: "hp == 0",
              then: [
                // Fallen: home again, mended, with half the gold.
                { set: { fighting: "0", hp: "maxHp", gold: "floor(gold / 2)", won: "''", sp: "0", venom: "0" } },
                { travel: { to: "data.home.map", at: "cell(data.home.x, data.home.y)" } },
                { update: { entity: "'hero'", set: { hidden: "false" } } },
                { say: "Your strength gives out… You wake at home, with half your gold gone." },
              ],
              else: [{ emit: "battle.menu" }],
            },
          },
        ],
      },
      {
        on: "battle.won",
        let: { f: "data.foes[foe]" },
        do: [
          { set: { exp: "exp + f.exp", gold: "gold + f.gold", venom: "0" } },
          { sound: "win" },
          { say: "The {foe} is beaten. You gain {f.exp} experience and {f.gold} gold." },
          { call: "leave" },
          { if: { when: "won != ''", then: [{ destroy: "filter(entities('boss'), it.flag == won)" }, { set: { flags: "concat(flags, [won])", won: "''" } }] } },
          // A level gained: a little of everything, and one thing the player chooses.
          {
            if: {
              when: "exp >= level * level * data.growth.exp",
              then: [
                {
                  set: {
                    level: "level + 1",
                    maxHp: "maxHp + data.growth.hp",
                    hp: "hp + data.growth.hp",
                    atk: "atk + data.growth.atk",
                    def: "def + data.growth.def",
                  },
                },
                { sound: "heal" },
                {
                  ask: {
                    text: "You reach level {level}. What grows most?",
                    choices: { in: "data.growth.choose", as: "g", label: "{g.name}", emit: "hero.grew", with: { name: "g.name" } },
                  },
                },
              ],
            },
          },
        ],
      },
      {
        on: "hero.grew",
        let: { g: "first(filter(data.growth.choose, c => c.name == event.name))" },
        do: [
          {
            set: {
              atk: "atk + (g.atk == null ? 0 : g.atk)",
              def: "def + (g.def == null ? 0 : g.def)",
              maxHp: "maxHp + (g.hp == null ? 0 : g.hp)",
              hp: "g.hp == null ? hp : maxHp + g.hp",
            },
          },
          {
            each: {
              in: "filter(keys(data.skills), k => data.skills[k].level == level)",
              as: "k",
              do: [{ say: "You learn {data.skills[k].name}." }],
            },
          },
        ],
      },
    ],
    outcomes: [{ result: "end", when: "ending != ''", message: "{data.endings[ending]}" }],
    hud: [
      { label: "HP", value: "hp + ' / ' + maxHp", place: "top-left", size: "large", color: "#f7768e" },
      { label: "SP", value: "sp + ' / ' + data.growth.sp", place: "top-left", size: "small", color: "#7dcfff" },
      { label: "Lv", value: "level", place: "top-left", size: "small" },
      { label: "Gold", value: "gold", place: "top-right", size: "medium", color: "#e0af68" },
    ],
    music: "fighting == 1 ? (data.foes[foe].music == null ? 'fray' : data.foes[foe].music) : data.maps[here].music",
    sounds: {
      talk: { tone: { freq: 520, ms: 40, wave: "square" } },
      door: { tone: { freq: 200, ms: 160, wave: "triangle", slideTo: 320 } },
      foe: { tone: { freq: 300, ms: 220, wave: "sawtooth", slideTo: 110 } },
      hit: { tone: { freq: 180, ms: 70, wave: "square" } },
      hurt: { tone: { freq: 110, ms: 120, wave: "sawtooth" } },
      win: { tone: { freq: 520, ms: 260, wave: "triangle", slideTo: 1040 } },
      heal: { tone: { freq: 440, ms: 260, wave: "sine", slideTo: 880 } },
      coin: { tone: { freq: 900, ms: 90, wave: "triangle", slideTo: 1350 } },
      town: {
        jingle: {
          format: "jinglescript/1",
          tempo: 96,
          length: { beats: 16 },
          master: { reverb: "room", fadeOut: 0 },
          tracks: [
            {
              instrument: "musicbox",
              notes: [
                { at: 0, pitch: "G4" },
                { at: 1, pitch: "B4" },
                { at: 2, pitch: "D5", len: 2 },
                { at: 4, pitch: "E5" },
                { at: 5, pitch: "D5" },
                { at: 6, pitch: "B4", len: 2 },
                { at: 8, pitch: "C5" },
                { at: 9, pitch: "E5" },
                { at: 10, pitch: "G5", len: 2 },
                { at: 12, pitch: "F#5" },
                { at: 13, pitch: "D5" },
                { at: 14, pitch: "G4", len: 2 },
              ],
            },
          ],
        },
        gain: 0.2,
      },
      field: {
        jingle: {
          format: "jinglescript/1",
          tempo: 104,
          length: { beats: 16 },
          master: { reverb: "room", fadeOut: 0 },
          tracks: [
            {
              instrument: "vibraphone",
              notes: [
                { at: 0, pitch: "D4" },
                { at: 1, pitch: "F#4" },
                { at: 2, pitch: "A4" },
                { at: 3, pitch: "D5" },
                { at: 4, pitch: "B4", len: 2 },
                { at: 6, pitch: "A4", len: 2 },
                { at: 8, pitch: "G4" },
                { at: 9, pitch: "B4" },
                { at: 10, pitch: "D5" },
                { at: 11, pitch: "G5" },
                { at: 12, pitch: "F#5", len: 2 },
                { at: 14, pitch: "A4", len: 2 },
              ],
            },
          ],
        },
        gain: 0.2,
      },
      deep: {
        jingle: {
          format: "jinglescript/1",
          tempo: 60,
          length: { beats: 8 },
          master: { reverb: "room", fadeOut: 0 },
          tracks: [
            {
              instrument: "organ",
              gain: -9,
              notes: [
                { at: 0, pitch: "C2", len: 4 },
                { at: 4, pitch: "Eb2", len: 2 },
                { at: 6, pitch: "D2", len: 2 },
              ],
            },
            {
              instrument: "vibraphone",
              gain: -6,
              notes: [
                { at: 1, pitch: "G4" },
                { at: 3, pitch: "Eb4" },
                { at: 5, pitch: "F4" },
                { at: 7, pitch: "D4" },
              ],
            },
          ],
        },
        gain: 0.2,
      },
      fray: {
        jingle: {
          format: "jinglescript/1",
          tempo: 150,
          length: { beats: 16 },
          master: { reverb: "room", fadeOut: 0 },
          tracks: [
            {
              instrument: "trumpet",
              gain: -3,
              notes: [
                { at: 0, pitch: "A3" },
                { at: 1, pitch: "C4", len: 0.5 },
                { at: 1.5, pitch: "E4", len: 0.5 },
                { at: 2, pitch: "A4" },
                { at: 3, pitch: "E4" },
                { at: 4, pitch: "F4" },
                { at: 5, pitch: "A4", len: 0.5 },
                { at: 5.5, pitch: "C5", len: 0.5 },
                { at: 6, pitch: "B4" },
                { at: 7, pitch: "G#4" },
                { at: 8, pitch: "A4" },
                { at: 9, pitch: "E4" },
                { at: 10, pitch: "C4" },
                { at: 11, pitch: "E4" },
                { at: 12, pitch: "D4" },
                { at: 13, pitch: "F4" },
                { at: 14, pitch: "E4", len: 2 },
              ],
            },
          ],
        },
        gain: 0.2,
      },
      battle: {
        jingle: {
          format: "jinglescript/1",
          tempo: 132,
          length: { beats: 16 },
          master: { reverb: "room", fadeOut: 0 },
          tracks: [
            {
              instrument: "organ",
              gain: -6,
              notes: [
                { at: 0, pitch: "D2", len: 4 },
                { at: 4, pitch: "Bb2", len: 4 },
                { at: 8, pitch: "G2", len: 4 },
                { at: 12, pitch: "A2", len: 4 },
              ],
            },
            {
              instrument: "trumpet",
              gain: -3,
              notes: [
                { at: 0, pitch: "D4" },
                { at: 1, pitch: "F4" },
                { at: 2, pitch: "A4", len: 2 },
                { at: 4, pitch: "Bb4" },
                { at: 5, pitch: "A4" },
                { at: 6, pitch: "F4", len: 2 },
                { at: 8, pitch: "G4" },
                { at: 9, pitch: "Bb4" },
                { at: 10, pitch: "D5", len: 2 },
                { at: 12, pitch: "C#5" },
                { at: 13, pitch: "A4" },
                { at: 14, pitch: "E4", len: 2 },
              ],
            },
          ],
        },
        gain: 0.2,
      },
    },
    voices: { Odda: "elder", Fenn: "detective", Pip: "boy", "Moth King": "villain" },
    theme: {
      background: "#16161e",
      board: "#16161e",
      cell: "#16161e",
      font: "serif",
      letters: 50,
      accent: "#e0af68",
      readout: "plate",
      buttonShape: "square",
      button: "#2b2f4a",
    },
  },
  levels: [
    {
      format: "mulmogamescript-level/0",
      game: "the-quiet-mill",
      title: "The Quiet Mill",
      author: "MulmoGames",
      start: "village",
      maps: {
        village: {
          map: [
            "################",
            "#______________#",
            "#_##______##___#",
            "#_##______##___#",
            "#______________#",
            "#______________#",
            "#______________#",
            "#__________TT__#",
            "#______,_______#",
            "#______,_______#",
            "#######,########",
          ],
          things: [
            { type: "hero", at: [7, 6] },
            { type: "person", at: [4, 4], with: { name: "Odda", look: 0 } },
            { type: "person", at: [11, 4], with: { name: "Fenn", look: 1 } },
            { type: "person", at: [3, 7], with: { name: "Pip", look: 2 } },
            { type: "spring", at: [13, 5] },
            { type: "door", at: [7, 10], with: { to: "moor", tx: 3, ty: 1 } },
          ],
        },
        moor: {
          map: [
            "TTT,TTTTTTTTTTTTTTTT",
            "T..,..wwww.....~~..T",
            "T..,..wwww.....~~..T",
            "T..,,,,,,,,,,,,==,,T",
            "T.....wwww.....~~.,T",
            "T..www.....www.~~.,T",
            "T..www.....www.~~.,T",
            "T..........www.~~.,T",
            "T.TT...........~~.,T",
            "T.TT.....ww....~~.,T",
            "T........ww....~~.,T",
            "TTTTTTTTTTTTTTTTTT,T",
          ],
          things: [
            { type: "door", at: [3, 0], with: { to: "village", tx: 7, ty: 9 } },
            { type: "door", at: [18, 11], with: { to: "cave", tx: 1, ty: 2 } },
            { type: "chest", at: [1, 10], with: { gold: 12, item: "herb" } },
          ],
        },
        cave: {
          map: [
            "%%%%%%%%%%%%%%",
            "%:::::%::::::%",
            "%:%%%:%:%%%%:%",
            "%:%:::::%::::%",
            "%:%:%%%%%:%%%%",
            "%:::%::::::::%",
            "%%%:%:%%%%%%:%",
            "%:::::%::::::%",
            "%:%%%%%::%%::%",
            "%%%%%%%%%%%%%%",
          ],
          things: [
            { type: "door", at: [1, 1], with: { to: "moor", tx: 18, ty: 10 } },
            { type: "chest", at: [3, 3], with: { gold: 30, item: "" } },
            { type: "gate", at: [12, 6], with: { needs: "key", says: "An iron gate. It is locked." } },
            { type: "boss", at: [9, 7], with: { name: "Moth King", flag: "spark" } },
            { type: "chest", at: [7, 8], with: { gold: 0, item: "herb" } },
            // Somebody in the way who is no boss: seen from afar, fought when the player chooses to (it can be run from),
            // gone once beaten — here, before a chest.
            { type: "boss", at: [4, 3], with: { name: "Reed Biter", flag: "warden" } },
          ],
        },
        // Where every fight is: the size of what the camera shows, with the picture of what is fought.
        arena: {
          map: Array.from({ length: 11 }, () => "x".repeat(15)),
          things: [{ type: "card", at: [5, 0] }],
        },
      },
    },
  ],
};
