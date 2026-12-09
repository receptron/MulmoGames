/**
 * The plain ground behind each figure of a picture, made see-through.
 *
 * A picture somebody generated has no transparency: a figure stands on one flat colour. For every cell of
 * the sheet, the colour of the cell's rim is taken as that ground, and everything of about that colour
 * that can be reached from the rim is cleared — so the white of an eye stays on a white ground, since
 * nothing reaches it. On a vivid ground (magenta), what the figure shuts in is cleared as well. The edge left is softened by how near each pixel on it is to the ground's colour.
 *
 * Arithmetic on pixels alone (RGBA, row by row): no canvas here, so a test can run it.
 */

/** How far a colour may be from the ground's (the largest difference of a channel) and still be ground. */
const NEAR = 56;
/** How far apart a ground's channels are for it to be a colour no figure wears, and how near to it what is shut in must be. */
const VIVID = 120;
const SAME = 40;

function middle(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[values.length >> 1] ?? 0;
}

export function cutout(pixels: Uint8ClampedArray, width: number, height: number, columns: number, rows: number): void {
  const cellWidth = Math.floor(width / columns);
  const cellHeight = Math.floor(height / rows);
  if (cellWidth < 3 || cellHeight < 3) return;
  const cleared = new Uint8Array(width * height);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const left = column * cellWidth;
      const top = row * cellHeight;
      // (The last cell of a row and of a column takes what the division left over.)
      const right = column === columns - 1 ? width : left + cellWidth;
      const bottom = row === rows - 1 ? height : top + cellHeight;
      const rim: number[] = [];
      for (let x = left; x < right; x++) rim.push(top * width + x, (bottom - 1) * width + x);
      for (let y = top + 1; y < bottom - 1; y++) rim.push(y * width + left, y * width + right - 1);
      const ground = [0, 1, 2].map((channel) => middle(rim.map((at) => pixels[at * 4 + channel]!)));
      const far = (at: number) =>
        Math.max(Math.abs(pixels[at * 4]! - ground[0]!), Math.abs(pixels[at * 4 + 1]! - ground[1]!), Math.abs(pixels[at * 4 + 2]! - ground[2]!));
      const queue: number[] = [];
      const reach = (at: number) => {
        if (cleared[at] === 0 && far(at) <= NEAR) {
          cleared[at] = 1;
          queue.push(at);
        }
      };
      const spread = () => {
        while (queue.length > 0) {
          const at = queue.pop()!;
          const x = at % width;
          const y = (at - x) / width;
          if (x > left) reach(at - 1);
          if (x < right - 1) reach(at + 1);
          if (y > top) reach(at - width);
          if (y < bottom - 1) reach(at + width);
        }
      };
      for (const at of rim) reach(at);
      spread();
      // A ground of a vivid colour (the magenta such a picture is asked for on) is nothing a figure wears: what is
      // shut in by the figure — between an arm and a side, among tentacles — is cleared too, where it is that colour.
      if (Math.max(...ground) - Math.min(...ground) >= VIVID) {
        for (let y = top; y < bottom; y++)
          for (let x = left; x < right; x++) {
            const at = y * width + x;
            if (cleared[at] === 0 && far(at) <= SAME) {
              cleared[at] = 1;
              queue.push(at);
            }
          }
        spread();
      }
      // The edge: the two pixels nearest what was cleared are part ground (a picture is never sharp). Each takes
      // the colour four pixels in from the ground, and the outer one is as solid as it is far from the ground's
      // colour — so no rim of the ground stays around the figure.
      const WAYS = [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const;
      const within = (x: number, y: number) => x >= left && x < right && y >= top && y < bottom;
      const edge: { at: number; depth: number; dx: number; dy: number }[] = [];
      const depths = new Map<number, number>();
      for (const depth of [1, 2]) {
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            const at = y * width + x;
            if (cleared[at] === 1 || depths.has(at)) continue;
            const way = WAYS.find(([dx, dy]) => {
              if (!within(x + dx, y + dy)) return false;
              const beside = at + dx + dy * width;
              return depth === 1 ? cleared[beside] === 1 : depths.get(beside) === 1;
            });
            if (way) edge.push({ at, depth, dx: way[0], dy: way[1] });
          }
        }
        for (const one of edge) if (one.depth === depth) depths.set(one.at, depth);
      }
      const solid = edge.map(({ at }) => Math.round((255 * Math.min(far(at), NEAR * 2)) / (NEAR * 2)));
      const colours = edge.map(({ at, depth, dx, dy }) => {
        const x = at % width;
        const y = (at - x) / width;
        let from = at;
        // (As far in as the figure goes that way: a thin limb has less than four pixels.)
        for (let step = 1; step <= 4 - depth; step++) {
          const next = at - step * (dx + dy * width);
          if (!within(x - step * dx, y - step * dy) || cleared[next] === 1) break;
          from = next;
        }
        return [pixels[from * 4]!, pixels[from * 4 + 1]!, pixels[from * 4 + 2]!];
      });
      edge.forEach(({ at, depth }, index) => {
        pixels.set(colours[index]!, at * 4);
        if (depth === 1) pixels[at * 4 + 3] = Math.min(pixels[at * 4 + 3]!, solid[index]!);
      });
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) if (cleared[y * width + x] === 1) pixels[(y * width + x) * 4 + 3] = 0;
    }
  }
}
