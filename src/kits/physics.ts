// The physics kit: bodies that move freely, in cells and seconds. A body is an entity with a
// `body` component; its `pos` is then any number, not only a whole cell.
//
//   body  { w, h }            its box, a cell by a cell unless given; it sits on the bottom of its
//                             cell, centred, where a standing sprite is drawn
//         { middle: true }    its box sits in the middle of its cell instead: a world seen from above,
//                             where no side is down
//         { mass }            bodies that both have a mass push each other apart and share speed
//         { bounce }          how much speed it keeps when it hits something (0 none, 1 all)
//         { gravity }         how strongly the world's gravity pulls it (1 by default, 0 floats)
//         { accel, airAccel } how fast `drive` changes its speed, on the ground and in the air
//         { friction }        how fast it slows down on the ground when nothing drives it
//         { maxFall }         its top falling speed (nothing at all goes faster than 60 cells a second)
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
import { select, sine } from "../core.ts";
import { beat, beginKit, defineAction, defineEvents, defineFunction, emit, evalExpr, expr, type Ctx } from "../registry.ts";
import { MulmoGameScriptError, isCell, isEntity, posOf, type Cell, type Entity } from "../types.ts";

beginKit("physics");
defineEvents("physics.hit", "physics.contact");

/** No body moves further than this in one sub-step, so none passes through a wall or another body. */
const REACH = 0.3;
/** Positions and speeds are kept to this fraction, so states stay short and equal on every machine. */
const GRAIN = 4096;
const EDGE = 1e-6;
/** No body goes faster than this many cells a second, whatever a script sets. */
const TOP_SPEED = 60;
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
  return { x: pos.x + (1 - w) / 2, y: pos.y + (spec?.middle === true ? (1 - h) / 2 : 1 - h), w, h };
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
  if (typeof x !== "number" || typeof y !== "number") throw new MulmoGameScriptError(`vec(x, y) needs two numbers, got ${JSON.stringify([x, y])}`);
  return { x, y };
});

/** touching(entity, what, slack?): the entities of `what` whose box overlaps the entity's by more than `slack` of a cell. */
defineFunction("touching", (ctx, [entity, what, slack]) => {
  if (!isEntity(entity) || !posOf(entity)) return [];
  const box = boxOf(entity);
  const by = typeof slack === "number" ? slack : 0.15;
  return select(ctx, what).filter((other) => posOf(other) !== undefined && other.id !== entity.id && overlap(box, boxOf(other), by));
});

/** No ray is followed further than this many cells. */
const FAR = 64;

/**
 * ray(from, angle, reach, what?): what a straight line meets first — a shot, or a look to see whether something is in
 * view. It sets out from `from` (an entity, from the middle of its box and never meeting itself; or a place in the
 * units of `pos`) the way `angle` points (radians, like a view's `angle`: 0 is right, a quarter turn is down) and goes
 * at most `reach` cells. It stops at the first `solid` thing or the first body among `what` (every body when left
 * out), whichever is nearer. The answer is { hit, x, y, distance }: the entity met or null, where the line ended (in
 * the units of `pos`), and how far that is.
 */
