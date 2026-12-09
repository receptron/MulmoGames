// The shape of a game document (mulmogamescript/0) and of a level document (mulmogamescript-level/0).
import { z } from "zod";
import { actionList, eventName, expr, template } from "./registry.ts";
import { RAW_VOICE, VOICE_PRESETS } from "./voice.ts";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour is written #rrggbb");
const json: z.ZodType<unknown> = z.lazy(() => z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(json), z.record(z.string(), json)]));
const direction = z.enum(["up", "down", "left", "right"]);

export const SHAPES = ["square", "rounded", "circle", "diamond", "ring", "ladder", "bar", "box", "sphere", "cylinder", "cone"] as const;
/** The shapes with a height: they stand on the ground and are lit, where the others lie flat on it. */
export const SOLIDS: readonly string[] = ["box", "sphere", "cylinder", "cone"];
const shape = z.enum(SHAPES);
/** A fixed colour, or one chosen by a component's value: { "by": "color", "map": { "red": "#e5484d" } }. */
const color = z.union([hex, z.object({ by: z.string(), map: z.record(z.string(), hex), default: hex.optional() }).strict()]);
const size = z.number().min(0.05).max(1.5);
/** How far a solid shape reaches up, or across where that differs from `size`: in cells. */
const reach = z.number().min(0.02).max(8);
/**
 * A picture laid on a shape instead of its colour: one cell of a sheet, drawn once across each face of a solid shape
 * (and across a `square`), or `repeat` times across and up — bricks on a wall, planks on a floor. The colour stays as
 * what shows until the sheet has loaded. An entity of several cells repeats it for each cell.
 */
const texture = z
  .object({
    sheet: z.string(),
    frame: z.number().int().min(0),
    repeat: z.tuple([z.number().min(0.1).max(64), z.number().min(0.1).max(64)]).optional(),
  })
  .strict();
const inner = z.object({ shape, color, size: size.optional(), width: reach.optional(), height: reach.optional(), texture: texture.optional() }).strict();

const triple = z.tuple([z.number().min(-16).max(16), z.number().min(-16).max(16), z.number().min(-16).max(16)]);
const axis = z.enum(["x", "y", "z"]);
/** Whether a part moves all the time, or only while its entity is going somewhere (legs, wheels). */
const moves = z.enum(["always", "moving"]);
const turn = z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)]);
const swing = z
  .object({
    axis,
    degrees: z.number().min(-180).max(180),
    seconds: z.number().min(0.05).max(60),
    phase: z.number().min(0).max(1).optional(),
    when: moves.optional(),
  })
  .strict();
const spin = z
  .object({ axis, seconds: z.number().min(-60).max(60), when: moves.optional() })
  .strict()
  .refine((turning) => Math.abs(turning.seconds) >= 0.05, { message: "'spin.seconds' is at least 0.05 either way" });
const oneMotion = { message: "a part takes 'swing' or 'spin', not both" };
/**
 * One solid part of a model: a shape, placed and sized in the space it is in — the model's own, or its group's. There
 * x is forward (the way the entity's `angle` points), y is to its left, z is up, all in cells, and `at` is the middle
 * of the part. A cylinder and a cone stand along z until `turn` (degrees about x, then y, then z) lays them down: a
 * wheel is a cylinder turned 90 about x. `color` is a colour, or 'tint' for the colour of the view that shows the
 * model — one model, cars of several paints. `glow: true` shows the colour (or the picture) as it is, whatever light
 * falls on it and however dark the place: an eye, a lamp, the flash of a shot. `when` is a condition on the entity shown
 * (`it`) and the state: the part is there only while it holds — the flash while the gun fires, a door's leaf while shut
 * — so one model serves every state of a thing. On a group it is the whole group.
 * `swing` rocks the part to and fro about `pivot` (a place in the same space; left out, the part's middle): `degrees`
 * each way, once every `seconds`, `phase` (0 to 1) setting it against the others — the two legs of a walker half a
 * swing apart. `spin` turns it round and round, once every `seconds`. Both are the renderer's own clock, like the
 * frames of a sprite: nothing of them is in the state.
 */
const solidPart = z
  .object({
    shape: z.enum(["box", "sphere", "cylinder", "cone"]),
    at: triple,
    size: z.tuple([z.number().min(0.002).max(16), z.number().min(0.002).max(16), z.number().min(0.002).max(16)]),
    color: z.union([hex, z.literal("tint")]),
    texture: texture.optional(),
    glow: z.literal(true).optional(),
    when: expr.optional(),
    turn: turn.optional(),
    pivot: triple.optional(),
    swing: swing.optional(),
    spin: spin.optional(),
  })
  .strict()
  .refine((part) => !(part.swing && part.spin), oneMotion);
export type SolidPart = z.infer<typeof solidPart>;
/**
 * Several parts that belong together and move as one: `{ parts: [...] }` in place of a part. The parts inside are
 * placed in the group's own space, which sits at `at` in the space around it (left out, where that space is) and is
 * turned by `turn`. `swing` and `spin` move the whole group about `pivot` (in the space around it; left out, the
 * group's `at`), and each part inside may still move by itself: an arm that swings from the shoulder, and on it a hand
 * that turns. Groups may lie in groups, four deep.
 */
