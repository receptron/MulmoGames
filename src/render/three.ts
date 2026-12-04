// Draws a grid game's state with three.js. It holds no game logic: give it a state and it shows
// it, easing each entity from where it was to where it is now. 2D is an orthographic camera
// looking straight down, so a 3D game changes the camera and the meshes, not this structure.
import * as THREE from "three";
import { resolveView, type ResolvedSprite, type ResolvedView } from "../engine.ts";
import type { Game } from "../schema.ts";
import { posOf, type Cell, type GameState } from "../types.ts";

type Visual = {
  group: THREE.Group;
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
};
type Sheet = { texture: THREE.Texture; columns: number; rows: number };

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
};

export class GridRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private readonly materials = new Map<string, THREE.MeshBasicMaterial>();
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
  private lifted: { cell: Cell; x: number; y: number; z: number; half: number }[] = [];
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
      const url = assetUrl?.(sheet.src);
      if (url) this.loadSheet(name, url, typeof sheet.cell === "number" ? [sheet.cell, sheet.cell] : sheet.cell, sheet.pixelated === true);
    }
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.camera.position.z = 50;
    this.scene.add(this.board);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.frame = requestAnimationFrame(this.tick);
  }

  private material(color: string): THREE.MeshBasicMaterial {
    let material = this.materials.get(color);
    if (!material) this.materials.set(color, (material = new THREE.MeshBasicMaterial({ color })));
    return material;
  }

  private loadSheet(name: string, url: string, [cellW, cellH]: [number, number], pixelated: boolean): void {
    new THREE.TextureLoader().load(url, (texture) => {
      if (this.disposed) return texture.dispose();
      const image = texture.image as { width: number; height: number };
      if (pixelated) {
        // Pixel art: no smoothing, and no mipmaps to blur one cell into the next.
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
      } else {
        // A painted picture, usually drawn smaller than it is: smoothed, with mipmaps so that it does not shimmer.
        texture.magFilter = THREE.LinearFilter;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      this.sheets.set(name, { texture, columns: Math.max(1, Math.floor(image.width / cellW)), rows: Math.max(1, Math.floor(image.height / cellH)) });
      // Redraw what is on screen, now with pictures.
      for (const visual of this.visuals.values()) if (!visual.dying) visual.signature = "";
      if (this.shown) this.setState(this.shown);
      this.onSheet?.();
    });
  }

  /** The material showing one cell of a sheet, or nothing while the sheet is not there (or has no such cell). */
  private picture(sheetName: string, frame: number): THREE.MeshBasicMaterial | undefined {
    const sheet = this.sheets.get(sheetName);
    if (!sheet || frame >= sheet.columns * sheet.rows) return undefined;
    const key = `${sheetName}#${frame}`;
    let material = this.pictures.get(key);
    if (!material) {
      const map = sheet.texture.clone();
      // A hair inside the cell on every side, so a neighbour's edge never shows through.
      const inset = 0.01;
      map.repeat.set((1 - 2 * inset) / sheet.columns, (1 - 2 * inset) / sheet.rows);
      map.offset.set(((frame % sheet.columns) + inset) / sheet.columns, 1 - (Math.floor(frame / sheet.columns) + 1 - inset) / sheet.rows);
      map.needsUpdate = true;
      // Pixels are either there or not, so cut out rather than blend: layers then sort by depth alone.
      this.pictures.set(key, (material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, name: key })));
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

  private worldOf(cell: Cell, layer: number): THREE.Vector3 {
    return new THREE.Vector3(cell.x + 0.5, this.height - cell.y - 0.5, layer);
  }

  private buildBoard(): void {
    this.board.clear();
    const theme = this.game.theme ?? {};
    const back = new THREE.Mesh(BOARD, this.material(theme.board ?? "#1f2335"));
    back.scale.set(this.width + 0.5, this.height + 0.5, 1);
    back.position.set(this.width / 2, this.height / 2, -2);
    this.board.add(back);
    // A scrolling map is covered by its own tiles; cell backgrounds would only double the meshes.
    if (this.game.camera) return;
    for (let x = 0; x < this.width; x++) {
      for (let y = 0; y < this.height; y++) {
        const cell = new THREE.Mesh(GEOMETRY.rounded, this.material(theme.cell ?? "#24283b"));
        cell.scale.set(0.94, 0.94, 1);
        cell.position.set(x + 0.5, y + 0.5, -1);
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
    const follow = this.game.camera?.follow;
    this.followId = follow ? (state.entities.find((e) => e.type === follow)?.id ?? null) : null;
    const alive = new Set<number>();
    this.lifted = [];
    for (const entity of state.entities) {
      const pos = posOf(entity);
      if (!pos) continue;
      alive.add(entity.id);
      const view = resolveView(this.game, state, entity);
      const signature = JSON.stringify(view);
      const target = this.worldOf(pos, view.layer);
      // y grows downward in a map and upward on screen; a lifted entity is also nearer, within its layer.
      if (view.lift) {
        target.add(new THREE.Vector3(view.lift.x, -view.lift.y, Math.min(view.lift.z, 9) * 0.09));
        this.lifted.push({ cell: { x: pos.x, y: pos.y }, x: target.x, y: target.y, z: target.z, half: view.size / 2 });
      }
      let visual = this.visuals.get(entity.id);
      if (!visual) {
        visual = {
          group: new THREE.Group(),
          signature: "",
          target,
          scale: instant ? 1 : 0,
          dying: false,
          dyingFor: 0,
          walkFrom: -1,
          walkedAt: -1,
          glides: false,
          pace: 0,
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
        visual.signature = signature;
        visual.group.clear();
        delete visual.sprite;
        // An entity of several cells is drawn over all of them; its place is its top-left cell.
        const wide = view.cells?.w ?? 1;
        const tall = view.cells?.h ?? 1;
        const middle = new THREE.Vector3((wide - 1) / 2, -(tall - 1) / 2, 0);
        const stretch = (mesh: THREE.Mesh, size: number) => mesh.scale.set(wide - 1 + size, tall - 1 + size, 1);
        const picture = view.sprite && this.picture(view.sprite.sheet, view.sprite.frames[0]!);
        if (view.sprite && picture) {
          const mesh = new THREE.Mesh(GEOMETRY.square, picture);
          stretch(mesh, view.size);
          mesh.position.copy(middle);
          visual.group.add(mesh);
          visual.sprite = { mesh, play: view.sprite };
        } else {
          const body = new THREE.Mesh(GEOMETRY[view.shape], this.material(view.color));
          stretch(body, view.size);
          body.position.copy(middle);
          visual.group.add(body);
          if (view.inner) {
            const inner = new THREE.Mesh(GEOMETRY[view.inner.shape], this.material(view.inner.color));
            inner.scale.setScalar(view.inner.size);
            inner.position.copy(middle).setZ(0.1);
            visual.group.add(inner);
          }
        }
        if (view.text) {
          const words = this.words(view.text.value, view.text.color);
          const mesh = new THREE.Mesh(GEOMETRY.square, words.material);
          // As tall as asked, and no wider than the entity.
          const height = Math.min(view.text.size, ((wide - 0.1) / words.aspect) * 1);
          mesh.scale.set(height * words.aspect, height, 1);
          mesh.position.copy(middle).setZ(0.2);
          visual.group.add(mesh);
        }
      }
    }
    for (const [id, visual] of this.visuals) {
      if (alive.has(id)) continue;
      if (instant) {
        this.scene.remove(visual.group);
        this.visuals.delete(id);
      } else this.vanish(visual);
    }
  }

  private vanish(visual: Visual): void {
    if (visual.dying) return;
    visual.dying = true;
    visual.dyingFor = 0;
    visual.group.position.z += 5;
    visual.target = visual.group.position.clone();
    // It flashes white as it goes: a shape as itself, a picture as its own outline.
    if (visual.sprite) visual.sprite.mesh.material = this.flash(visual.sprite.mesh.material as THREE.MeshBasicMaterial);
    else visual.group.children.forEach((child) => ((child as THREE.Mesh).material = FLASH));
  }

  /** The entity being dragged, and how far from its place it is drawn, in cells (y down). */
  private carried: { id: number; dx: number; dy: number } | null = null;

  /** Draws an entity away from its place while the pointer carries it; null puts it back. The state is not touched. */
  carry(carried: { id: number; dx: number; dy: number } | null): void {
    this.carried = carried;
  }

  /** The entity of an archetype (any, when none is named) whose middle is nearest a point, within most of a cell; in the units of `pos`. */
  entityNear(point: Cell, type: string | undefined): number | null {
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
      if (visual.walkFrom >= 0 && seconds - visual.walkedAt > WALK_GRACE) visual.walkFrom = -1;
      if (this.carried?.id === id) visual.group.position.set(visual.target.x + this.carried.dx, visual.target.y - this.carried.dy, visual.target.z + 1);
      if (visual.sprite) {
        const picture = this.picture(visual.sprite.play.sheet, this.frameOf(visual.sprite.play, seconds, visual.walkFrom));
        if (picture) visual.sprite.mesh.material = picture;
      }
      visual.scale += (1 - visual.scale) * (1 - Math.exp(-dt * 16));
      visual.group.scale.setScalar(Math.max(visual.scale, 0.001));
    }
    this.aim();
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  /** Points the camera: at the followed entity, held inside the map; or at the middle of a map that fits. */
  private aim(): void {
    const followed = this.followId === null ? undefined : this.visuals.get(this.followId);
    const along = (centre: number, half: number, size: number) => (size <= half * 2 ? size / 2 : Math.min(Math.max(centre, half), size - half));
    const at = followed?.group.position;
    this.camera.position.x = along(at?.x ?? this.width / 2, this.half.x, this.width);
    this.camera.position.y = along(at?.y ?? this.height / 2, this.half.y, this.height);
    this.camera.updateMatrixWorld();
  }

  resize(): void {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    // Without a camera the whole map shows, with a margin; with one, exactly `view` cells do.
    const view = this.game.camera?.view;
    const showW = view ? Math.min(view.width, this.width) : this.width + 1.2;
    const showH = view ? Math.min(view.height, this.height) : this.height + 1.2;
    const scale = Math.max(showW / w, showH / h);
    this.half = { x: (w * scale) / 2, y: (h * scale) / 2 };
    this.camera.left = -this.half.x;
    this.camera.right = this.half.x;
    this.camera.top = this.half.y;
    this.camera.bottom = -this.half.y;
    this.camera.updateProjectionMatrix();
    this.aim();
  }

  /** The sheets whose pictures are being drawn, by name. */
  get loadedSheets(): string[] {
    return [...this.sheets.keys()].sort();
  }

  /** The cell under a pointer position, or null when it is off the board. */
  cellAt(clientX: number, clientY: number): Cell | null {
    const rect = this.canvas.getBoundingClientRect();
    const point = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1, 0).unproject(this.camera);
    // An entity drawn away from its cell is clicked where it is seen; the nearest one under the pointer wins.
    const seen = this.lifted
      .filter((v) => Math.abs(point.x - v.x) <= v.half && Math.abs(point.y - v.y) <= v.half)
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
    const rect = this.canvas.getBoundingClientRect();
    const point = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1, 0).unproject(this.camera);
    const within = (value: number, size: number) => Math.max(-0.5, Math.min(size - 0.5, value));
    return { x: within(point.x - 0.5, this.width), y: within(this.height - point.y - 0.5, this.height) };
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.disposed = true;
    this.materials.forEach((m) => m.dispose());
    this.flashes.forEach((m) => m.dispose());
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