defineFunction("ray", (ctx, [from, angle, reach, what, through]) => {
  const self = isEntity(from) ? from : null;
  const start = self ? posOf(self) : isCell(from) ? from : undefined;
  if (!start || typeof angle !== "number" || !Number.isFinite(angle) || typeof reach !== "number" || !(reach >= 0))
    throw new MulmoGameScriptError(`ray(from, angle, reach) needs an entity or a place, an angle and a distance, got ${JSON.stringify([from, angle, reach])}`);
  const most = Math.min(reach, FAR);
  // In the space of boxes, where a cell reaches from its number to the next: the middle of cell 3 is 3.5.
  const origin = self && specOf(self) ? { x: boxOf(self).x + boxOf(self).w / 2, y: boxOf(self).y + boxOf(self).h / 2 } : { x: start.x + 0.5, y: start.y + 0.5 };
  const dir = { x: sine(angle + Math.PI / 2), y: sine(angle) };
  let best: { entity: Entity | null; t: number } = { entity: null, t: most };
  // `through`: things the line passes as if they were not there, solid or a body — glass for a look, a fence for a shot.
  const passed =
    through === undefined || through === null
      ? null
      : new Set((Array.isArray(through) ? through : [through]).flatMap((some) => select(ctx, some)).map((e) => e.id));
  // Bodies: where the line enters each one's box.
  const bodies = what === undefined || what === null ? ctx.state.entities : select(ctx, what);
  for (const body of bodies) {
    if (body.id === self?.id || passed?.has(body.id) || !specOf(body) || !posOf(body)) continue;
    const box = boxOf(body);
    let [enter, leave] = [0, best.t];
    for (const axis of ["x", "y"] as const) {
      const [low, high] = axis === "x" ? [box.x, box.x + box.w] : [box.y, box.y + box.h];
      if (dir[axis] === 0) {
        if (origin[axis] < low || origin[axis] > high) enter = Infinity;
        continue;
      }
      const [a, b] = [(low - origin[axis]) / dir[axis], (high - origin[axis]) / dir[axis]];
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter <= leave && enter < best.t) best = { entity: body, t: enter };
  }
  // Solid things: cell after cell along the line, as far as the nearest body found.
  const solid = worldOf(ctx).solid;
  const cell = { x: Math.floor(origin.x), y: Math.floor(origin.y) };
  const step = { x: dir.x > 0 ? 1 : -1, y: dir.y > 0 ? 1 : -1 };
  // How far along the line the next wall of cells is crossed, in x and in y.
  const next = {
    x: dir.x === 0 ? Infinity : ((dir.x > 0 ? cell.x + 1 : cell.x) - origin.x) / dir.x,
    y: dir.y === 0 ? Infinity : ((dir.y > 0 ? cell.y + 1 : cell.y) - origin.y) / dir.y,
  };
  const across = { x: dir.x === 0 ? Infinity : Math.abs(1 / dir.x), y: dir.y === 0 ? Infinity : Math.abs(1 / dir.y) };
  let t = 0;
  for (let crossed = 0; crossed <= 2 * FAR + 2 && t < best.t; crossed++) {
    const inside = crossed > 0 ? solid.get(key(cell.x, cell.y))?.find((e) => !passed?.has(e.id)) : undefined;
    if (inside) {
      best = { entity: inside, t };
      break;
    }
    const axis = next.x <= next.y ? "x" : "y";
    t = next[axis];
    next[axis] += across[axis];
    cell[axis] += step[axis];
  }
  const end = Math.max(0, Math.min(best.t, most));
  return { hit: best.entity, x: fine(origin.x + dir.x * end - 0.5), y: fine(origin.y + dir.y * end - 0.5), distance: fine(end) };
});

