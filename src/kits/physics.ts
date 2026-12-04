// The physics kit: bodies that move freely, in cells and seconds. A body is an entity with a
// `body` component; its `pos` is then any number, not only a whole cell.
//
//   body  { w, h }            its box, a cell by a cell unless given; it sits on the bottom of its
//                             cell, centred, where a standing sprite is drawn
//         { mass }            bodies that both have a mass push each other apart and share speed
//         { bounce }          how much speed it keeps when it hits something (0 none, 1 all)
//         { gravity }         how strongly the world's gravity pulls it (1 by default, 0 floats)
//         { accel, airAccel } how fast `drive` changes its speed, on the ground and in the air
//         { friction }        how fast it slows down on the ground when nothing drives it
//         { maxFall }         its top falling speed
//         { kinematic: true } it goes where its `vel` says and nothing stops it: a moving
//                             platform. Other bodies stand on it and are carried along.
//   vel   { x, y }            cells per second; y grows downward
//   drive                     the sideways speed it is trying to reach (a number), or absent
//
// What stops a body: `solid` things (the whole cell), `oneWay` things (their top only, and only
// from above), kinematic bodies, and the sides of the map. It may leave through the top and fall
// out of the bottom.
//
// The kit writes back `grounded`, `air` (ticks since it last stood on something) and `standing`
// (the id of the kinematic body under it). It moves nothing by itself: a rule calls
// `physics.step`, usually on `tick`. One step is one tick of the game's clock, cut into as many
// smaller steps as it takes for nothing to move more than a part of a cell at a time.
import { z } from "zod";
import { select } from "../core.ts";
import { beat, defineAction, defineFunction, emit, evalExpr, expr, type Ctx } from "../registry.ts";
import { GameScriptError, isCell, isEntity, posOf, type Cell, type Entity } from "../types.ts";

/** No body moves further than this in one sub-step, so none passes through a wall or another body. */
const REACH = 0.3;
/** Positions and speeds are kept to this fraction, so states stay short and equal on every machine. */
const GRAIN = 4096;
const EDGE = 1e-6;
/** Slower than this after a bounce, a body comes to rest. */
const REST = 1.5;

type Box = { x: number; y: number; w: number; h: number };
type Side = "left" | "right" | "up" | "down";
type Spec = Record<string, unknown>;
type World = { ctx: Ctx; solid: Map<number, Entity[]>; oneWay: Map<number, Entity[]>; kinematic: Entity[] };

const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", up: "down", down: "up" };
const key = (x: number, y: number) => x * 1000 + y;
const fine = (n: number) => Math.round(n * GRAIN) / GRAIN;
const specOf = (entity: Entity): Spec | null => (typeof entity.c.body === "object" && entity.c.body !== null ? (entity.c.body as Spec) : null);
const num = (spec: Spec | null, name: string, fallback: number) => (typeof spec?.[name] === "number" ? (spec[name] as number) : fallback);
const velOf = (entity: Entity): Cell => (isCell(entity.c.vel) ? { x: entity.c.vel.x, y: entity.c.vel.y } : { x: 0, y: 0 });

function boxAt(entity: Entity, pos: Cell): Box {
  const spec = specOf(entity);
  const [w, h] = [num(spec, "w", 1), num(spec, "h", 1)];
  return { x: pos.x + (1 - w) / 2, y: pos.y + 1 - h, w, h };
}
const boxOf = (entity: Entity): Box => boxAt(entity, posOf(entity)!);
const overlap = (a: Box, b: Box, by = EDGE) => a.x + a.w > b.x + by && b.x + b.w > a.x + by && a.y + a.h > b.y + by && b.y + b.h > a.y + by;

function worldOf(ctx: Ctx): World {
  const world: World = { ctx, solid: new Map(), oneWay: new Map(), kinematic: [] };
  for (const e of ctx.state.entities) {
    const pos = posOf(e);
    if (!pos) continue;
    if (specOf(e)?.kinematic === true) world.kinematic.push(e);
    for (const name of ["solid", "oneWay"] as const) {
      if (e.c[name] !== true || specOf(e)) continue;
      const list = world[name].get(key(pos.x, pos.y));
      if (list) list.push(e);
      else world[name].set(key(pos.x, pos.y), [e]);
    }
  }
  return world;
}

/** What a box is stopped by. One-way things count only for a box coming down that was above them before. */
function blockers(world: World, self: Entity, box: Box, wasBottom: number | null): { entity: Entity; box: Box }[] {
  const out: { entity: Entity; box: Box }[] = [];
  for (let cx = Math.floor(box.x + EDGE); cx <= Math.ceil(box.x + box.w - EDGE) - 1; cx++) {
    for (let cy = Math.floor(box.y + EDGE); cy <= Math.ceil(box.y + box.h - EDGE) - 1; cy++) {
      for (const entity of world.solid.get(key(cx, cy)) ?? []) out.push({ entity, box: { x: cx, y: cy, w: 1, h: 1 } });
      if (wasBottom !== null && wasBottom <= cy + EDGE)
        for (const entity of world.oneWay.get(key(cx, cy)) ?? []) out.push({ entity, box: { x: cx, y: cy, w: 1, h: 1 } });
    }
  }
  for (const entity of world.kinematic) if (entity.id !== self.id && overlap(box, boxOf(entity))) out.push({ entity, box: boxOf(entity) });
  return out;
}

