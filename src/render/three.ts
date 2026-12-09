// Draws a grid game's state with three.js. It holds no game logic: give it a state and it shows
// it, easing each entity from where it was to where it is now. 2D is an orthographic camera
// looking straight down, so a 3D game changes the camera and the meshes, not this structure.
import * as THREE from "three";
import { cutout } from "./cutout.ts";
import { cellOf, drawSheet } from "./draw.ts";
import { cameraOf, resolveView, type ResolvedSprite, type ResolvedView } from "../engine.ts";
import { SOLIDS, type Game, type ModelPart, type Scene, type SolidPart, type Texture } from "../schema.ts";
import { posOf, type Cell, type GameState, type Pop } from "../types.ts";

type Visual = {
  group: THREE.Group;
  /** What is turned, scaled and mirrored: the shapes or the picture. A gauge and the group's own place are not. */
  body: THREE.Group;
  /** The filled part of its gauge, and how wide a full one is. */
  bar?: { fill: THREE.Mesh; width: number };
  opacity: number;
  signature: string;
  target: THREE.Vector3;
  scale: number;
  dying: boolean;
  dyingFor: number;
  /** Set when the entity is drawn from a sheet: the mesh whose picture changes, and what it plays. */
  sprite?: { mesh: THREE.Mesh; play: ResolvedSprite };
  /** For a sprite that walks: when this walk began and when it last moved, in seconds; -1 at rest. */
  walkFrom: number;
  walkedAt: number;
  /** A free body (it has a `body` component): drawn moving at an even pace from one tick to the next. */
  glides: boolean;
  pace: number;
  /** What is drawn on top of the shapes — words, a gauge — and how high the shapes reach at their own size. */
  over?: { group: THREE.Group; top: number };
  /** Standing up under a camera that goes round it: turned to face the camera on every frame. */
  faces: boolean;
  /** The parts of its model that rock or turn by the renderer's clock. */
  parts?: Moving[];
  /** When it was last seen going somewhere, in seconds: legs walk and wheels turn for a moment after. */
  movedAt: number;
  /** Coming into sight (`fade`, where nothing was seen before): for how long, how far along, and the picture of its own it does so with. */
  rising?: { seconds: number; age: number; material?: THREE.MeshBasicMaterial };
};
/** What a view with `fade` drew until now, fading away over what it draws next. */
type Ghost = { group: THREE.Group; seconds: number; age: number; materials: { material: THREE.Material; from: number }[] };
/** A part of a model that moves by itself: the node turned, about which axis, and how. */
type Moving = { node: THREE.Object3D; axis: "x" | "y" | "z"; swing?: { radians: number; phase: number }; seconds: number; moving: boolean };
type Sheet = { texture: THREE.Texture; columns: number; rows: number; cell: [number, number] };

/** Where a game's pictures are: turns a sheet's `src` into something an image can load, or nothing. */
export type AssetUrl = (src: string) => string | undefined;
/**
 * How long a walking sprite takes to cross one cell, in seconds. It crosses at an even pace, and
 * the player repeats a held key at this pace too, so a walk is one unbroken movement.
 */
export const STEP_SECONDS = 0.26;
/** A walk counts as still going for this long after arriving, so a held key does not reset it between cells. */
const WALK_GRACE = 0.09;

/** How long a vanishing piece takes to pop, in seconds: it flashes and swells, then shrinks away. */
export const VANISH_SECONDS = 0.32;
const FLASH = new THREE.MeshBasicMaterial({ color: "#ffffff" });

function roundedRect(radius: number): THREE.ShapeGeometry {
  const s = 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-s + radius, -s);
  shape.lineTo(s - radius, -s);
  shape.quadraticCurveTo(s, -s, s, -s + radius);
  shape.lineTo(s, s - radius);
  shape.quadraticCurveTo(s, s, s - radius, s);
  shape.lineTo(-s + radius, s);
  shape.quadraticCurveTo(-s, s, -s, s - radius);
  shape.lineTo(-s, -s + radius);
  shape.quadraticCurveTo(-s, -s, -s + radius, -s);
  return new THREE.ShapeGeometry(shape, 8);
}

/** The board behind the cells; it is stretched to the board size, so its corners start small. */
const BOARD = roundedRect(0.04);

function rect(x: number, y: number, w: number, h: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(x, y);
  shape.lineTo(x + w, y);
  shape.lineTo(x + w, y + h);
  shape.lineTo(x, y + h);
  shape.closePath();
  return shape;
}

/** Two rails and four rungs, reaching the cell's top and bottom so stacked ladders join. */
const ladder = new THREE.ShapeGeometry([
  rect(-0.36, -0.5, 0.1, 1),
  rect(0.26, -0.5, 0.1, 1),
  ...[-0.375, -0.125, 0.125, 0.375].map((y) => rect(-0.26, y - 0.04, 0.52, 0.08)),
]);
/** A rail across the top of the cell, to hang from. */
const bar = new THREE.ShapeGeometry([rect(-0.5, 0.28, 1, 0.1)]);

const diamond = new THREE.PlaneGeometry(0.72, 0.72);
diamond.rotateZ(Math.PI / 4);

/** Unit-sized geometry for each shape a view may name. */
const GEOMETRY: Record<ResolvedView["shape"], THREE.BufferGeometry> = {
  square: new THREE.PlaneGeometry(1, 1),
  rounded: roundedRect(0.2),
  circle: new THREE.CircleGeometry(0.5, 48),
  diamond,
  ring: new THREE.RingGeometry(0.34, 0.5, 48),
  ladder,
  bar,
  // The solid shapes stand on the ground: a unit across, a unit high, their foot at height 0.
  // Turned so that a picture laid on them stands upright on every side.
  box: new THREE.BoxGeometry(1, 1, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5),
  sphere: new THREE.SphereGeometry(0.5, 32, 20).rotateX(Math.PI / 2).translate(0, 0, 0.5),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 32).rotateX(Math.PI / 2).translate(0, 0, 0.5),
  cone: new THREE.ConeGeometry(0.5, 1, 32).rotateX(Math.PI / 2).translate(0, 0, 0.5),
};

/** The same solid shapes about their own middle, for the parts of a model: each is placed by where its middle is. */
const PART: Record<SolidPart["shape"], THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(1, 1, 1).rotateX(Math.PI / 2),
  sphere: new THREE.SphereGeometry(0.5, 24, 16).rotateX(Math.PI / 2),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24).rotateX(Math.PI / 2),
  cone: new THREE.ConeGeometry(0.5, 1, 24).rotateX(Math.PI / 2),
};
const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** For how long after it last moved a model's legs still walk, in seconds: a pause between two steps is not a halt. */
const STILL_AFTER = 0.18;

/** How wide a tilted camera sees, top to bottom, in degrees. */
const FOV = 35;
/** And a camera that chases, which stands close and has to see the road to both sides. */
const CHASE_FOV = 62;
/** How far past its edges the ground of a chased map reaches, so that the horizon is ground and not the map's rim. */
const BEYOND = 300;
/** How long words shown at a place (`pop`) stay, in seconds. */
const POP_SECONDS = 1.1;
/** How long a shake lasts, in seconds, and how far the hardest one throws the picture, in cells. */
const SHAKE_SECONDS = 0.35;
const SHAKE_CELLS = 0.3;
/** Opacity is drawn in twentieths: a material is kept for each. */
const shade = (opacity: number) => Math.round(opacity * 20) / 20;

