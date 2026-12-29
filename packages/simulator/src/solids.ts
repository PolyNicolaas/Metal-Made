import type { Solid } from '@metal-made/catalog';
import type { Box, Point } from '@metal-made/toolpath';
import rules from './rules.json';

const AROUND = rules.solids.around;
const ACROSS = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] } as const; // two axes across, then the one along

export const inBox = (b: Box, x: number, y: number, z: number) => x > b[0] && x < b[3] && y > b[1] && y < b[4] && z > b[2] && z < b[5];
/** The same for something round that stands upright, as wide as the box. The simulator doesn't borrow this from the planner, so that one mistake can't hide in both. */
export const inUpright = (b: Box, round: boolean | undefined, x: number, y: number, z: number) => inBox(b, x, y, z) && (!round || 2 * Math.hypot(x - (b[0] + b[3]) / 2, y - (b[1] + b[4]) / 2) < b[3] - b[0]);
export const cornersOf = (b: Box): Point[] => Array.from({ length: 8 }, (_, i) => [b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]]);
export const ring = (radius: number, n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [Math.cos((i * 2 * Math.PI) / n) * radius, Math.sin((i * 2 * Math.PI) / n) * radius]);

export function inSolid(s: Solid, x: number, y: number, z: number): boolean {
  if (s.shape === 'box') return x > s.min[0] && x < s.max[0] && y > s.min[1] && y < s.max[1] && z > s.min[2] && z < s.max[2];
  const along = s.axis === 'x' ? x : s.axis === 'y' ? y : z;
  return along >= s.from && along < s.to && x * x + y * y + z * z - along * along < s.radius * s.radius;
}

/** Points on the outside that stick out furthest. */
export function outline(s: Solid): Point[] {
  if (s.shape === 'box') return cornersOf([...s.min, ...s.max]);
  const [u, v, w] = ACROSS[s.axis];
  return [s.from, s.to].flatMap((end) =>
    ring(s.radius, AROUND).map(([a, b]) => {
      const p: Point = [0, 0, 0];
      p[u] = a;
      p[v] = b;
      p[w] = end;
      return p;
    }),
  );
}

/** Spots over the shape as seen along Z, with where it starts and ends along Z. Only for shapes that stand along Z. */
export function footprint(s: Solid): { from: number; to: number; spots: [number, number][] } {
  if (s.shape === 'box') {
    const spots: [number, number][] = [];
    for (const f of [0, 0.25, 0.5, 0.75, 1]) for (const g of [0, 0.25, 0.5, 0.75, 1]) spots.push([s.min[0] + f * (s.max[0] - s.min[0]), s.min[1] + g * (s.max[1] - s.min[1])]);
    return { from: s.min[2], to: s.max[2], spots };
  }
  if (s.axis !== 'z') throw new Error('A spindle shape must stand along Z');
  return { from: s.from, to: s.to, spots: [[0, 0], ...ring(s.radius * 0.55, 8), ...ring(s.radius, 16)] };
}
