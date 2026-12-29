import type { HeightMap, Point } from '@metal-made/toolpath';
import rules from './rules.json';

const TOUCH = rules.rub.touch;
/** Less than this is a ridge that the grid may have made up. */
const LEAST_HEIGHT = rules.rub.leastHeight;

/**
 * How high the stock stands against the smooth shank of a tool that moves from one point to another, or 0 when nothing does.
 * It looks at a shank as wide as the cutter. A wider one collides instead.
 */
export function rub(heights: HeightMap, a: Point, b: Point, radius: number, cuttingLength: number, stands: (x: number, y: number, z: number) => boolean): number {
  const { cell, x0, y0, nx, ny, h } = heights;
  const from = Math.max(a[2], b[2]) + cuttingLength;
  const reach = radius + TOUCH;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const span = (k: 0 | 1, start: number, n: number) => [Math.max(0, Math.floor((Math.min(a[k], b[k]) - reach - start) / cell)), Math.min(n - 1, Math.floor((Math.max(a[k], b[k]) + reach - start) / cell))] as const;
  const [i0, i1] = span(0, x0, nx);
  const [j0, j1] = span(1, y0, ny);
  let most = 0;
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const top = h[j * nx + i]!;
      if (top - from < Math.max(LEAST_HEIGHT, most)) continue;
      const [x, y] = [x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell];
      const t = length2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length2)) : 0;
      const [ax, ay] = [x - a[0] - dx * t, y - a[1] - dy * t];
      const away = Math.hypot(ax, ay);
      if (away > reach) continue;
      // a wall also stands one cell further out. A sliver thinner than that may only be there because of the grid
      const [bx, by] = away ? [x + (ax / away) * cell, y + (ay / away) * cell] : [x, y];
      let height = 0;
      for (let z = from + cell / 2; z < top; z += cell) if (stands(x, y, z) && stands(bx, by, z)) height += cell;
      if (height >= LEAST_HEIGHT) most = Math.max(most, height);
    }
  return most;
}