export type PartGroup = {
  parts: ModelPart[];
  at?: [number, number, number] | undefined;
  turn?: [number, number, number] | undefined;
  pivot?: [number, number, number] | undefined;
  swing?: z.infer<typeof swing> | undefined;
  spin?: z.infer<typeof spin> | undefined;
  when?: string | undefined;
};
export type ModelPart = SolidPart | PartGroup;
const partGroup: z.ZodType<PartGroup> = z.lazy(() =>
  z
    .object({
      parts: z.array(modelPart).min(1).max(64),
      when: expr.optional(),
      at: triple.optional(),
      turn: turn.optional(),
      pivot: triple.optional(),
      swing: swing.optional(),
      spin: spin.optional(),
    })
    .strict()
    .refine((group) => !(group.swing && group.spin), oneMotion),
);
const modelPart: z.ZodType<ModelPart> = z.union([solidPart, partGroup]);
/** A thing built of solid parts, drawn in place of an entity's shape under a camera that sees depth (`camera.tilt`, `camera.chase`). */
const model = z.object({ parts: z.array(modelPart).min(1).max(64) }).strict();
/**
 * Words or a number drawn on the entity: `value` is worked out for it (`it`) every time the state
 * changes — "it.value", "it.hp + '/' + it.max". Nothing is drawn for null or ''. `size` is the
 * height of the letters as a fraction of a cell (default 0.45).
 */
export const viewText = z.preprocess(
  // The expression alone — "text": "it.value" — is the short way to write it.
  (written) => (typeof written === "string" || typeof written === "number" ? { value: written } : written),
  z.object({ value: expr, color: hex.optional(), size: z.number().min(0.1).max(1).optional() }).strict(),
);

/**
 * A picture the script draws itself: shapes laid one over the other, in a cell 100 units wide (and as tall as the
 * cell's proportions make it), (0, 0) at its top-left corner and y down. Each shape is one of `rect`, `circle`,
 * `ellipse`, `polygon`, `line`, `path` (as SVG writes one) or `text`, with how it is painted.
 */
const at = z.number().min(-1000).max(1000);
/** A width, a height or a radius: never less than nothing (a canvas refuses a radius below zero). */
const far = z.number().min(0).max(1000);
const spot = z.tuple([at, at]);
const shades = z.array(hex).min(2).max(8);
const paint = z.union([
  hex,
  z.object({ from: spot, to: spot, colors: shades }).strict(),
  z.object({ around: spot, radius: z.number().min(0.1).max(1000), colors: shades }).strict(),
]);
const DRAWN = ["rect", "circle", "ellipse", "polygon", "line", "path", "text"] as const;
const drawn = z
  .object({
    /** [x, y, width, height]; `round` rounds its corners. */
    rect: z.tuple([at, at, far, far]).optional(),
    round: z.number().min(0).max(500).optional(),
    /** [x, y, radius] */
    circle: z.tuple([at, at, far]).optional(),
    /** [x, y, radius across, radius down] */
    ellipse: z.tuple([at, at, far, far]).optional(),
    /** [x, y, x, y, …]: closed and filled. */
    polygon: z.array(at).min(6).max(256).optional(),
    /** [x, y, x, y, …]: a line through them, never filled. */
    line: z.array(at).min(4).max(256).optional(),
    /** An SVG path's `d`: M L H V C S Q T A Z and numbers. */
    path: z
      .string()
      .max(2000)
      .regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE\s.,+-]*$/, "a path is SVG path data: the letters M L H V C S Q T A Z and numbers")
      .optional(),
    /** Words (or an emoji) with their middle `at` a point; `size` is their height in the same units. */
    text: z.string().min(1).max(64).optional(),
    at: spot.optional(),
    size: z.number().min(1).max(200).optional(),
    bold: z.boolean().optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    /** What it is filled with: a colour, { from, to, colors } across it, or { around, radius, colors } from a point. */
    fill: paint.optional(),
    /** Its outline, `width` thick. */
    stroke: paint.optional(),
    width: z.number().min(0.1).max(100).optional(),
    opacity: z.number().min(0).max(1).optional(),
    /** Degrees it is turned, about its own middle or about the point `about`. */
    turn: z.number().min(-360).max(360).optional(),
    about: spot.optional(),
  })
  .strict()
  .superRefine((shape, ctx) => {
    const kinds = DRAWN.filter((kind) => shape[kind] !== undefined);
    if (kinds.length !== 1)
      ctx.addIssue({
        code: "custom",
        message: `a drawn shape is exactly one of ${DRAWN.join(", ")}${kinds.length > 1 ? ` — this one has ${kinds.join(" and ")}` : ""}`,
      });
    if (shape.text !== undefined && !shape.at) ctx.addIssue({ code: "custom", message: "a text needs `at`: [x, y], where its middle is" });
    for (const points of [shape.polygon, shape.line])
      if (points && points.length % 2 === 1) ctx.addIssue({ code: "custom", message: "points are pairs: x, y, x, y, …" });
  });
/** The most cells a drawn sheet has, the most shapes in one, and the most pixels its whole picture is across. */
export const MOST_DRAWN_CELLS = 64;
export const MOST_DRAWN_SHAPES = 200;
export const MOST_DRAWN_PIXELS = 4096;
const cellSize = z.union([z.number().int().min(1).max(1024), z.tuple([z.number().int().min(1).max(1024), z.number().int().min(1).max(1024)])]);