/** Moves a body along one axis as far as it can go. Returns what stopped it, if anything did. */
function slide(world: World, body: Entity, axis: "x" | "y", by: number): { side: Side; into: Entity[] } | null {
  if (by === 0) return null;
  const from = posOf(body)!;
  const before = boxAt(body, from);
  const to = { ...from, [axis]: from[axis] + by };
  const box = boxAt(body, to);
  const hit = blockers(world, body, box, axis === "y" && by > 0 ? before.y + before.h : null);
  const side: Side = axis === "x" ? (by > 0 ? "right" : "left") : by > 0 ? "down" : "up";
  const width = world.ctx.state.width;
  const wall = axis === "x" && (box.x < 0 || box.x + box.w > width);
  if (hit.length === 0 && !wall) {
    body.c.pos = to;
    return null;
  }
  // Back to the nearest face of what is in the way.
  const size = axis === "x" ? box.w : box.h;
  const offset = axis === "x" ? box.x - to.x : box.y - to.y;
  let edge = by > 0 ? Infinity : -Infinity;
  for (const other of hit) edge = by > 0 ? Math.min(edge, other.box[axis]) : Math.max(edge, other.box[axis] + (axis === "x" ? other.box.w : other.box.h));
  if (wall) edge = by > 0 ? Math.min(edge, width) : Math.max(edge, 0);
  const stop = (by > 0 ? edge - size : edge) - offset;
  // Never further than it set out to go, and never backward past where it was.
  body.c.pos = { ...from, [axis]: by > 0 ? Math.max(from[axis], Math.min(to[axis], stop)) : Math.min(from[axis], Math.max(to[axis], stop)) };
  const centre = box.x + box.w / 2;
  const into = hit.sort((a, b) => Math.abs(a.box.x + a.box.w / 2 - centre) - Math.abs(b.box.x + b.box.w / 2 - centre)).map((other) => other.entity);
  return { side, into };
}

/** Where `b` is, seen from `a`, judged by how they stood before they met. */
function sideOf(a: Box, b: Box, wasA: Box, wasB: Box): Side {
  if (wasA.y + wasA.h <= wasB.y + EDGE) return "down";
  if (wasB.y + wasB.h <= wasA.y + EDGE) return "up";
  if (wasA.x + wasA.w <= wasB.x + EDGE) return "right";
  if (wasB.x + wasB.w <= wasA.x + EDGE) return "left";
  const dx = Math.min(a.x + a.w - b.x, b.x + b.w - a.x);
  const dy = Math.min(a.y + a.h - b.y, b.y + b.h - a.y);
  if (dy <= dx) return a.y + a.h / 2 <= b.y + b.h / 2 ? "down" : "up";
  return a.x + a.w / 2 <= b.x + b.w / 2 ? "right" : "left";
}

defineFunction("vec", (_ctx, [x, y]) => {
  if (typeof x !== "number" || typeof y !== "number") throw new GameScriptError(`vec(x, y) needs two numbers, got ${JSON.stringify([x, y])}`);
  return { x, y };
});

/** touching(entity, what, slack?): the entities of `what` whose box overlaps the entity's by more than `slack` of a cell. */
defineFunction("touching", (ctx, [entity, what, slack]) => {
  if (!isEntity(entity) || !posOf(entity)) return [];
  const box = boxOf(entity);
  const by = typeof slack === "number" ? slack : 0.15;
  return select(ctx, what).filter((other) => posOf(other) !== undefined && other.id !== entity.id && overlap(box, boxOf(other), by));
});

