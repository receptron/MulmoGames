import { expect, test } from "vitest";
import { cutout } from "../src/render/cutout.ts";

/** A picture of two cells side by side, each `size` square: a ground of one colour, and what `paint` puts on it. */
function picture(size: number, grounds: [number, number, number][], paint: (cell: number, x: number, y: number) => [number, number, number] | null) {
  const width = size * grounds.length;
  const pixels = new Uint8ClampedArray(width * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < width; x++) {
      const cell = Math.floor(x / size);
      // (A little noise, as a picture kept as JPEG has: the ground is never one number.)
      const noise = ((x * 7 + y * 13) % 9) - 4;
      const colour = paint(cell, x - cell * size, y) ?? grounds[cell]!.map((value) => Math.max(0, Math.min(255, value + noise)));
      pixels.set([...colour, 255], (y * width + x) * 4);
    }
  const alpha = (cell: number, x: number, y: number) => pixels[(y * width + cell * size + x) * 4 + 3];
  return { pixels, width, alpha };
}

test("the ground around a figure is cleared in every cell, by that cell's own colour, and what the ground cannot reach stays", () => {
  const size = 40;
  // A red square in the middle, and inside it a hole of the ground's own colour: an eye's white on a white ground.
  const made = picture(
    size,
    [
      [255, 0, 255],
      [250, 250, 250],
    ],
    (cell, x, y) => {
      const inside = x >= 10 && x < 30 && y >= 10 && y < 30;
      const hole = x >= 18 && x < 22 && y >= 18 && y < 22;
      if (!inside) return null;
      return hole ? (cell === 0 ? [255, 0, 255] : [250, 250, 250]) : [200, 30, 30];
    },
  );
  cutout(made.pixels, made.width, size, 2, 1);
  for (const cell of [0, 1]) {
    expect(made.alpha(cell, 0, 0)).toBe(0);
    expect(made.alpha(cell, 5, 20)).toBe(0);
    expect(made.alpha(cell, 39, 39)).toBe(0);
    expect(made.alpha(cell, 15, 15)).toBe(255);
    // The hole in the figure, which nothing reached: on white it may be an eye and stays; on magenta it is ground.
    expect(made.alpha(cell, 20, 20)).toBe(cell === 0 ? 0 : 255);
    // Its edge is the figure's own colour, far from the ground's: solid.
    expect(made.alpha(cell, 10, 10)).toBe(255);
  }
});

test("a figure that reaches the rim of its cell is kept, and a picture too small to cut is left alone", () => {
  const made = picture(40, [[255, 0, 255]], (_cell, x) => (x >= 15 && x < 25 ? [20, 60, 160] : null));
  cutout(made.pixels, made.width, 40, 1, 1);
  expect(made.alpha(0, 20, 0)).toBe(255);
  expect(made.alpha(0, 20, 39)).toBe(255);
  expect(made.alpha(0, 2, 20)).toBe(0);
  const tiny = new Uint8ClampedArray(2 * 2 * 4).fill(255);
  cutout(tiny, 2, 2, 1, 1);
  expect([...tiny].every((value) => value === 255)).toBe(true);
});