/** One cell of a sheet, counted from 0 along its rows; or several, shown in turn. */
const frames = z.union([z.number().int().min(0), z.array(z.number().int().min(0)).min(1).max(32)]);
/**
 * A picture from a sprite sheet, drawn in place of the shape once the sheet has loaded.
 * `frames` is one cell, a list to play in turn, or — with `by` — a set of those chosen by a
 * component's value: { "by": "facing", "frames": { "down": [0, 1], "left": [2, 3] } }.
 */
const sprite = z
  .object({
    sheet: z.string(),
    frames: z.union([frames, z.record(z.string(), frames)]),
    by: z.string().optional(),
    /** Frames a second when there are several; default 4. */
    fps: z.number().min(0.5).max(30).optional(),
    /** 'always' (default) keeps playing; 'moving' plays only while the entity moves, and rests on the first frame. */
    animate: z.enum(["always", "moving"]).optional(),
  })
  .strict();

/** A small gauge drawn over an entity, filled to value / max: health, a charge, time left. Not drawn while `when` fails. */
const gauge = z.object({ value: expr, max: expr, color: hex.optional(), back: hex.optional(), when: expr.optional() }).strict();

const view = z
  .object({
    shape,
    color,
    /**
     * How it is turned, sized and seen through — each an expression for the entity (`it`), worked out
     * whenever it is drawn, so a component or the state can drive it.
     * `angle`: turned by so many radians, clockwise as seen; a picture drawn pointing right then points
     * the way atan2(dy, dx) says. `scale`: so many times its size. `opacity`: 1 solid, 0 unseen.
     * `flipX` / `flipY`: mirrored when true.
     */
    angle: expr.optional(),
    scale: expr.optional(),
    opacity: expr.optional(),
    flipX: expr.optional(),
    flipY: expr.optional(),
    /**
     * Seconds over which what is drawn gives place to what is drawn next — another picture, another frame chosen
     * `by` a component, seen where it was unseen: the old fades away over the new (a story's place changing, a
     * face appearing). How it looks only: the state changes at once, as ever.
     */
    fade: z.number().min(0).max(2).optional(),
    bar: gauge.optional(),
    /** With a camera that looks from the side (`camera.tilt`), drawn standing up and facing the viewer instead of lying on the ground. */
    stand: z.literal(true).optional(),
    /** A picture to draw instead; the shape and colour stay as what shows without pictures. */
    sprite: sprite.optional(),
    /** A picture laid on the shape (a `square` or a solid one) in place of its colour: a wall of bricks. */
    texture: texture.optional(),
    /**
     * A model of `assets.models` to draw in place of the shape, where the camera sees depth (`camera.tilt` or
     * `camera.chase`); it is turned by `angle` and sized by `scale`. Looked at straight down, the shape is drawn.
     */
    model: z.string().optional(),
    /** Fraction of a cell, default 0.9. */
    size: size.optional(),
    /**
     * For the solid shapes (`box`, `sphere`, `cylinder`, `cone`): `height` is how far it stands up from the
     * ground, in cells (default: its `size`); `width` is how far it reaches across, where that is not its
     * `size` — a car is a box longer (`size`, the way it points) than it is wide. An `inner` shape sits on top.
     */
    width: reach.optional(),
    height: reach.optional(),
    /**
     * Draws the entity moved by a component: `by` times (dx, dy) cells, and that much nearer the
     * viewer. A tile lying on another (z: 1) is drawn a little up and to the side, and on top.
     */
    lift: z
      .object({ by: z.string(), dx: z.number().min(-1).max(1), dy: z.number().min(-1).max(1) })
      .strict()
      .optional(),
    /** Drawn above lower layers; default 1. */
    layer: z.number().int().min(0).max(9).optional(),
    /** A second, smaller shape drawn on top. */
    inner: inner.optional(),
    /** Text drawn on top of everything else of the entity, picture included. */
    text: viewText.optional(),
    /** Overrides applied while `when` holds for this entity (`it`). Later entries win. */
    states: z
      .array(
        z
          .object({
            when: expr,
            angle: expr.optional(),
            scale: expr.optional(),
            opacity: expr.optional(),
            flipX: expr.optional(),
            flipY: expr.optional(),
            shape: shape.optional(),
            color: color.optional(),
            size: size.optional(),
            width: reach.optional(),
            height: reach.optional(),
            inner: inner.optional(),
            sprite: sprite.optional(),
            texture: texture.optional(),
            model: z.string().optional(),
            text: viewText.optional(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

const archetype = z.object({ components: z.record(z.string(), json).optional(), view }).strict();

const legendEntry = z.union([z.string(), z.object({ type: z.string(), with: z.record(z.string(), json).optional() }).strict()]);

const name = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "a name is letters, digits and _, not starting with a digit");
/** A named expression: `"free": { "args": ["t"], "value": "count(at(t.pos, 'tile')) == 1" }`, used as free(x). */
const scriptFunction = z.object({ args: z.array(name).max(8).default([]), value: expr }).strict();
/** A named list of actions, run in place by `{ "call": "name" }` or `{ "call": { "name": …, "with": { arg: expr } } }`. */
const procedure = z.object({ args: z.array(name).max(8).default([]), do: actionList }).strict();

const rule = z.object({ on: z.string(), let: z.record(z.string(), expr).optional(), when: expr.optional(), do: actionList }).strict();

/**
 * Where on the picture something of the interface is put, and how large. Without `place` a read-out is in the bar above
 * the picture and a button in the bar below it; with it, it lies over the picture at that edge or corner — the score where
 * the eye already is, the button under the thumb that needs it.
 */
const place = z.enum(["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"]);
const prominence = z.enum(["small", "medium", "large"]);
/** The outline of a button: corners a little rounded, a pill, a square, or a circle (a single letter or sign reads best in one). */
const buttonShape = z.enum(["rounded", "pill", "square", "circle"]);

const controls = z
  .object({
    /** Arrow keys, WASD and swipes send input.move { dir }. */
    dpad: z.literal(true).optional(),
    /**
     * A click or tap sends input.select { cell }; `on` limits it to cells holding that archetype.
     * `hold`: keeping the pointer down on a cell, or a right click, sends input.hold { cell } instead of the select.
     * `press`: the select is sent the moment the pointer goes down, not when it is let go — for a game that judges
     * when a cell was touched (the first touch starts its clock). It leaves no room for a hold.
     */
    pointer: z
      .union([
        z.literal(true),
        z
          .object({ on: z.string().optional(), hold: z.literal(true).optional(), press: z.literal(true).optional() })
          .strict()
          .refine((pointer) => !(pointer.hold && pointer.press), { message: "a pointer takes 'hold' or 'press', not both" }),
      ])
      .optional(),
    /**
     * For a game with a clock: every tick carries where the pointer is as `event.pointer` { x, y }
     * — in the units of `pos`, so 3 is the middle of column 3 — or null when it is away.
     */
    aim: z.literal(true).optional(),
    /**
     * Looking round, for a game with a clock seen through its own eyes: every tick carries `event.look`, how far the
     * player turned since the last one — radians, clockwise as a map is seen, like a view's `angle` (0 when not at
     * all). A click on the picture gives the mouse to the game until Escape, and its movement sideways turns; a finger
     * dragged across the picture turns too. `button` names one of `buttons` that the mouse's own button holds down
     * while the game has the mouse: the trigger. `second` names the one its other (right) button holds.
     * `when` is a condition on the state: while it does not hold nobody looks round — the mouse goes back to the page,
     * `event.look` is 0, and a click or a drag on the picture is whatever `pointer`, `drag` and `drop` make of it: a
     * map to point at, a satchel to choose from.
     */
    look: z.union([z.literal(true), z.object({ button: z.string().optional(), second: z.string().optional(), when: expr.optional() }).strict()]).optional(),
    /**
     * Dragging from a cell sends input.drag { cell, dir }. With `path` it sends instead
     * input.path { cells }: every cell the pointer crossed, in order, from the one it went down on.
     */
    drag: z
      .object({ on: z.string().optional(), dirs: z.array(direction).min(1).optional(), path: z.literal(true).optional() })
      .strict()
      .optional(),
    /**
     * The keyboard as text: a letter or a digit sends input.key { key } ('a' … 'z', '0' … '9'), and
     * so do Enter and Backspace ('enter', 'backspace'). Letters then no longer steer or undo. A game
     * that wants keys on screen too draws them as entities and takes clicks on them.
     */
    typing: z.enum(["letters", "digits", "both"]).optional(),
    undo: z.literal(true).optional(),
    restart: z.literal(true).optional(),
    /** Where Undo and Restart are put over the picture, small; left out, they are in the bar below it. */
    tools: place.optional(),
    /**
     * Direction keys for several players at once, each with a name: a game with a clock gets, in every tick,
     * `event.dirs.<name>` — the direction that player holds, or null. `keys` is the set of keys on the keyboard
     * ('arrows', 'wasd' or 'ijkl'; `dpad` no longer hears a set a pad took). The shell draws each a cross of its own
     * at `place` where there are fingers, and two can be held at the same time. `color` tints the cross. With
     * `when`, the pad is there only while it holds, and steers nothing at another time.
     */
    pads: z
      .record(name, z.object({ keys: z.enum(["arrows", "wasd", "ijkl"]).optional(), place, color: hex.optional(), when: expr.optional() }).strict())
      .optional(),
    /**
     * Dropping: the pointer goes down on an entity (of `on`, when given), is dragged and let go, and that
     * sends input.drop { from, to } — both places in the units of `pos`, not whole cells (3.5 is half way
     * between columns 3 and 4). The shell draws the entity under the pointer on the way. A card carried to
     * the table; a stone pulled back and let fly.
     * `when` (an expression of the entity under the pointer, `it`) says whether it may be picked up at all.
     * `with` (an expression of it too) gives the entities that travel with it: the cards lying on the one
     * taken from a column. The shell draws them all following the pointer; the state is not touched until
     * the script answers input.drop, so a drop the script refuses puts them back where they were.
     */
    drop: z.object({ on: z.string().optional(), when: expr.optional(), with: expr.optional() }).strict().optional(),
    /**
     * Named buttons: a press sends input.button { name }. `keys` are KeyboardEvent.key values and may be left out: the shell always draws
     * a button to press.
     * `label` may hold {expressions}. With `when`, the button is there only while it holds, and a press at another
     * time does nothing. With `release`, letting go sends input.release { name } (a throw charged while held).
     * With `enabled`, the button stays where it is but is drawn dimmed and cannot be pressed while the condition does
     * not hold: something the player cannot afford yet, shown with its price rather than taken away.
     */
    buttons: z
      .record(
        z.string(),
        z
          .object({
            label: template,
            keys: z.array(z.string()).min(1).optional(),
            when: expr.optional(),
            enabled: expr.optional(),
            release: z.literal(true).optional(),
            place: place.optional(),
            size: prominence.optional(),
            /** Its own colour and outline, where they are not the theme's. */
            color: hex.optional(),
            shape: buttonShape.optional(),
            /** One player's button: it sits in the middle of that pad's cross (one a pad), and is there while the pad is. */
            pad: name.optional(),
            /** Written upside down where fingers play, for a player at the far side of a screen lying between two; at a keyboard, as usual. */
            turned: z.literal(true).optional(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

const tone = z
  .object({
    freq: z.number().min(40).max(4000),
    ms: z.number().min(10).max(2000),
    /** 'noise' is a hiss with `freq` as how bright it is: rain, wind, surf. */
    wave: z.enum(["sine", "square", "triangle", "sawtooth", "noise"]).optional(),
    slideTo: z.number().min(40).max(4000).optional(),
    /** How loud, 1 being as loud as a sound gets; default 1. */
    gain: z.number().min(0.05).max(1).optional(),
  })
  .strict();
/** One note of a tune: a tone, or a silence of `rest` milliseconds. */
const note = z.union([tone, z.object({ rest: z.number().min(10).max(4000) }).strict()]);
const loudness = z.number().min(0.05).max(2);
/**
 * A sound is one tone, or a tune of notes played one after another — or, for instruments and effects worth hearing,
 * something of JingleScript's (the `jinglescript` package, rendered in the browser, never in the simulation):
 * - `sfx`: one of its instruments or effects sounded once — `{ "sfx": "explosion", "variant": "large" }`,
 *   `{ "sfx": "marimba", "pitch": "C5" }`, `{ "sfx": "rain", "len": 6 }`. `len` is how long it sounds, in seconds
 *   (left out, two); `reverb` the room it sounds in.
 * - `jingle`: a whole JingleScript score (`format: "jinglescript/1"`): chords, several instruments, a tune to loop
 *   as `music`.
 * `gain` makes either louder or softer beside the game's other sounds. Both are checked when the game is loaded, and
 * only what is synthesized is taken: nothing is fetched to play a game.
 */
const soundSchema = z.union([
  z.object({ tone }).strict(),
  z.object({ notes: z.array(note).min(1).max(64) }).strict(),
  z
    .object({
      sfx: z.string(),
      variant: z.string().optional(),
      pitch: z.string().optional(),
      len: z.number().min(0.05).max(30).optional(),
      reverb: z.enum(["none", "room", "hall"]).optional(),
      gain: loudness.optional(),
    })
    .strict(),
  z.object({ jingle: z.record(z.string(), z.unknown()), gain: loudness.optional() }).strict(),
]);
export type Sound = z.infer<typeof soundSchema>;

const ground = z.object({ sheet: z.string(), frame: z.number().int().min(0), cells: z.number().min(0.25).max(16).optional() }).strict();
const ceiling = z.object({ height: z.number().min(0.5).max(16), color: hex.optional(), texture: texture.optional() }).strict();
const fog = z.object({ color: hex, near: z.number().min(0).max(200), far: z.number().min(1).max(600) }).strict();
/**
 * What a place looks like, where it is not what the game's `theme` says: a level's own sky, ground, roof and mist — a
 * cellar after a yard, night after day. Each is as in `theme`; `null` takes away what the theme has (no roof out of
 * doors, no mist). Only looks: a level still cannot add behaviour. In a level of several `maps` each map may have its
 * own, on top of the level's.
 */
const scene = z
  .object({
    sky: hex.optional(),
    board: hex.optional(),
    ground: ground.nullable().optional(),
    ceiling: ceiling.nullable().optional(),
    fog: fog.nullable().optional(),
  })
  .strict();
export type Scene = z.infer<typeof scene>;

/** A character's voice: one of the presets, or one of the synthesizer's own voices (or two mixed: "jm_kumo+am_onyx@0.3"). */
const voiceSchema = z.union([
  z.enum(VOICE_PRESETS),
  z
    .object({
      preset: z.enum(VOICE_PRESETS).optional(),
      kokoro: z.string().regex(RAW_VOICE, "a voice is named like 'jm_kumo', or two mixed like 'jm_kumo+am_onyx@0.3'").optional(),
      gain: z.number().min(0.1).max(2).optional(),
    })
    .strict()
    .refine((voice) => (voice.preset === undefined) !== (voice.kokoro === undefined), { message: "give either 'preset' or 'kokoro'" }),
]);
export type Voice = z.infer<typeof voiceSchema>;

export const gameSchema = z
  .object({
    $schema: z.string().optional(),
    format: z.literal("mulmogamescript/0"),
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "an id is lowercase words joined by dashes"),
    title: z.string().min(1),
    description: z.string().optional(),
    howToPlay: z.string().optional(),
    /** The kits whose actions, functions and events the game uses. The core is always there: a card table or a story may list none. */
    kits: z.array(z.enum(["grid", "platform", "physics"])),
    /**
     * Makes the game real-time: the event `tick` arrives this many times a second. With `dpad`,
     * the direction being held travels in it as `event.dir` (null when none) instead of input.move, and
     * every direction held as `event.held` (a list: two at once is a diagonal).
     */
    clock: z
      .object({ ticksPerSecond: z.number().min(1).max(60) })
      .strict()
      .optional(),
    /**
     * How the board is looked at. For maps larger than the screen: show `view` cells and keep the first
     * entity of the archetype `follow` in the middle, stopping at the map's edges; without `view` the whole
     * map shows. `zoom` is an expression of the state (1 as it is, 2 twice as near). `tilt` leans the
     * camera so many degrees from straight down, which shows the board in perspective: far things smaller,
     * and a `pos` with a `z` raised above the ground. `chase` (with `follow`) is the view of a driving game:
     * the camera stands `distance` cells behind the followed entity and `height` above the ground, and looks
     * the way `angle` points — an expression for that entity (`it`), in radians like a view's `angle`.
     * With `level: true` the camera looks level along `angle` instead of down at what it follows, which with a
     * `distance` of 0 — or a little, standing at the back of its cell — makes it the entity's own eyes: a maze
     * walked from inside. `when` (an expression of the state) chases only while it holds; otherwise the map is
     * seen from above as without `chase` — a map to look at.
     */
    camera: z
      .object({
        follow: z.string().optional(),
        view: z
          .object({ width: z.number().int().min(3).max(40), height: z.number().int().min(3).max(40) })
          .strict()
          .optional(),
        zoom: expr.optional(),
        tilt: z.number().min(0).max(75).optional(),
        chase: z
          .object({
            angle: expr,
            distance: z.number().min(0).max(20).optional(),
            height: z.number().min(0.2).max(20).optional(),
            level: z.literal(true).optional(),
            when: expr.optional(),
            /** How wide the camera sees, top to bottom, in degrees; default 62. */
            fov: z.number().min(30).max(100).optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    /**
     * Pictures the views draw from. A sheet is one image cut into equal cells, `cell` pixels
     * square or [width, height] (or `grid`: so many columns and rows); `src` is a path beside the game document. Or the script draws it: `draw` is a list of
     * cells, each a list of shapes — a picture that is data like the rest, and needs no file.
     */
    assets: z
      .object({
        sheets: z
          .record(
            z.string(),
            z.union([
              z
                .object({
                  src: z
                    .string()
                    .regex(
                      /^((?!\/)(?!.*\.\.)[\w./-]+\.(png|webp|jpg|jpeg)|asset:[A-Za-z0-9]{12})$/,
                      "a relative path to a png, webp or jpg (without '..'), or an uploaded asset reference like 'asset:AbCdEf123456'",
                    ),
                  /** How large one cell is, in the picture's pixels; or `grid` instead. */
                  cell: cellSize.optional(),
                  /**
                   * In place of `cell`: how many cells the picture is cut into, [columns, rows], whatever its size in
                   * pixels — a picture made elsewhere, whose size is not known when the game is written. [1, 1] is the
                   * whole picture.
                   */
                  grid: z.tuple([z.number().int().min(1).max(16), z.number().int().min(1).max(16)]).optional(),
                  /** Pixel art: drawn with hard pixels however large. Without it a picture is smoothed. */
                  pixelated: z.boolean().optional(),
                  /**
                   * The plain ground behind each cell's figure is made see-through: for a picture that was generated,
                   * which has no transparency — each figure on one flat colour it does not wear itself.
                   */
                  cutout: z.boolean().optional(),
                })
                .strict()
                .refine((sheet) => (sheet.cell === undefined) !== (sheet.grid === undefined), {
                  message: "a sheet says either `cell` (the pixels of one cell) or `grid` ([columns, rows] the picture is cut into), one of them",
                }),
              z
                .object({
                  /** The cells, in order: frame 0, frame 1, … Each is its shapes, the first at the back. */
                  draw: z.array(z.array(drawn).max(MOST_DRAWN_SHAPES)).min(1).max(MOST_DRAWN_CELLS),
                  cell: cellSize,
                })
                .strict()
                .superRefine((sheet, ctx) => {
                  const [w, h] = typeof sheet.cell === "number" ? [sheet.cell, sheet.cell] : sheet.cell;
                  const columns = Math.ceil(Math.sqrt(sheet.draw.length));
                  if (columns * w > MOST_DRAWN_PIXELS || Math.ceil(sheet.draw.length / columns) * h > MOST_DRAWN_PIXELS)
                    ctx.addIssue({
                      code: "custom",
                      message: `${sheet.draw.length} cells of ${w}×${h} pixels make a picture over ${MOST_DRAWN_PIXELS} pixels across: use a smaller cell, or put some cells in another sheet`,
                    });
                }),
            ]),
          )
          .default({}),
        /**
         * Things built of solid parts, by name: a view's `model` draws one in place of its shape. A model is data like
         * everything else here — boxes, spheres, cylinders and cones, each placed, sized, coloured or given a picture.
         */
        models: z.record(name, model).optional(),
      })
      .strict()
      .optional(),
    /** Read-only tables the rules can look things up in, as `data.<name>`: foes, prices, lines. */
    data: z.record(z.string(), json).optional(),
    controls,
    /**
     * Expressions and action lists with a name, so that a rule says `free(t)` or `{ "call": "deal" }`
     * instead of repeating itself. Each sees only its arguments, the state and `data`.
     */
    functions: z.record(name, scriptFunction).optional(),
    procedures: z.record(name, procedure).optional(),
    /** The game's variables and what they start as: numbers, text, true and false — and lists and records of those (a deck, a hand). */
    state: z.record(z.string(), json).default({}),
    archetypes: z.record(z.string(), archetype),
    legend: z.record(z.string().length(1), z.union([legendEntry, z.array(legendEntry)])),
    rules: z.array(rule),
    /**
     * How a play ends, checked after every input; the first that holds counts. `win` and `lose` are what they say;
     * `end` is over without either — a game played again and again for a higher score. `message` may hold {expressions}.
     */
    outcomes: z.array(z.object({ result: z.enum(["win", "lose", "end"]), when: expr, message: template }).strict()),
    /**
     * The number a play is measured by ("score"). The shell remembers the highest a player ended with on each level
     * and shows it — nothing of that is in the state.
     */
    best: expr.optional(),
    /**
     * Which way `best` is better: 'highest' (a score; the default) or 'lowest' (the moves a puzzle was solved in).
     * Where the lowest is best only a play that was won is measured: giving up early is not a short solution.
     */
    bestIs: z.enum(["highest", "lowest"]).optional(),
    /**
     * A board of the day: the same for everyone, a new one each day (the date in UTC). The game must deal from the
     * play's seed (`random: 'fresh'`); the shell offers the day's board beside the free play, dealing `level` (counted
     * from 0) from a seed made of the game's id and the date, and numbers the days from `epoch`.
     */
    daily: z
      .object({
        level: z.number().int().min(0).max(999).default(0),
        /**
         * `"each"`: the day's board is one of the game's levels, each in its turn and then again from the first — a
         * puzzle of drawn levels, which has nothing to deal. `level` is then not read, and the game need not be
         * dealt afresh.
         */
        levels: z.literal("each").optional(),
        /**
         * The day's play is held by the site, never by the page: `level` is begun with the variable `var` set to
         * one of the texts of `data[from]`, chosen in secret for the day, and the page is sent the state without it
         * until the play has ended. One play a person a day. A game played with nobody holding it (the playground
         * alone, a game somebody shared) has no board of the day, and its levels are as they are drawn.
         */
        secret: z.object({ var: name, from: name }).strict().optional(),
        epoch: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .default("2026-12-01"),
      })
      .strict()
      .optional(),
    /**
     * What a player hands on of a play that ended: one or a few lines with {expressions} of the state at the end
     * (`"{score} points, {count('pebble')} left"`). The shell offers it to copy or share, with the game's name and the
     * address of the same board — nothing is sent anywhere.
     */
    share: template.optional(),
    levelChecks: z.array(z.object({ check: expr, message: z.string() }).strict()).optional(),
    /**
     * Read-outs above the board. With `bar`, the value is also drawn as a gauge filled to value / max.
     * With `when`, the read-out is there only while it holds.
     */
    hud: z
      .array(
        z
          .object({
            label: z.string(),
            value: expr,
            bar: z.object({ max: expr, color: hex.optional() }).strict().optional(),
            when: expr.optional(),
            place: place.optional(),
            size: prominence.optional(),
            /** The colour its value is written in, where it is not the theme's. */
            color: hex.optional(),
            /** Written upside down where fingers play, for a player at the far side of a screen lying between two; at a keyboard, as usual. */
            turned: z.literal(true).optional(),
          })
          .strict(),
      )
      .optional(),
    /**
     * Lists on the screen, beside the board and not on it, so they stay put when a map scrolls: an
     * inventory, a hand, a choice of stakes. Each item is a button; pressing one sends input.pick
     * { panel, index }, which raises the item's event with what it carries. With `enabled` (an expression of
     * the item), an item for which it does not hold is still listed, dimmed, and cannot be picked.
     */
    panels: z
      .record(
        name,
        z
          .object({
            title: template.optional(),
            when: expr.optional(),
            /** Over the picture at that edge or corner, instead of in the bar below it. */
            place: place.optional(),
            /**
             * `list`: one item under another, each as wide as the panel — a shop whose entries carry a price and a few
             * words, for a thumb. Left out, the items stand side by side in a row that wraps.
             */
            layout: z.enum(["row", "list"]).optional(),
            items: z
              .object({
                in: expr,
                as: name.optional(),
                label: template,
                enabled: expr.optional(),
                emit: eventName,
                with: z.record(z.string(), expr).optional(),
              })
              .strict(),
          })
          .strict(),
      )
      .optional(),
    sounds: z.record(z.string(), soundSchema).optional(),
    /**
     * Who speaks with which voice, by the name a line gives as `who` (or as `voice`): a preset, or
     * `{ preset | kokoro, gain? }`. A line is spoken when it carries `yomi`, its words as YomiScript.
     */
    voices: z.record(z.string(), voiceSchema).optional(),
    /**
     * What plays again and again behind the game: an expression giving the name of a sound, or
     * null for silence. It is worked out from the state, so it follows undo and a restart.
     */
    music: expr.optional(),
    /**
     * 'fresh': every play starts from a seed the player's shell picks, so the cards fall differently
     * each time (a level's own `seed` still wins). Without it a level plays the same every time.
     */
    random: z.literal("fresh").optional(),
    /**
     * Colours: `background` is the page round the picture, `board` the ground, `cell` an empty cell. `sky` fills the
     * picture itself behind everything drawn — what a camera that looks toward the horizon (`camera.chase`) sees above the ground.
     */
    theme: z
      .object({
        background: hex.optional(),
        board: hex.optional(),
        cell: hex.optional(),
        sky: hex.optional(),
        /**
         * For a world seen from inside it or along it (`camera.chase`, `camera.tilt`). `ground`: a picture laid over the
         * whole ground, once every `cells` cells (default 1). `ceiling`: a roof `height` cells up, of a colour or a
         * picture, there only while the camera chases — a map seen from above has none. `fog`: what is far away fades
         * into `color`, beginning `near` cells off and gone by `far`: dusk, mist, the dark of a cellar.
         */
        ground: ground.optional(),
        ceiling: ceiling.optional(),
        fog: fog.optional(),
        /**
         * How the interface round the picture looks, so that a card table does not read like a racing game:
         * `font` is the lettering of everything written; `text` its colour; `accent` the colour of labels and of what is
         * pressed; `button` and `buttonText` the fill and lettering of buttons, `buttonShape` their outline;
         * `readout` how a read-out is set — in a `pill`, on a `plate` with square corners, or `plain` on the picture.
         */
        font: z.enum(["system", "serif", "mono", "rounded", "slab", "condensed"]).optional(),
        text: hex.optional(),
        accent: hex.optional(),
        button: hex.optional(),
        buttonText: hex.optional(),
        buttonShape: buttonShape.optional(),
        readout: z.enum(["pill", "plate", "plain"]).optional(),
        /**
         * `letters`: the words of a `say` and an `ask` appear so many letters a second, as if being written, and a
         * tap or a key while they do shows the rest at once — the next one reads on. Without it they are there whole.
         */
        letters: z.number().min(5).max(120).optional(),
        /**
         * How the end of a play is announced: `cover` (the default) lays it over the whole picture; `strip` puts it in a
         * strip along the bottom and leaves the picture in view — for a game whose finished board is the reward.
         */
        result: z.enum(["cover", "strip"]).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type Game = z.infer<typeof gameSchema>;
export type View = z.infer<typeof view>;
export type Texture = z.infer<typeof texture>;
export type Tone = z.infer<typeof tone>;
export type Note = z.infer<typeof note>;

const thing = z
  // A place may lie between cells (2.5 is half way from column 2 to 3): a tile laid across the joint of two others.
  .object({ type: z.string(), at: z.tuple([z.number().min(0), z.number().min(0)]), with: z.record(z.string(), json).optional() })
  .strict();

export const levelSchema = z
  .object({
    $schema: z.string().optional(),
    format: z.literal("mulmogamescript-level/0"),
    game: z.string(),
    title: z.string().min(1),
    author: z.string().optional(),
    /** Rows of legend characters, top row first. Short rows are padded with spaces. */
    map: z.array(z.string()).min(1).optional(),
    /** An empty board of this size, for a game that has no map to draw: a card table, the page of a story. `things` may stand on it. */
    board: z
      .object({ width: z.number().int().min(1).max(40), height: z.number().int().min(1).max(40) })
      .strict()
      .optional(),
    /** Entities placed on top of the map, with values of their own: a villager and what they say, a door and where it leads. */
    things: z.array(thing).optional(),
    /** Several named maps instead of one; play begins on `start`. The `travel` action moves between them. */
    maps: z.record(z.string(), z.object({ map: z.array(z.string()).min(1), things: z.array(thing).optional(), scene: scene.optional() }).strict()).optional(),
    scene: scene.optional(),
    start: z.string().optional(),
    /** A board filled at random (from `seed`, or from the seed of the play) with the given legend characters. */
    generate: z
      .object({
        width: z.number().int().min(1).max(40),
        height: z.number().int().min(1).max(40),
        symbols: z.string().min(1),
        /** Left out, the board comes from the seed of the play: with `random: 'fresh'`, a new board every time. */
        seed: z.number().int().optional(),
      })
      .strict()
      .optional(),
    /** Starting values for variables the game declared in `state`. */
    vars: z.record(z.string(), json).optional(),
    seed: z.number().int().optional(),
  })
  .strict()
  .refine((level) => [level.map, level.board, level.generate, level.maps].filter((part) => part !== undefined).length === 1, {
    message: "a level has exactly one of 'map', 'board', 'generate' and 'maps'",
  })
  .refine((level) => level.maps === undefined || (level.start !== undefined && Object.hasOwn(level.maps, level.start)), {
    message: "a level with 'maps' names one of them in 'start'",
  });

export type Level = z.infer<typeof levelSchema>;
