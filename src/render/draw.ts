// Pictures a script draws: a sheet whose cells are lists of shapes instead of an image file. Everything here is a
// look: the simulation never sees it. A cell is 100 units wide whatever its size in pixels, and as tall as its
// proportions make it; (0, 0) is its top-left corner, y down.
import type { Game } from "../schema.ts";

type Sheets = NonNullable<Game["assets"]>["sheets"];
export type DrawnSheet = Extract<Sheets[string], { draw: unknown }>;
type Shape = DrawnSheet["draw"][number][number];
type Paint = NonNullable<Shape["fill"]>;

export const cellOf = (sheet: { cell: number | [number, number] }): [number, number] =>
  typeof sheet.cell === "number" ? [sheet.cell, sheet.cell] : sheet.cell;

/** How a drawn sheet's cells are laid on its one picture: as near a square as they go. */
export function gridOf(frames: number): { columns: number; rows: number } {
  const columns = Math.max(1, Math.ceil(Math.sqrt(frames)));
  return { columns, rows: Math.max(1, Math.ceil(frames / columns)) };
}

function paintOf(ctx: CanvasRenderingContext2D, paint: Paint): string | CanvasGradient {
  if (typeof paint === "string") return paint;
  const gradient =
    "around" in paint
      ? ctx.createRadialGradient(paint.around[0], paint.around[1], 0, paint.around[0], paint.around[1], paint.radius)
      : ctx.createLinearGradient(paint.from[0], paint.from[1], paint.to[0], paint.to[1]);
  paint.colors.forEach((color, at) => gradient.addColorStop(at / (paint.colors.length - 1), color));
  return gradient;
}

/** The middle a shape turns about when it names none: its own for those that have one, the cell's otherwise. */
function middleOf(shape: Shape, height: number): [number, number] {
  if (shape.rect) return [shape.rect[0] + shape.rect[2] / 2, shape.rect[1] + shape.rect[3] / 2];
  if (shape.circle) return [shape.circle[0], shape.circle[1]];
  if (shape.ellipse) return [shape.ellipse[0], shape.ellipse[1]];
  if (shape.text !== undefined && shape.at) return shape.at;
  return [50, height / 2];
}

function outline(shape: Shape): Path2D | null {
  const path = new Path2D();
  if (shape.rect) {
    const [x, y, w, h] = shape.rect;
    if (shape.round) path.roundRect(x, y, w, h, Math.min(shape.round, w / 2, h / 2));
    else path.rect(x, y, w, h);
    return path;
  }
  if (shape.circle) {
    path.arc(shape.circle[0], shape.circle[1], shape.circle[2], 0, Math.PI * 2);
    return path;
  }
  if (shape.ellipse) {
    path.ellipse(shape.ellipse[0], shape.ellipse[1], shape.ellipse[2], shape.ellipse[3], 0, 0, Math.PI * 2);
    return path;
  }
  const points = shape.polygon ?? shape.line;
  if (points) {
    path.moveTo(points[0]!, points[1]!);
    for (let at = 2; at + 1 < points.length; at += 2) path.lineTo(points[at]!, points[at + 1]!);
    if (shape.polygon) path.closePath();
    return path;
  }
  if (shape.path !== undefined) return new Path2D(shape.path);
  return null;
}

function drawable(shape: Shape): Path2D | null {
  try {
    return outline(shape);
  } catch {
    return null;
  }
}

/** One cell's shapes, in order, onto a context whose origin is the cell's corner and whose unit is a pixel. */
export function drawFrame(ctx: CanvasRenderingContext2D, shapes: readonly Shape[], width: number, height: number): void {
  const unit = width / 100;
  const tall = height / unit;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.scale(unit, unit);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const shape of shapes) {
    ctx.save();
    ctx.globalAlpha = shape.opacity ?? 1;
    if (shape.turn) {
      const [x, y] = shape.about ?? middleOf(shape, tall);
      ctx.translate(x, y);
      ctx.rotate((shape.turn * Math.PI) / 180);
      ctx.translate(-x, -y);
    }
    const lined = shape.line !== undefined;
    // A line is only ever stroked; anything else is filled unless it says only how it is outlined.
    const fill = lined ? undefined : (shape.fill ?? (shape.stroke ? undefined : "#ffffff"));
    const stroke = shape.stroke ?? (lined ? "#ffffff" : undefined);
    if (shape.text !== undefined && shape.at) {
      ctx.font = `${shape.bold ? "700 " : ""}${shape.size ?? 10}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.textAlign = shape.align ?? "center";
      ctx.textBaseline = "middle";
      if (stroke) {
        ctx.strokeStyle = paintOf(ctx, stroke);
        ctx.lineWidth = shape.width ?? 1;
        ctx.strokeText(shape.text, shape.at[0], shape.at[1]);
      }
      ctx.fillStyle = paintOf(ctx, fill ?? "#ffffff");
      ctx.fillText(shape.text, shape.at[0], shape.at[1]);
    } else {
      // A shape a canvas will not draw is left out: the rest of the picture is still shown.
      const path = drawable(shape);
      if (path) {
        if (fill) {
          ctx.fillStyle = paintOf(ctx, fill);
          ctx.fill(path);
        }
        if (stroke) {
          ctx.strokeStyle = paintOf(ctx, stroke);
          ctx.lineWidth = shape.width ?? 1;
          ctx.stroke(path);
        }
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

/** A drawn sheet as one picture, its cells side by side as an image file's are. */
export function drawSheet(sheet: DrawnSheet): { canvas: HTMLCanvasElement; columns: number; rows: number; cell: [number, number] } {
  const cell = cellOf(sheet);
  const { columns, rows } = gridOf(sheet.draw.length);
  const canvas = document.createElement("canvas");
  canvas.width = columns * cell[0];
  canvas.height = rows * cell[1];
  const ctx = canvas.getContext("2d")!;
  sheet.draw.forEach((shapes, at) => {
    ctx.save();
    ctx.translate((at % columns) * cell[0], Math.floor(at / columns) * cell[1]);
    drawFrame(ctx, shapes, cell[0], cell[1]);
    ctx.restore();
  });
  return { canvas, columns, rows, cell };
}