export class GridRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** Straight down, everything its true size; or, with `camera.tilt`, leaning and in perspective. */
  private readonly flat: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  /** The camera that chases, for a game that has one. */
  private readonly behind: THREE.PerspectiveCamera | null;
  /** Whether the chasing camera is the one looking now: a game may put it aside to show its map from above (`chase.when`). */
  private chasing: boolean;
  /** The lean of the camera from straight down, in radians. */
  private readonly tilt: number;
  /** Set for a camera that stays behind what it follows: how far back and how high, in cells. */
  private readonly chase: { distance: number; height: number; level: boolean } | null;
  /** Whether the camera sees depth: only then is a model drawn, and fog, and a ceiling. */
  private readonly deep: boolean;
  /** What is far away fades into this, while the camera chases. */
  private fog: THREE.Fog | null = null;
  /** The roof over a world seen from inside: taken away while it is looked at from above. */
  private ceiling: THREE.Mesh | null = null;
  /** How fast the camera comes round to a new heading: a turn of a car is seen being taken, eyes turn at once. */
  private readonly turning: number;
  /** The way a chasing camera looks, and the way it is turning to look: radians, clockwise as a map is seen. */
  private heading = 0;
  private headingTo = 0;
  /**
   * How far apart things drawn over each other are. Looking straight down any distance will do, and they
   * are a whole unit apart; seen from the side that would lift them off the ground, so they lie close.
   */
  private readonly step: number;
  /** How far the camera stands from what it looks at, when tilted. */
  private distance = 10;
  private zoom = 1;
  private zoomTo = 1;
  private shaking = { strength: 0, left: 0 };
  private place: Scene | undefined;
  private readonly materials = new Map<string, THREE.MeshBasicMaterial>();
  /** The same colours for solid shapes, which the lights fall on. */
  private readonly lit = new Map<string, THREE.MeshLambertMaterial>();
  /** One cell of a sheet as a picture of its own, which can repeat; and the materials that show it. */
  private readonly tiles = new Map<string, THREE.Texture>();
  private readonly textured = new Map<string, THREE.Material>();
  private readonly visuals = new Map<number, Visual>();
  private readonly board = new THREE.Group();
  private readonly observer: ResizeObserver;
  private width = 1;
  private height = 1;
  private mapName = "";
  /** The entity the camera keeps in view, when the game declares a camera. */
  private followId: number | null = null;
  /** Half the width and height the camera shows, in cells. */
  private half = { x: 1, y: 1 };
  private frame = 0;
  /** Keys for visuals that outlive their entity while they vanish; negative, so they never meet an entity id. */
  private ghosts = 0;
  private last = 0;

  /** Sheets that have loaded. Until one has, its sprites show as their shapes. */
  private readonly sheets = new Map<string, Sheet>();
  private readonly pictures = new Map<string, THREE.MeshBasicMaterial>();
  private readonly written = new Map<string, { material: THREE.MeshBasicMaterial; aspect: number }>();
  /** Where each entity with a `lift` is drawn, for finding what a pointer is over. */
  private lifted: { id: number; type: string; cell: Cell; x: number; y: number; z: number; half: number; tall: number }[] = [];
  /** The same pictures as white silhouettes, for the flash of a vanishing piece. */
  private readonly flashes = new Map<string, THREE.MeshBasicMaterial>();
  /** Seconds a walking sprite takes to cross a cell: a tick of the game's clock, or the walking pace. */
  private readonly stepSeconds: number;
  private shown: GameState | null = null;
  /** Called each time a sheet has loaded and what is on screen was redrawn with it. */
  onSheet: (() => void) | undefined;
  private disposed = false;

  private readonly canvas: HTMLCanvasElement;
  private readonly game: Game;

  constructor(canvas: HTMLCanvasElement, game: Game, assetUrl?: AssetUrl) {
    this.canvas = canvas;
    this.game = game;
    this.stepSeconds = game.clock ? 1 / game.clock.ticksPerSecond : STEP_SECONDS;
    for (const [name, sheet] of Object.entries(game.assets?.sheets ?? {})) {
      if ("draw" in sheet) continue;
      const url = assetUrl?.(sheet.src);
      if (url)
        this.loadSheet(name, url, sheet.grid ? { grid: sheet.grid } : { cell: cellOf({ cell: sheet.cell! }) }, sheet.pixelated === true, sheet.cutout === true);
    }
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    // Pictures the script draws are there from the start: nothing is fetched for them.
    for (const [name, sheet] of Object.entries(game.assets?.sheets ?? {})) {
      if (!("draw" in sheet)) continue;
      const made = drawSheet(sheet);
      this.sheets.set(name, { texture: this.smoothed(new THREE.CanvasTexture(made.canvas)), columns: made.columns, rows: made.rows, cell: made.cell });
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.tilt = ((game.camera?.tilt ?? 0) * Math.PI) / 180;
    const chase = game.camera?.follow ? game.camera.chase : undefined;
    this.chase = chase ? { distance: chase.distance ?? 3, height: chase.height ?? 1.4, level: chase.level === true } : null;
    this.deep = this.tilt > 0 || this.chase !== null;
    this.step = this.deep ? 0.02 : 1;
    // Eyes stand close to walls: they see nearer than a camera that hangs back.
    this.behind = this.chase ? new THREE.PerspectiveCamera(chase?.fov ?? CHASE_FOV, 1, this.chase.level ? 0.03 : 0.2, 600) : null;
    this.turning = this.chase?.level && game.clock ? 30 : 7;
    this.dress();
    this.chasing = this.chase !== null;
    this.flat = this.tilt > 0 ? new THREE.PerspectiveCamera(FOV, 1, 1, 400) : new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    this.flat.position.z = 50;
    // Light for the solid shapes: most of it from everywhere, the rest from high on one side, so that faces differ.
    const sun = new THREE.DirectionalLight("#ffffff", 1.9);
    sun.position.set(-0.5, -0.8, 1.6);
    this.scene.add(this.board, new THREE.AmbientLight("#ffffff", 1.5), sun);
    if (this.chase?.level) {
      // Eyes among walls see the two faces the sun leaves in shade meet at a corner: a little light from low on the
      // other side tells them apart, so that all four sides of a wall are shaded differently.
      const fill = new THREE.DirectionalLight("#ffffff", 0.26);
      fill.position.set(0, 1, 0.2);
      this.scene.add(fill);
    }
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.frame = requestAnimationFrame(this.tick);
  }

  /** The camera looking now. */
  private get camera(): THREE.OrthographicCamera | THREE.PerspectiveCamera {
    return this.chasing && this.behind ? this.behind : this.flat;
  }

  private material(color: string, opacity = 1): THREE.MeshBasicMaterial {
    const key = opacity === 1 ? color : `${color}@${opacity}`;
    let material = this.materials.get(key);
    if (!material)
      this.materials.set(key, (material = new THREE.MeshBasicMaterial(opacity === 1 ? { color } : { color, opacity, transparent: true, depthWrite: false })));
    return material;
  }

  /** The material of a shape: a flat one shows its colour as it is, a solid one as the light falls on it. */
  private paint(shape: string, color: string, opacity: number): THREE.Material {
    if (!SOLIDS.includes(shape)) return this.material(color, opacity);
    const key = `${color}@${opacity}`;
    let material = this.lit.get(key);
    if (!material)
      this.lit.set(key, (material = new THREE.MeshLambertMaterial(opacity === 1 ? { color } : { color, opacity, transparent: true, depthWrite: false })));
    return material;
  }

  /**
   * One cell of a sheet as a picture that repeats: `across` and `up` times over what it is laid on, starting
   * `shift` of a picture in. Nothing while the sheet is not there.
   */
  private tile(texture: Texture, across = 1, up = 1, shift: [number, number] = [0, 0]): THREE.Texture | undefined {
    const sheet = this.sheets.get(texture.sheet);
    if (!sheet || texture.frame >= sheet.columns * sheet.rows) return undefined;
    const base = `${texture.sheet}#${texture.frame}`;
    let cut = this.tiles.get(base);
    if (!cut) {
      // Cut out of the sheet, since a picture can only repeat whole.
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = sheet.cell;
      const [x, y] = [(texture.frame % sheet.columns) * sheet.cell[0], Math.floor(texture.frame / sheet.columns) * sheet.cell[1]];
      canvas.getContext("2d")!.drawImage(sheet.texture.image as CanvasImageSource, x, y, sheet.cell[0], sheet.cell[1], 0, 0, sheet.cell[0], sheet.cell[1]);
      cut = new THREE.CanvasTexture(canvas);
      cut.colorSpace = THREE.SRGBColorSpace;
      cut.wrapS = cut.wrapT = THREE.RepeatWrapping;
      cut.magFilter = sheet.texture.magFilter;
      cut.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      this.tiles.set(base, cut);
    }
    const [u, v] = [(texture.repeat?.[0] ?? 1) * across, (texture.repeat?.[1] ?? 1) * up];
    if (u === 1 && v === 1 && shift[0] === 0 && shift[1] === 0) return cut;
    const key = `${base}*${u}x${v}+${shift[0]},${shift[1]}`;
    let repeated = this.tiles.get(key);
    if (!repeated) {
      repeated = cut.clone();
      repeated.repeat.set(u, v);
      repeated.offset.set(shift[0], shift[1]);
      repeated.needsUpdate = true;
      this.tiles.set(key, repeated);
    }
    return repeated;
  }

  /** What a shape is drawn with: its picture when it has one that has loaded, its colour otherwise. */
  /** `glow`: shown as it is whatever light falls on it, as a flat shape always is. */
  private surface(shape: string, color: string, opacity: number, texture?: Texture, across = 1, up = 1, glow = false): THREE.Material {
    const lit = SOLIDS.includes(shape) && !glow;
    const map = texture && (shape === "square" || SOLIDS.includes(shape)) ? this.tile(texture, across, up) : undefined;
    if (!map) return lit ? this.paint(shape, color, opacity) : this.material(color, opacity);
    const key = `${map.uuid}@${opacity}${lit ? "lit" : ""}`;
    let material = this.textured.get(key);
    if (!material) {
      const look = opacity === 1 ? { map } : { map, opacity, transparent: true, depthWrite: false };
      this.textured.set(key, (material = lit ? new THREE.MeshLambertMaterial(look) : new THREE.MeshBasicMaterial(look)));
    }
    return material;
  }

  /** A model as meshes: its parts where they belong, and those that move by themselves named for `tick`. */
  private build(name: string, tint: string, opacity: number, hidden: string[] = []): { group: THREE.Group; parts: Moving[]; top: number } {
    const moving: Moving[] = [];
    let top = 0;
    /** Lays parts into `into`; `lifted` is how high that space already stands, for knowing how tall the whole is. */
    const lay = (parts: ModelPart[], into: THREE.Object3D, lifted: number, path = ""): void => {
      for (const [i, part] of parts.entries()) {
        // Not there now: its `when` does not hold.
        if (hidden.includes(`${path}${i}`)) continue;
        const at = part.at ?? [0, 0, 0];
        // Hung from where it turns about, so that turning there carries the part round.
        const pivot = part.pivot ?? at;
        const node = new THREE.Group();
        node.position.set(...pivot);
        let placed: THREE.Object3D;
        if ("parts" in part) {
          placed = new THREE.Group();
          lay(part.parts, placed, lifted + at[2], `${path}${i}.`);
        } else {
          placed = new THREE.Mesh(
            PART[part.shape],
            this.surface(part.shape, part.color === "tint" ? tint : part.color, opacity, part.texture, 1, 1, part.glow),
          );
          placed.scale.set(...part.size);
          top = Math.max(top, lifted + at[2] + part.size[2] / 2);
        }
        if (part.turn) placed.rotation.set(radians(part.turn[0]), radians(part.turn[1]), radians(part.turn[2]));
        placed.position.set(at[0] - pivot[0], at[1] - pivot[1], at[2] - pivot[2]);
        node.add(placed);
        into.add(node);
        const { swing, spin } = part;
        if (swing)
          moving.push({
            node,
            axis: swing.axis,
            swing: { radians: radians(swing.degrees), phase: swing.phase ?? 0 },
            seconds: swing.seconds,
            moving: swing.when === "moving",
          });
        else if (spin) moving.push({ node, axis: spin.axis, seconds: spin.seconds, moving: spin.when === "moving" });
      }
    };
    const group = new THREE.Group();
    lay(this.game.assets?.models?.[name]?.parts ?? [], group, 0);
    return { group, parts: moving, top };
  }

  /** A painted picture, usually drawn smaller than it is: smoothed, with mipmaps so that it does not shimmer. */
  private smoothed<T extends THREE.Texture>(texture: T): T {
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /** A sheet is cut by the pixels of a cell, or into so many columns and rows of whatever size the picture turns out to be. */
  private loadSheet(name: string, url: string, cut: { cell: [number, number] } | { grid: [number, number] }, pixelated: boolean, cleared: boolean): void {
    new THREE.TextureLoader().load(
      url,
      (loaded) => {
        if (this.disposed) return loaded.dispose();
        const image = loaded.image as CanvasImageSource & { width: number; height: number };
        const [columns, rows] =
          "grid" in cut ? cut.grid : [Math.max(1, Math.floor(image.width / cut.cell[0])), Math.max(1, Math.floor(image.height / cut.cell[1]))];
        let texture: THREE.Texture = loaded;
        if (cleared) {
          // The ground behind each figure goes: the picture is painted again without it.
          try {
            const canvas = document.createElement("canvas");
            canvas.width = image.width;
            canvas.height = image.height;
            const context = canvas.getContext("2d", { willReadFrequently: true })!;
            context.drawImage(image, 0, 0);
            const data = context.getImageData(0, 0, canvas.width, canvas.height);
            cutout(data.data, canvas.width, canvas.height, columns, rows);
            context.putImageData(data, 0, 0);
            texture = new THREE.CanvasTexture(canvas);
            loaded.dispose();
          } catch {
            // (A picture whose pixels the page may not read is shown as it came.)
          }
        }
        if (pixelated) {
          // Pixel art: no smoothing, and no mipmaps to blur one cell into the next.
          texture.magFilter = THREE.NearestFilter;
          texture.minFilter = THREE.LinearFilter;
          texture.generateMipmaps = false;
        } else {
          this.smoothed(texture);
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        const cell: [number, number] =
          "grid" in cut ? [Math.max(1, Math.floor(image.width / columns)), Math.max(1, Math.floor(image.height / rows))] : cut.cell;
        this.sheets.set(name, { texture, columns, rows, cell });
        // Redraw what is on screen, now with pictures.
        for (const visual of this.visuals.values()) if (!visual.dying) visual.signature = "";
        if (this.shown) {
          this.buildBoard();
          this.setState(this.shown);
        }
        this.onSheet?.();
      },
      undefined,
      () => {
        // Refused, gone or unreachable: its sprites stay shapes, and whoever shows the game is told.
        if (this.disposed) return;
        this.lost.add(name);
        this.onSheet?.();
      },
    );
  }

  /** The material showing one cell of a sheet, or nothing while the sheet is not there (or has no such cell). */
  private picture(sheetName: string, frame: number, opacity = 1): THREE.MeshBasicMaterial | undefined {
    const sheet = this.sheets.get(sheetName);
    if (!sheet || frame >= sheet.columns * sheet.rows) return undefined;
    const key = opacity === 1 ? `${sheetName}#${frame}` : `${sheetName}#${frame}@${opacity}`;
    let material = this.pictures.get(key);
    if (!material) {
      const map = sheet.texture.clone();
      // A hair inside the cell on every side, so a neighbour's edge never shows through.
      const inset = 0.01;
      map.repeat.set((1 - 2 * inset) / sheet.columns, (1 - 2 * inset) / sheet.rows);
      map.offset.set(((frame % sheet.columns) + inset) / sheet.columns, 1 - (Math.floor(frame / sheet.columns) + 1 - inset) / sheet.rows);
      map.needsUpdate = true;
      // Pixels are either there or not, so cut out rather than blend: layers then sort by depth alone.
      // Seen through, it has to blend after all.
      const look = opacity === 1 ? { alphaTest: 0.5 } : { alphaTest: 0.05, opacity, transparent: true, depthWrite: false };
      this.pictures.set(key, (material = new THREE.MeshBasicMaterial({ map, name: key, ...look })));
    }
    return material;
  }

  /** Text as a picture: drawn once on a canvas for each different wording and colour, then kept. */
  private words(value: string, color: string): { material: THREE.MeshBasicMaterial; aspect: number } {
    const key = `${color} ${value}`;
    let made = this.written.get(key);
    if (!made) {
      const HEIGHT = 64;
      const font = `700 ${HEIGHT * 0.82}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      const canvas = document.createElement("canvas");
      const measure = canvas.getContext("2d")!;
      measure.font = font;
      canvas.width = Math.max(HEIGHT / 2, Math.ceil(measure.measureText(value).width) + 8);
      canvas.height = HEIGHT;
      const pen = canvas.getContext("2d")!;
      pen.font = font;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      pen.lineJoin = "round";
      // A dark edge keeps light letters readable on a light picture.
      pen.lineWidth = 6;
      pen.strokeStyle = "rgba(0, 0, 0, 0.55)";
      pen.strokeText(value, canvas.width / 2, HEIGHT / 2 + 2);
      pen.fillStyle = color;
      pen.fillText(value, canvas.width / 2, HEIGHT / 2 + 2);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      made = { material: new THREE.MeshBasicMaterial({ map: texture, transparent: true }), aspect: canvas.width / canvas.height };
      this.written.set(key, made);
    }
    return made;
  }

  /** A picture's outline filled with white: what a sprite flashes as when it vanishes. */
  private flash(picture: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
    let material = this.flashes.get(picture.name);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ map: picture.map, alphaTest: 0.5 });
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>\n\tdiffuseColor.rgb = vec3( 1.0 );");
      };
      material.customProgramCacheKey = () => "gs-flash";
      this.flashes.set(picture.name, material);
    }
    return material;
  }

  /**
   * Which frame a sprite shows: its list played at `fps`. One that animates only while moving
   * rests on its first frame, and each walk opens on the second, so even one step shows a stride.
   */
  private frameOf(play: ResolvedSprite, seconds: number, walkFrom: number): number {
    if (play.frames.length === 1) return play.frames[0]!;
    if (play.animate === "always") return play.frames[Math.floor(seconds * play.fps) % play.frames.length]!;
    if (walkFrom < 0) return play.frames[0]!;
    return play.frames[(Math.floor((seconds - walkFrom) * play.fps) + 1) % play.frames.length]!;
  }

  /** Where a place of the map is drawn. A `z` in it is height: nearer the viewer, and with a tilted camera raised off the ground. */
  private worldOf(cell: Cell & { z?: unknown }, layer: number): THREE.Vector3 {
    const height = typeof cell.z === "number" && Number.isFinite(cell.z) ? Math.max(0, Math.min(cell.z, 64)) : 0;
    return new THREE.Vector3(cell.x + 0.5, this.height - cell.y - 0.5, layer * this.step + (this.tilt > 0 || this.chase ? height : Math.min(height, 9) * 0.09));
  }

  /** The game's theme with what this place says of itself laid over it; a `null` there takes the theme's away. */
  private get theme(): NonNullable<Game["theme"]> {
    const own = Object.entries(this.place ?? {});
    const gone = new Set(own.filter(([, value]) => value === null).map(([key]) => key));
    const kept = Object.entries(this.game.theme ?? {}).filter(([key]) => !gone.has(key));
    return Object.fromEntries([...kept, ...own.filter(([, value]) => value !== null && value !== undefined)]);
  }

  /** The sky and the mist of the place. */
  private dress(): void {
    const { fog, sky } = this.theme;
    this.fog = this.chase && fog ? new THREE.Fog(fog.color, fog.near, fog.far) : null;
    this.scene.background = sky ? new THREE.Color(sky) : null;
  }

  /** The looks of the place being shown, where they are not the theme's (a level's `scene`); nothing for the theme alone. */
  setScene(place: Scene | undefined): void {
    if (JSON.stringify(place) === JSON.stringify(this.place)) return;
    this.place = place;
    this.dress();
    if (this.shown) {
      this.buildBoard();
      this.aim();
    }
  }

  private buildBoard(): void {
    this.board.clear();
    const theme = this.theme;
    const beyond = this.chase ? BEYOND : 0.5;
    const [across, down] = [this.width + beyond, this.height + beyond];
    // A picture of the ground repeats from the map's own corner, so that its joints fall on the joints of the cells.
    const every = theme.ground?.cells ?? 1;
    const from = (size: number, reach: number) => (((size - reach) / 2 / every) % 1) + 1;
    const laid =
      this.deep && theme.ground ? this.tile(theme.ground, across / every, down / every, [from(this.width, across), from(this.height, down)]) : undefined;
    const back = new THREE.Mesh(laid ? GEOMETRY.square : BOARD, laid ? new THREE.MeshBasicMaterial({ map: laid }) : this.material(theme.board ?? "#1f2335"));
    back.scale.set(across, down, 1);
    back.position.set(this.width / 2, this.height / 2, -2 * this.step);
    this.board.add(back);
    this.ceiling = null;
    if (this.chase && theme.ceiling) {
      // A roof over the whole map and a little beyond, seen from below.
      const reach = 8;
      const picture = theme.ceiling.texture && this.tile(theme.ceiling.texture, this.width + reach, this.height + reach);
      const roof = new THREE.Mesh(
        GEOMETRY.square,
        picture
          ? new THREE.MeshBasicMaterial({ map: picture, side: THREE.BackSide })
          : new THREE.MeshBasicMaterial({ color: theme.ceiling.color ?? "#20222c", side: THREE.BackSide }),
      );
      roof.scale.set(this.width + reach, this.height + reach, 1);
      roof.position.set(this.width / 2, this.height / 2, theme.ceiling.height);
      roof.visible = this.chasing;
      this.board.add(roof);
      this.ceiling = roof;
    }
    // A scrolling map is covered by its own tiles; cell backgrounds would only double the meshes. Chased, the ground is one field.
    if (this.game.camera?.view || this.chase) return;
    for (let x = 0; x < this.width; x++) {
      for (let y = 0; y < this.height; y++) {
        const cell = new THREE.Mesh(GEOMETRY.rounded, this.material(theme.cell ?? "#24283b"));
        cell.scale.set(0.94, 0.94, 1);
        cell.position.set(x + 0.5, y + 0.5, -1 * this.step);
        this.board.add(cell);
      }
    }
  }

  /** Shows a state. `instant` skips the easing (a new level, a restart). */
  /** `warped`: ids of entities that jumped rather than moved; each vanishes where it was and appears where it is. */
  setState(state: GameState, instant = false, warped: number[] = []): void {
    this.shown = state;
    for (const id of warped) {
      const old = this.visuals.get(id);
      if (!old || instant) continue;
      this.visuals.delete(id);
      this.vanish(old);
      this.visuals.set(--this.ghosts, old);
    }
    if (state.width !== this.width || state.height !== this.height || state.map !== this.mapName) {
      this.mapName = state.map;
      this.width = state.width;
      this.height = state.height;
      this.buildBoard();
      this.resize();
      instant = true;
    }
    const looks = cameraOf(this.game, state);
    this.zoomTo = looks.zoom;
    this.headingTo = looks.heading ?? this.headingTo;
    if (instant) this.heading = this.headingTo;
    if (this.chase && this.chasing === (looks.above === true)) {
      // The other camera takes over: at once, and what it takes in is worked out for it.
      this.chasing = !looks.above;
      this.heading = this.headingTo;
      this.project();
    }
    if (instant && this.zoom !== this.zoomTo) {
      // Snapped, not eased: the camera must show it now, since nothing else will ask it to.
      this.zoom = this.zoomTo;
      this.project();
    }
    if (instant) {
      // Shown as it is, at once (a play begun again, a step taken back): nothing of before lingers.
      for (const ghost of this.leaving) {
        this.scene.remove(ghost.group);
        for (const { material } of ghost.materials) material.dispose();
      }
      this.leaving = [];
    }
    const follow = this.game.camera?.follow;
    this.followId = follow ? (state.entities.find((e) => e.type === follow)?.id ?? null) : null;
    const alive = new Set<number>();
    this.lifted = [];
    for (const entity of state.entities) {
      const pos = posOf(entity);
      if (!pos) continue;
      alive.add(entity.id);
      const view = resolveView(this.game, state, entity);
      const opacity = shade(view.opacity);
      // What it is built from. How it is turned, sized and filled changes all the time, and is set on what is built.
      const signature = JSON.stringify({ ...view, angle: 0, scale: 1, flipX: false, flipY: false, opacity, bar: view.bar && { ...view.bar, fraction: 0 } });
      const target = this.worldOf(pos, view.layer);
      // y grows downward in a map and upward on screen; a lifted entity is also nearer, within its layer.
      if (view.lift) {
        target.add(new THREE.Vector3(view.lift.x, -view.lift.y, Math.min(view.lift.z, 9) * 0.09 * this.step));
        this.lifted.push({
          id: entity.id,
          type: entity.type,
          cell: { x: pos.x, y: pos.y },
          x: target.x,
          y: target.y,
          z: target.z,
          half: view.size / 2,
          tall: view.width / 2,
        });
      }
      let visual = this.visuals.get(entity.id);
      if (!visual) {
        visual = {
          group: new THREE.Group(),
          body: new THREE.Group(),
          opacity: 1,
          signature: "",
          target,
          scale: instant ? 1 : 0,
          dying: false,
          dyingFor: 0,
          walkFrom: -1,
          walkedAt: -1,
          glides: false,
          pace: 0,
          faces: false,
          movedAt: -1,
        };
        visual.group.position.copy(target);
        this.scene.add(visual.group);
        this.visuals.set(entity.id, visual);
      }
      visual.dying = false;
      visual.glides = entity.c.body !== undefined;
      if (visual.glides && !visual.target.equals(target)) visual.pace = visual.group.position.distanceTo(target) / this.stepSeconds;
      visual.target = target;
      if (instant) visual.group.position.copy(target);
      if (visual.signature !== signature) {
        // With `fade`, what was drawn stays a moment and fades over what is drawn now; where nothing was seen, the new comes into sight.
        const fading = !instant && view.fade !== undefined && view.fade > 0 && visual.signature !== "";
        const ghost = fading && visual.opacity > 0.05 ? this.ghostOf(visual, view.fade!) : false;
        this.settle(visual);
        if (fading && !ghost) visual.rising = { seconds: view.fade!, age: 0 };
        visual.signature = signature;
        visual.group.clear();
        visual.body = new THREE.Group();
        visual.group.add(visual.body);
        visual.opacity = opacity;
        delete visual.sprite;
        delete visual.bar;
        delete visual.over;
        delete visual.parts;
        visual.faces = false;
        // An entity of several cells is drawn over all of them; its place is its top-left cell, and it turns about its middle.
        const wide = view.cells?.w ?? 1;
        const tall = view.cells?.h ?? 1;
        visual.body.position.set((wide - 1) / 2, -(tall - 1) / 2, 0);
        const stretch = (mesh: THREE.Mesh, size: number, width = size, height = 0) => mesh.scale.set(wide - 1 + size, tall - 1 + width, height || 1);
        // How high the shapes reach: words and a gauge lie on top of them, however large the shapes are drawn.
        const over = new THREE.Group();
        visual.group.add(over);
        visual.over = { group: over, top: view.height + (view.inner?.height ?? 0) };
        const picture = view.sprite && this.picture(view.sprite.sheet, view.sprite.frames[0]!, opacity);
        if (view.model !== undefined && this.deep) {
          // Built of parts, in the model's own measures: the shape's size says nothing about it.
          const built = this.build(view.model, view.color, opacity, view.hidden);
          visual.body.add(built.group);
          visual.parts = built.parts;
          visual.over.top = built.top;
        } else if (view.sprite && picture) {
          const mesh = new THREE.Mesh(GEOMETRY.square, picture);
          // A picture is as wide as `size` and as tall as `width` says: a tile taller than it is wide.
          stretch(mesh, view.size, view.width);
          visual.body.add(mesh);
          visual.sprite = { mesh, play: view.sprite };
        } else {
          // A picture on it repeats for every cell it covers; up a wall it is laid once.
          const body = new THREE.Mesh(GEOMETRY[view.shape], this.surface(view.shape, view.color, opacity, view.texture, wide, view.height > 0 ? 1 : tall));
          stretch(body, view.size, view.width, view.height);
          visual.body.add(body);
          if (view.inner) {
            // On top of what it belongs to: a cabin on a car, a crown on a trunk.
            const inner = new THREE.Mesh(GEOMETRY[view.inner.shape], this.surface(view.inner.shape, view.inner.color, opacity, view.inner.texture));
            inner.scale.set(view.inner.size, view.inner.width, view.inner.height || 1);
            inner.position.setZ(view.height + 0.1 * this.step);
            visual.body.add(inner);
          }
        }
        if (view.text) {
          const words = this.words(view.text.value, view.text.color);
          const mesh = new THREE.Mesh(GEOMETRY.square, words.material);
          // As tall as asked, and no wider than the entity.
          const height = Math.min(view.text.size, ((wide - 0.1) / words.aspect) * 1);
          mesh.scale.set(height * words.aspect, height, 1);
          mesh.position.set((wide - 1) / 2, -(tall - 1) / 2, 0.2 * this.step);
          over.add(mesh);
        }
        if (view.bar) {
          // A gauge over its head: a dark strip, and on it a bright one as long as it is full. It does not turn with the entity.
          const width = Math.max(0.6, wide - 0.2);
          const y = -(tall - 1) / 2 + (tall - 1 + view.size) / 2 + 0.12;
          const back = new THREE.Mesh(GEOMETRY.square, this.material(view.bar.back));
          back.scale.set(width + 0.06, 0.14, 1);
          back.position.set((wide - 1) / 2, y, 0.3 * this.step);
          const fill = new THREE.Mesh(GEOMETRY.square, this.material(view.bar.color));
          fill.position.set((wide - 1) / 2, y, 0.4 * this.step);
          over.add(back, fill);
          visual.bar = { fill, width };
        }
        if (view.stand && this.chase) {
          // Upright, with its foot where it lay; `tick` keeps it facing the camera as that goes round.
          visual.body.rotation.order = "ZXY";
          visual.body.rotation.x = Math.PI / 2;
          visual.body.position.z += (tall - 1 + view.size) / 2;
          visual.faces = true;
        } else if (view.stand && this.tilt > 0) {
          // Standing up to face a camera that looks from the side, with its foot where it lay.
          visual.body.rotation.x = this.tilt;
          visual.body.position.z += (Math.sin(this.tilt) * (tall - 1 + view.size)) / 2;
        }
      }
      // Turned clockwise as seen, which is the other way from how the scene counts angles.
      if (!visual.faces) visual.body.rotation.z = -view.angle;
      if (visual.over) visual.over.group.position.z = visual.over.top * view.scale;
      // A solid shape grows upward as well; a flat one has nothing there to grow.
      visual.body.scale.set(view.flipX ? -view.scale : view.scale, view.flipY ? -view.scale : view.scale, Math.max(view.scale, 0.001));
      if (visual.bar) {
        const length = Math.max(visual.bar.width * view.bar!.fraction, 0.0001);
        visual.bar.fill.scale.set(length, 0.08, 1);
        visual.bar.fill.position.x = (view.cells?.w ?? 1) / 2 - 0.5 - (visual.bar.width - length) / 2;
      }
    }
    for (const [id, visual] of this.visuals) {
      if (alive.has(id)) continue;
      // What had already faded from sight is simply gone: a flash would bring it back for a moment.
      if (instant || (visual.opacity <= 0.05 && !visual.dying)) {
        this.scene.remove(visual.group);
        this.visuals.delete(id);
      } else this.vanish(visual);
    }
  }

  private leaving: Ghost[] = [];

  /** Leaves what a visual draws in the scene, with materials of its own that can fade, a little nearer than what replaces it. */
  private ghostOf(visual: Visual, seconds: number): boolean {
    const group = new THREE.Group();
    group.position.copy(visual.group.position);
    group.position.z += 0.02 * this.step;
    group.scale.copy(visual.group.scale);
    group.add(visual.body);
    const materials: Ghost["materials"] = [];
    visual.body.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) return;
      // (A picture coming into sight has a material of its own already: it is taken over as it is.)
      const own = child.material === visual.rising?.material;
      const material = own ? (child.material as THREE.Material) : (child.material as THREE.Material).clone();
      if (own) delete visual.rising!.material;
      material.transparent = true;
      material.depthWrite = false;
      // (A picture's edge is cut where it is half seen; fading, it must be seen fainter than that.)
      if (material.alphaTest > 0.05) material.alphaTest = 0.05;
      child.material = material;
      materials.push({ material, from: material.opacity });
    });
    if (materials.length === 0) return false;
    this.scene.add(group);
    this.leaving.push({ group, seconds, age: 0, materials });
    return true;
  }

  /** Ends a coming into sight: the material made for it is given up. */
  private settle(visual: Visual): void {
    visual.rising?.material?.dispose();
    delete visual.rising;
  }

  private vanish(visual: Visual): void {
    if (visual.dying) return;
    visual.dying = true;
    visual.dyingFor = 0;
    visual.group.position.z += 5 * this.step;
    visual.target = visual.group.position.clone();
    // It flashes white as it goes: a shape as itself, a picture as its own outline.
    if (visual.sprite) visual.sprite.mesh.material = this.flash(visual.sprite.mesh.material as THREE.MeshBasicMaterial);
    else visual.body.traverse((child) => child instanceof THREE.Mesh && (child.material = FLASH));
  }

  /** The entities being dragged, and how far from their places they are drawn, in cells (y down). */
  private carried: { ids: number[]; dx: number; dy: number } | null = null;

  /** Draws entities away from their places while the pointer carries them; null puts them back. The state is not touched. */
  carry(carried: { ids: number[]; dx: number; dy: number } | null): void {
    this.carried = carried;
  }

  /** The marks laid over the cells a drag has crossed so far. */
  private traced: THREE.Mesh[] = [];

  /**
   * Marks the cells a path being dragged has crossed (`controls.drag.path`), so that a finger sees where it has been
   * before it lets go; null takes the marks away. The state is not touched: what the path does is the script's to say.
   */
  trace(cells: Cell[] | null): void {
    for (const mesh of this.traced) this.scene.remove(mesh);
    this.traced = (cells ?? []).map((cell) => {
      const mesh = new THREE.Mesh(GEOMETRY.rounded, this.material(this.game.theme?.accent ?? "#ffffff", 0.6));
      mesh.scale.set(0.7, 0.7, 1);
      mesh.position.copy(this.worldOf(cell, 9.5));
      this.scene.add(mesh);
      return mesh;
    });
  }

  /**
   * The entity of an archetype (any, when none is named) a pointer at a point would pick up; in the units of `pos`.
   * Among entities drawn over one another (`lift`), the one seen there: the nearest the viewer whose picture holds
   * the point. Otherwise the one whose middle is nearest the point, within most of a cell.
   */
  entityNear(point: Cell, type: string | undefined): number | null {
    const [sx, sy] = [point.x + 0.5, this.height - point.y - 0.5];
    const seen = this.lifted
      .filter((v) => (!type || v.type === type) && Math.abs(sx - v.x) <= v.half && Math.abs(sy - v.y) <= v.tall)
      .reduce<{ id: number; z: number } | null>((top, v) => (top && top.z >= v.z ? top : v), null);
    if (seen) return seen.id;
    let best: { id: number; away: number } | null = null;
    for (const entity of this.shown?.entities ?? []) {
      const pos = entity.c.pos as Cell | undefined;
      if (!pos || (type && entity.type !== type)) continue;
      const size = entity.c.cells as { w?: number; h?: number } | undefined;
      const [w, h] = [size?.w ?? 1, size?.h ?? 1];
      const [dx, dy] = [point.x - (pos.x + (w - 1) / 2), point.y - (pos.y + (h - 1) / 2)];
      if (Math.abs(dx) > w / 2 + 0.25 || Math.abs(dy) > h / 2 + 0.25) continue;
      const away = Math.hypot(dx, dy);
      if (!best || away <= best.away) best = { id: entity.id, away };
    }
    return best?.id ?? null;
  }

  /** Words on their way up and out: each with how long it has been shown. */
  private popping: { mesh: THREE.Mesh; age: number; from: THREE.Vector3; size: number }[] = [];

  /** Shows words at a place of the map for a moment: they rise a little and fade. The state knows nothing of them. */
  pop(pop: Pop): void {
    const words = this.words(pop.text, pop.color);
    // Its own material, to fade by itself; the picture of the words is shared.
    const material = words.material.clone();
    material.depthTest = false;
    const mesh = new THREE.Mesh(GEOMETRY.square, material);
    mesh.renderOrder = 10;
    // Large enough to read on a board of any size.
    const size = Math.max(0.55, this.shows.y * 0.075);
    mesh.scale.set(size * words.aspect, size, 1);
    const from = this.worldOf({ x: pop.x, y: pop.y }, 9);
    from.z += this.step;
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.popping.push({ mesh, age: 0, from, size });
  }

  /** Shakes the picture for a moment; `strength` from 0 to 1. The state knows nothing of it. */
  shake(strength: number): void {
    this.shaking = { strength: Math.max(0, Math.min(1, strength)), left: SHAKE_SECONDS };
  }

  private readonly tick = (now: number): void => {
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    const ease = 1 - Math.exp(-dt * 22);
    for (const [id, visual] of this.visuals) {
      if (visual.dying) {
        visual.dyingFor += dt;
        const t = visual.dyingFor / VANISH_SECONDS;
        if (t >= 1) {
          this.scene.remove(visual.group);
          this.visuals.delete(id);
          continue;
        }
        visual.group.scale.setScalar(t < 0.3 ? 1 + 0.25 * (t / 0.3) : Math.max(1.25 * (1 - (t - 0.3) / 0.7), 0.001));
        continue;
      }
      const seconds = now / 1000;
      const away = visual.group.position.distanceTo(visual.target);
      // A walking sprite crosses its cell at an even pace; everything else eases into place.
      const walks = (visual.glides || visual.sprite?.play.animate === "moving") && away < 1.5;
      if (walks && away > 0) {
        // A free body covers whatever it moved this tick in exactly one tick, so it is drawn between ticks too.
        const stride = visual.glides ? visual.pace * dt : dt / this.stepSeconds;
        if (away <= stride) visual.group.position.copy(visual.target);
        else visual.group.position.addScaledVector(visual.target.clone().sub(visual.group.position), stride / away);
        if (visual.walkFrom < 0) visual.walkFrom = seconds;
        visual.walkedAt = seconds;
      } else if (!walks) visual.group.position.lerp(visual.target, ease);
      if (away > 0.002) visual.movedAt = seconds;
      if (visual.parts) {
        const going = seconds - visual.movedAt < STILL_AFTER;
        for (const part of visual.parts) {
          // At rest, what only moves with its entity hangs straight (a leg) or stays as it stopped (a wheel).
          const turns = (seconds / part.seconds) * Math.PI * 2;
          if (part.swing) part.node.rotation[part.axis] = part.moving && !going ? 0 : part.swing.radians * Math.sin(turns + part.swing.phase * Math.PI * 2);
          else if (!part.moving || going) part.node.rotation[part.axis] = turns % (Math.PI * 2);
        }
      }
      if (visual.walkFrom >= 0 && seconds - visual.walkedAt > WALK_GRACE) visual.walkFrom = -1;
      if (this.carried?.ids.includes(id))
        visual.group.position.set(visual.target.x + this.carried.dx, visual.target.y - this.carried.dy, visual.target.z + this.step);
      if (visual.sprite) {
        const picture = this.picture(visual.sprite.play.sheet, this.frameOf(visual.sprite.play, seconds, visual.walkFrom), visual.opacity);
        if (visual.rising && picture) {
          // Coming into sight: the same picture in a material of its own, seen a little more on every frame.
          visual.rising.age += dt;
          const t = visual.rising.age / visual.rising.seconds;
          if (t >= 1) {
            this.settle(visual);
            visual.sprite.mesh.material = picture;
          } else {
            if (visual.rising.material?.map !== picture.map) {
              visual.rising.material?.dispose();
              visual.rising.material = picture.clone();
              visual.rising.material.transparent = true;
              visual.rising.material.depthWrite = false;
              visual.rising.material.alphaTest = 0.05;
            }
            visual.rising.material.opacity = visual.opacity * t;
            visual.sprite.mesh.material = visual.rising.material;
          }
        } else if (picture) visual.sprite.mesh.material = picture;
      }
      // The camera looks along the heading, so what faces it looks back along it.
      if (visual.faces) visual.body.rotation.z = -this.heading - Math.PI / 2;
      // What the camera's eyes belong to turns with them, so that what it holds stays where it is held.
      else if (id === this.followId && this.chasing && this.chase?.level) visual.body.rotation.z = -this.heading;
      visual.scale += (1 - visual.scale) * (1 - Math.exp(-dt * 16));
      visual.group.scale.setScalar(Math.max(visual.scale, 0.001));
    }
    this.leaving = this.leaving.filter((ghost) => {
      ghost.age += dt;
      const t = ghost.age / ghost.seconds;
      for (const { material, from } of ghost.materials) material.opacity = from * Math.max(0, 1 - t);
      if (t < 1) return true;
      this.scene.remove(ghost.group);
      for (const { material } of ghost.materials) material.dispose();
      return false;
    });
    this.popping = this.popping.filter((pop) => {
      pop.age += dt;
      const t = pop.age / POP_SECONDS;
      if (t >= 1) {
        this.scene.remove(pop.mesh);
        (pop.mesh.material as THREE.Material).dispose();
        return false;
      }
      // Up by a little more than its own height, quickly at first; seen whole for half its time, then gone.
      pop.mesh.position.y = pop.from.y + pop.size * 1.4 * (1 - (1 - t) * (1 - t));
      (pop.mesh.material as THREE.MeshBasicMaterial).opacity = t < 0.5 ? 1 : 1 - (t - 0.5) * 2;
      return true;
    });
    if (this.zoom !== this.zoomTo) {
      this.zoom += (this.zoomTo - this.zoom) * (1 - Math.exp(-dt * 8));
      if (Math.abs(this.zoom - this.zoomTo) < 0.001) this.zoom = this.zoomTo;
      this.project();
    }
    if (this.heading !== this.headingTo) {
      // Round the short way, and a little behind the turn, so that a corner is seen being taken.
      const turn = Math.atan2(Math.sin(this.headingTo - this.heading), Math.cos(this.headingTo - this.heading));
      this.heading = Math.abs(turn) < 0.0005 ? this.headingTo : this.heading + turn * (1 - Math.exp(-dt * this.turning));
    }
    if (this.shaking.left > 0) this.shaking.left = Math.max(0, this.shaking.left - dt);
    this.aim();
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  /** Points the camera: at the followed entity, held inside the map; or at the middle of a map that fits. */
  private aim(): void {
    const followed = this.followId === null ? undefined : this.visuals.get(this.followId);
    const along = (centre: number, half: number, size: number) => (size <= half * 2 ? size / 2 : Math.min(Math.max(centre, half), size - half));
    const at = followed?.group.position;
    // A chasing camera goes wherever what it follows goes; the others stop at the map's edges.
    const chase = this.chasing ? this.chase : null;
    let x = chase && at ? at.x : along(at?.x ?? this.width / 2, this.half.x / this.zoom, this.width);
    let y = chase && at ? at.y : along(at?.y ?? this.height / 2, this.half.y / this.zoom, this.height);
    // Through its own eyes a shake turns the head and does not move it: the eyes stay in the body, out of the walls,
    // and what the hands hold stays in them.
    const eyes = chase?.level === true;
    const jolt = { x: 0, y: 0 };
    if (this.shaking.left > 0) {
      // Thrown about less and less until it is still. Only the picture: nothing here reaches the state.
      const reach = SHAKE_CELLS * this.shaking.strength * (this.shaking.left / SHAKE_SECONDS);
      jolt.x = (Math.random() * 2 - 1) * reach;
      jolt.y = (Math.random() * 2 - 1) * reach;
      if (!eyes) [x, y] = [x + jolt.x, y + jolt.y];
    }
    if (chase) {
      // Behind what it follows and above the ground, looking past it the way it is heading.
      const [fx, fy] = [Math.cos(this.heading), -Math.sin(this.heading)];
      const back = chase.distance / this.zoom;
      this.camera.up.set(0, 0, 1);
      // As high above what it follows as above the ground: a car that jumps, or a craft that flies, is kept in the picture.
      const up = at?.z ?? 0;
      if (chase.level) {
        // Its own eyes: where it stands (or a little behind), looking level the way it faces.
        this.camera.position.set(x - fx * chase.distance, y - fy * chase.distance, up + chase.height);
        this.camera.lookAt(x + fx - fy * jolt.x * 0.5, y + fy + fx * jolt.x * 0.5, up + chase.height + jolt.y * 0.5);
      } else {
        this.camera.position.set(x - fx * back, y - fy * back, up + chase.height / this.zoom);
        this.camera.lookAt(x + fx * back * 1.5, y + fy * back * 1.5, up + 0.2);
      }
    } else if (this.camera instanceof THREE.PerspectiveCamera) {
      // It stands back from what it looks at, towards the bottom of the map, and looks up the board.
      const away = this.distance / this.zoom;
      this.camera.position.set(x, y - Math.sin(this.tilt) * away, Math.cos(this.tilt) * away);
      this.camera.lookAt(x, y, 0);
    } else {
      this.camera.position.x = x;
      this.camera.position.y = y;
    }
    // What is drawn standing up to face a chasing camera lies down again under one that looks from above.
    for (const visual of this.visuals.values()) if (visual.faces) visual.body.rotation.x = chase ? Math.PI / 2 : 0;
    // Mist and a roof belong to the world seen from inside; from above they would hide it.
    this.scene.fog = chase ? this.fog : null;
    if (this.ceiling) this.ceiling.visible = chase !== null;
    this.camera.updateMatrixWorld();
  }

  /** Sets what the camera takes in, from the size of the canvas, what is to be shown and the zoom. */
  private project(): void {
    if (this.chasing && this.chase) {
      // What it takes in is set by where it stands, not by the size of the map.
    } else if (this.camera instanceof THREE.PerspectiveCamera) {
      const reach = Math.tan((FOV * Math.PI) / 360);
      const [w, h] = [this.shows.x, this.shows.y];
      // Far enough to take in the height as it is foreshortened and the width at the near edge, which is the widest on screen.
      const near = (h / 2) * Math.sin(this.tilt);
      this.distance = Math.max(((h / 2) * Math.cos(this.tilt)) / reach, w / 2 / (reach * this.camera.aspect)) + near;
    } else {
      this.camera.left = -this.half.x;
      this.camera.right = this.half.x;
      this.camera.top = this.half.y;
      this.camera.bottom = -this.half.y;
      this.camera.zoom = this.zoom;
    }
    this.camera.updateProjectionMatrix();
  }

  /** How many cells are to be shown, across and down. */
  private shows = { x: 1, y: 1 };

  resize(): void {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    // Without a view the whole map shows, with a margin; with one, exactly `view` cells do.
    const view = this.game.camera?.view;
    const showW = view ? Math.min(view.width, this.width) : this.width + 1.2;
    const showH = view ? Math.min(view.height, this.height) : this.height + 1.2;
    this.shows = { x: showW, y: showH };
    const scale = Math.max(showW / w, showH / h);
    this.half = { x: (w * scale) / 2, y: (h * scale) / 2 };
    for (const camera of [this.flat, this.behind]) if (camera instanceof THREE.PerspectiveCamera) camera.aspect = w / h;
    this.behind?.updateProjectionMatrix();
    this.project();
    this.aim();
  }

  /** Where on the ground a pointer is: the scene's x and y of the point of the map's plane under it. */
  private ground(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const [nx, ny] = [((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1];
    const from = new THREE.Vector3(nx, ny, -1).unproject(this.camera);
    const to = new THREE.Vector3(nx, ny, 1).unproject(this.camera);
    // Looking straight down the line is upright and its x and y are the answer; leaning, it meets the ground further off.
    const t = to.z === from.z ? 0 : -from.z / (to.z - from.z);
    // A camera that looks toward the horizon can be pointed at the sky: that line never comes down, and the
    // place it would give lies behind the camera. It counts as far away the way it points, off any map.
    if (t < 0) return { x: from.x + (to.x - from.x) * 1e6, y: from.y + (to.y - from.y) * 1e6 };
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  }

  /** Where a place of the map is on the page, in client pixels: what `pointAt` undoes. */
  clientOf(point: Cell): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const seen = new THREE.Vector3(point.x + 0.5, this.height - point.y - 0.5, 0).project(this.camera);
    return { x: rect.left + ((seen.x + 1) / 2) * rect.width, y: rect.top + ((1 - seen.y) / 2) * rect.height };
  }

  /** How many entities are drawn as models now, and how many pictures have been cut from sheets to lay on shapes. */
  get modelsDrawn(): number {
    return [...this.visuals.values()].filter((visual) => visual.parts !== undefined && !visual.dying).length;
  }
  get texturesCut(): number {
    return this.tiles.size;
  }

  private readonly lost = new Set<string>();
  /** The sheets whose pictures could not be loaded, by name. */
  get lostSheets(): string[] {
    return [...this.lost].sort();
  }

  /** A sheet's whole picture, once it has loaded: for whoever draws from it beside the board (a face by a message). */
  pictureOf(name: string): { image: CanvasImageSource; width: number; height: number } | undefined {
    const image = this.sheets.get(name)?.texture.image as (CanvasImageSource & { width: number; height: number }) | undefined;
    return image && image.width > 0 ? { image, width: image.width, height: image.height } : undefined;
  }

  /** The sheets whose pictures are being drawn, by name. */
  get loadedSheets(): string[] {
    return [...this.sheets.keys()].sort();
  }

  /** The cell under a pointer position, or null when it is off the board. */
  cellAt(clientX: number, clientY: number): Cell | null {
    const point = this.ground(clientX, clientY);
    // An entity drawn away from its cell is clicked where it is seen; the nearest one under the pointer wins.
    const seen = this.lifted
      .filter((v) => Math.abs(point.x - v.x) <= v.half && Math.abs(point.y - v.y) <= v.tall)
      .reduce<{ cell: Cell; z: number } | null>((top, v) => (top && top.z >= v.z ? top : v), null);
    if (seen) return seen.cell;
    const cell = { x: Math.floor(point.x), y: Math.floor(this.height - point.y) };
    return cell.x >= 0 && cell.y >= 0 && cell.x < this.width && cell.y < this.height ? cell : null;
  }

  /**
   * Where a pointer is, in the units of `pos` (3 is the middle of column 3). A pointer beside the
   * board counts as at its nearest edge: a paddle follows a mouse that overshoots the wall.
   */
  pointAt(clientX: number, clientY: number): Cell {
    const point = this.ground(clientX, clientY);
    const within = (value: number, size: number) => Math.max(-0.5, Math.min(size - 0.5, value));
    return { x: within(point.x - 0.5, this.width), y: within(this.height - point.y - 0.5, this.height) };
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.disposed = true;
    // What was fading when the page was left has materials of its own, in no list below.
    for (const ghost of this.leaving) for (const { material } of ghost.materials) material.dispose();
    this.leaving = [];
    for (const visual of this.visuals.values()) this.settle(visual);
    this.materials.forEach((m) => m.dispose());
    this.lit.forEach((m) => m.dispose());
    this.flashes.forEach((m) => m.dispose());
    this.textured.forEach((m) => m.dispose());
    this.tiles.forEach((t) => t.dispose());
    this.written.forEach((w) => {
      w.material.map?.dispose();
      w.material.dispose();
    });
    this.pictures.forEach((m) => {
      m.map?.dispose();
      m.dispose();
    });
    this.sheets.forEach((sheet) => sheet.texture.dispose());
    this.renderer.dispose();
  }
}