defineAction("physics.step", z.object({ gravity: expr.optional() }).strict(), (ctx, params, scope) => {
  const gravity = params.gravity === undefined ? 0 : evalExpr(ctx, params.gravity, scope);
  if (typeof gravity !== "number")
    throw new MulmoGameScriptError(`'physics.step.gravity' must be a number of cells per second per second, got ${JSON.stringify(gravity)}`);
  if (!ctx.game.clock) throw new MulmoGameScriptError("'physics.step' needs the game to have a clock: one step is one tick of it");
  const dt = 1 / ctx.game.clock.ticksPerSecond;
  const world = worldOf(ctx);
  const bodies = ctx.state.entities.filter((e) => specOf(e) && posOf(e) && specOf(e)!.kinematic !== true);
  const before = JSON.stringify([...bodies, ...world.kinematic].map((e) => e.c.pos));

  // Platforms first; whoever stands on one goes with it.
  const carried = new Map<number, Cell>();
  for (const platform of world.kinematic) {
    const vel = velOf(platform);
    for (const axis of ["x", "y"] as const) vel[axis] = Number.isFinite(vel[axis]) ? Math.max(-TOP_SPEED, Math.min(TOP_SPEED, vel[axis])) : 0;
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

  // Every body's speed for this tick: its motor, then gravity.
  type Moving = { body: Entity; vel: Cell; bounce: number; onGround: boolean; grounded: boolean; standing: number | null; reported: Set<Side> };
  const moving: Moving[] = bodies.map((body) => {
    const spec = specOf(body)!;
    const vel = velOf(body);
    const onGround = body.c.grounded === true;
    // The motor: toward the speed it is driven at; with no drive, the ground slows it.
    const drive = typeof body.c.drive === "number" && Number.isFinite(body.c.drive) ? body.c.drive : null;
    const rate = drive !== null ? (onGround ? num(spec, "accel", 40) : num(spec, "airAccel", num(spec, "accel", 40))) : onGround ? num(spec, "friction", 0) : 0;
    const want = drive ?? 0;
    vel.x = vel.x < want ? Math.min(want, vel.x + rate * dt) : Math.max(want, vel.x - rate * dt);
    vel.y = Math.min(vel.y + gravity * num(spec, "gravity", 1) * dt, num(spec, "maxFall", 30));
    // Whatever a script asks for, nothing goes faster than TOP_SPEED: the work of a step stays bounded.
    for (const axis of ["x", "y"] as const) vel[axis] = Number.isFinite(vel[axis]) ? Math.max(-TOP_SPEED, Math.min(TOP_SPEED, vel[axis])) : 0;
    return { body, vel, bounce: num(spec, "bounce", 0), onGround, grounded: false, standing: null, reported: new Set() };
  });

  // All bodies advance together, a sub-step at a time, and are set against each other after each:
  // a fast body cannot be past another before the two are compared.
  const fastest = Math.max(0, ...moving.flatMap((m) => [Math.abs(m.vel.x), Math.abs(m.vel.y)]));
  const steps = Math.max(1, Math.ceil((fastest * dt) / REACH));
  const met = new Set<string>();
  for (let i = 0; i < steps; i++) {
    const was = new Map(bodies.map((e) => [e.id, boxOf(e)]));
    for (const m of moving) {
      for (const axis of ["x", "y"] as const) {
        const speed = m.vel[axis];
        if (speed === 0) continue;
        // Moving up or down, it is in the air until something below says otherwise.
        if (axis === "y") m.grounded = false;
        const hit = slide(world, m.body, axis, (speed * dt) / steps);
        if (!hit) continue;
        m.vel[axis] = Math.abs(speed) * m.bounce > REST ? -speed * m.bounce : 0;
        if (hit.side === "down" && m.vel.y === 0) {
          m.grounded = true;
          m.standing = hit.into.find((e) => specOf(e)?.kinematic === true)?.id ?? null;
        }
        // Standing still is not news: a landing is reported, a bumped head, a wall run into.
        if (m.reported.has(hit.side) || (hit.side === "down" && m.onGround)) continue;
        m.reported.add(hit.side);
        emit(ctx, { type: "physics.hit", entity: m.body, side: hit.side, into: hit.into, speed: fine(Math.abs(speed)) });
      }
    }
    // Bodies against each other. Every meeting is reported once a tick, both ways round; the two
    // are pushed apart only when both have a mass.
    for (let j = 0; j < moving.length; j++) {
      for (let k = j + 1; k < moving.length; k++) {
        const [ma, mb] = [moving[j]!, moving[k]!];
        const [a, b] = [ma.body, mb.body];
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
          const startA = posOf(a)![axis];
          slide(world, a, axis, (-sign * depth * massB) / (massA + massB));
          const gaveA = Math.abs(posOf(a)![axis] - startA);
          const startB = posOf(b)![axis];
          slide(world, b, axis, sign * (depth - gaveA));
          const gaveB = Math.abs(posOf(b)![axis] - startB);
          if (gaveA + gaveB < depth - EDGE) slide(world, a, axis, -sign * (depth - gaveA - gaveB));
          if ((ma.vel[axis] - mb.vel[axis]) * sign > 0) {
            const shared = (massA * ma.vel[axis] + massB * mb.vel[axis]) / (massA + massB);
            ma.vel[axis] = shared;
            mb.vel[axis] = shared;
          }
          // The one on top is standing on the other.
          const upper = side === "down" ? ma : side === "up" ? mb : null;
          if (upper && upper.vel.y >= 0) upper.grounded = true;
        }
        const pair = `${a.id},${b.id}`;
        if (met.has(pair)) continue;
        met.add(pair);
        emit(ctx, { type: "physics.contact", entity: a, other: b, side });
        emit(ctx, { type: "physics.contact", entity: b, other: a, side: OPPOSITE[side] });
      }
    }
  }
  for (const m of moving) {
    const { body } = m;
    body.c.vel = { x: fine(m.vel.x), y: fine(m.vel.y) };
    body.c.pos = { x: fine(posOf(body)!.x), y: fine(posOf(body)!.y) };
    body.c.grounded = m.grounded;
    body.c.standing = m.standing;
    body.c.air = m.grounded ? 0 : (typeof body.c.air === "number" ? body.c.air : 0) + 1;
  }
  if (JSON.stringify([...bodies, ...world.kinematic].map((e) => e.c.pos)) !== before) beat(ctx);
});