defineAction("physics.step", z.object({ gravity: expr.optional() }).strict(), (ctx, params, scope) => {
  const gravity = params.gravity === undefined ? 0 : evalExpr(ctx, params.gravity, scope);
  if (typeof gravity !== "number")
    throw new GameScriptError(`'physics.step.gravity' must be a number of cells per second per second, got ${JSON.stringify(gravity)}`);
  if (!ctx.game.clock) throw new GameScriptError("'physics.step' needs the game to have a clock: one step is one tick of it");
  const dt = 1 / ctx.game.clock.ticksPerSecond;
  const world = worldOf(ctx);
  const bodies = ctx.state.entities.filter((e) => specOf(e) && posOf(e) && specOf(e)!.kinematic !== true);
  const before = JSON.stringify([...bodies, ...world.kinematic].map((e) => e.c.pos));
  const was = new Map(bodies.map((e) => [e.id, boxOf(e)]));

  // Platforms first; whoever stands on one goes with it.
  const carried = new Map<number, Cell>();
  for (const platform of world.kinematic) {
    const vel = velOf(platform);
    const from = posOf(platform)!;
    const to = { x: fine(from.x + vel.x * dt), y: fine(from.y + vel.y * dt) };
    platform.c.pos = to;
    carried.set(platform.id, { x: to.x - from.x, y: to.y - from.y });
  }
  for (const body of bodies) {
    const ride = typeof body.c.standing === "number" ? carried.get(body.c.standing) : undefined;
    if (!ride) continue;
    slide(world, body, "x", ride.x);
    body.c.pos = { x: posOf(body)!.x, y: posOf(body)!.y + ride.y };
  }

  for (const body of bodies) {
    const spec = specOf(body)!;
    const vel = velOf(body);
    const onGround = body.c.grounded === true;
    // The motor: toward the speed it is driven at; with no drive, the ground slows it.
    const drive = typeof body.c.drive === "number" ? body.c.drive : null;
    const rate = drive !== null ? (onGround ? num(spec, "accel", 40) : num(spec, "airAccel", num(spec, "accel", 40))) : onGround ? num(spec, "friction", 0) : 0;
    const want = drive ?? 0;
    vel.x = vel.x < want ? Math.min(want, vel.x + rate * dt) : Math.max(want, vel.x - rate * dt);
    vel.y = Math.min(vel.y + gravity * num(spec, "gravity", 1) * dt, num(spec, "maxFall", 30));
    const bounce = num(spec, "bounce", 0);
    const steps = Math.max(1, Math.ceil((Math.max(Math.abs(vel.x), Math.abs(vel.y)) * dt) / REACH));
    let grounded = false;
    let standing: number | null = null;
    const reported = new Set<Side>();
    for (let i = 0; i < steps; i++) {
      for (const axis of ["x", "y"] as const) {
        const speed = vel[axis];
        const hit = slide(world, body, axis, (speed * dt) / steps);
        if (axis === "y") grounded = false;
        if (!hit) continue;
        vel[axis] = Math.abs(speed) * bounce > REST ? -speed * bounce : 0;
        if (hit.side === "down" && vel.y === 0) {
          grounded = true;
          standing = hit.into.find((e) => specOf(e)?.kinematic === true)?.id ?? null;
        }
        // Standing still is not news: a landing is reported, a bumped head, a wall run into.
        if (reported.has(hit.side) || (hit.side === "down" && onGround) || Math.abs(speed) < EDGE) continue;
        reported.add(hit.side);
        emit(ctx, { type: "physics.hit", entity: body, side: hit.side, into: hit.into, speed: fine(Math.abs(speed)) });
      }
    }
    body.c.vel = { x: fine(vel.x), y: fine(vel.y) };
    body.c.pos = { x: fine(posOf(body)!.x), y: fine(posOf(body)!.y) };
    body.c.grounded = grounded;
    body.c.standing = standing;
    body.c.air = grounded ? 0 : (typeof body.c.air === "number" ? body.c.air : 0) + 1;
  }

  // Bodies against each other. Every meeting is reported, both ways round; the two are pushed
  // apart only when both have a mass.
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const [a, b] = [bodies[i]!, bodies[j]!];
      const [boxA, boxB] = [boxOf(a), boxOf(b)];
      if (!overlap(boxA, boxB)) continue;
      const side = sideOf(boxA, boxB, was.get(a.id)!, was.get(b.id)!);
      const [massA, massB] = [num(specOf(a), "mass", 0), num(specOf(b), "mass", 0)];
      if (massA > 0 && massB > 0) {
        const axis = side === "left" || side === "right" ? "x" : "y";
        const sign = side === "right" || side === "down" ? 1 : -1;
        const depth =
          axis === "x" ? Math.min(boxA.x + boxA.w - boxB.x, boxB.x + boxB.w - boxA.x) : Math.min(boxA.y + boxA.h - boxB.y, boxB.y + boxB.h - boxA.y);
        // The lighter one gives way more; what a wall will not let one give, the other gives instead.
        const shareA = massB / (massA + massB);
        const startA = posOf(a)![axis];
        slide(world, a, axis, -sign * depth * shareA);
        const gaveA = Math.abs(posOf(a)![axis] - startA);
        const startB = posOf(b)![axis];
        slide(world, b, axis, sign * (depth - gaveA));
        const gaveB = Math.abs(posOf(b)![axis] - startB);
        if (gaveA + gaveB < depth - EDGE) slide(world, a, axis, -sign * (depth - gaveA - gaveB));
        const [velA, velB] = [velOf(a), velOf(b)];
        if ((velA[axis] - velB[axis]) * sign > 0) {
          const shared = (massA * velA[axis] + massB * velB[axis]) / (massA + massB);
          velA[axis] = fine(shared);
          velB[axis] = fine(shared);
          a.c.vel = velA;
          b.c.vel = velB;
        }
        // The one on top is standing on the other.
        const upper = side === "down" ? a : side === "up" ? b : null;
        if (upper) {
          upper.c.grounded = true;
          upper.c.air = 0;
        }
        for (const e of [a, b]) e.c.pos = { x: fine(posOf(e)!.x), y: fine(posOf(e)!.y) };
      }
      emit(ctx, { type: "physics.contact", entity: a, other: b, side });
      emit(ctx, { type: "physics.contact", entity: b, other: a, side: OPPOSITE[side] });
    }
  }
  if (JSON.stringify([...bodies, ...world.kinematic].map((e) => e.c.pos)) !== before) beat(ctx);
});
