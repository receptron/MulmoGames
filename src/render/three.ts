// Draws a grid game's state with three.js. It holds no game logic: give it a state and it shows
// it, easing each entity from where it was to where it is now. 2D is an orthographic camera
// looking straight down, so a 3D game changes the camera and the meshes, not this structure.
import * as THREE from "three";
import { resolveView, type ResolvedView } from "../engine.ts";
import type { Game } from "../schema.ts";
import { posOf, type Cell, type GameState } from "../types.ts";

type Visual = { group: THREE.Group; signature: string; target: THREE.Vector3; scale: number; dying: boolean; dyingFor: number };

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

  private readonly canvas: HTMLCanvasElement;
  private readonly game: Game;

  constructor(canvas: HTMLCanvasElement, game: Game) {
    this.canvas = canvas;
    this.game = game;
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
    for (const entity of state.entities) {
      const pos = posOf(entity);
      if (!pos) continue;
      alive.add(entity.id);
      const view = resolveView(this.game, state, entity);
      const signature = JSON.stringify(view);
      const target = this.worldOf(pos, view.layer);
      let visual = this.visuals.get(entity.id);
      if (!visual) {
        visual = { group: new THREE.Group(), signature: "", target, scale: instant ? 1 : 0, dying: false, dyingFor: 0 };
        visual.group.position.copy(target);
        this.scene.add(visual.group);
        this.visuals.set(entity.id, visual);
      }
      visual.dying = false;
      visual.target = target;
      if (instant) visual.group.position.copy(target);
      if (visual.signature !== signature) {
        visual.signature = signature;
        visual.group.clear();
        const body = new THREE.Mesh(GEOMETRY[view.shape], this.material(view.color));
        body.scale.setScalar(view.size);
        visual.group.add(body);
        if (view.inner) {
          const inner = new THREE.Mesh(GEOMETRY[view.inner.shape], this.material(view.inner.color));
          inner.scale.setScalar(view.inner.size);
          inner.position.z = 0.1;
          visual.group.add(inner);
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
    visual.group.children.forEach((child) => ((child as THREE.Mesh).material = FLASH));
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
      visual.group.position.lerp(visual.target, ease);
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

  /** The cell under a pointer position, or null when it is off the board. */
  cellAt(clientX: number, clientY: number): Cell | null {
    const rect = this.canvas.getBoundingClientRect();
    const point = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1, 0).unproject(this.camera);
    const cell = { x: Math.floor(point.x), y: Math.floor(this.height - point.y) };
    return cell.x >= 0 && cell.y >= 0 && cell.x < this.width && cell.y < this.height ? cell : null;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.materials.forEach((m) => m.dispose());
    this.renderer.dispose();
  }
}
