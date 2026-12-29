import { boxOf, type Part, type Triangles } from './part';
import rules from './rules.json';

/** Where a piece of the surface is missing. */
export interface Gap {
  /** How far up the part, from 0 at the bottom to 1 at the top. */
  height: number;
}
type Point = [number, number, number];

const SAME_SPOT = rules.gaps.sameSpot; // of the part's size. Corners nearer than this are one
const LEAST = rules.gaps.least; // of the part's size squared. Smaller gaps come from rounding

/**
 * The largest hole in the surface of a part, or null when it is closed. Edges that have no neighbour are joined into groups, and
 * a group counts by the area it goes around. Triangles that only meet halfway along an edge go around nothing, so they are fine.
 */
export function gapIn(part: Part): Gap | null {
  const { min, max } = boxOf(part);
  const size = Math.hypot(...[0, 1, 2].map((k) => max[k]! - min[k]!));
  let worst: { area: number; z: number } | null = null;
  for (const { triangles } of part.bodies) {
    for (const loop of openEdges(triangles, size * SAME_SPOT)) {
      const [ox, oy, oz] = loop[0]![0];
      const sum: Point = [0, 0, 0];
      for (const [p, q] of loop) {
        const [a, b, c, d, e, f] = [p[0] - ox, p[1] - oy, p[2] - oz, q[0] - ox, q[1] - oy, q[2] - oz];
        sum[0] += (b * f - c * e) / 2;
        sum[1] += (c * d - a * f) / 2;
        sum[2] += (a * e - b * d) / 2;
      }
      const area = Math.hypot(...sum);
      if (area > size * size * LEAST && area > (worst?.area ?? 0)) worst = { area, z: loop.reduce((s, [p]) => s + p[2], 0) / loop.length };
    }
  }
  return worst && { height: (worst.z - min[2]) / (max[2] - min[2] || 1) };
}

/** The edges that no other triangle runs back along, in groups that hang together. */
function openEdges(t: Triangles, same: number): [Point, Point][][] {
  const spots = new Map<string, number>();
  const points: Point[] = [];
  const spotAt = (i: number) => {
    const key = `${Math.round(t[i]! / same)},${Math.round(t[i + 1]! / same)},${Math.round(t[i + 2]! / same)}`;
    let spot = spots.get(key);
    if (spot === undefined) {
      spots.set(key, (spot = points.length));
      points.push([t[i]!, t[i + 1]!, t[i + 2]!]);
    }
    return spot;
  };
  const open = new Map<string, { from: number; to: number; count: number }>();
  for (let i = 0; i < t.length; i += 9) {
    const corners = [spotAt(i), spotAt(i + 3), spotAt(i + 6)];
    corners.forEach((from, k) => {
      const to = corners[(k + 1) % 3]!;
      if (from === to) return;
      const back = open.get(`${to} ${from}`);
      if (back) {
        if (!--back.count) open.delete(`${to} ${from}`);
        return;
      }
      const own = open.get(`${from} ${to}`);
      if (own) own.count++;
      else open.set(`${from} ${to}`, { from, to, count: 1 });
    });
  }
  const parent = new Map<number, number>();
  const root = (a: number): number => {
    let r = a;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(a, r);
    return r;
  };
  for (const { from, to } of open.values()) parent.set(root(from), root(to));
  const groups = new Map<number, [Point, Point][]>();
  for (const { from, to, count } of open.values()) {
    const group = groups.get(root(from)) ?? [];
    for (let i = 0; i < count; i++) group.push([points[from]!, points[to]!]);
    groups.set(root(from), group);
  }
  return [...groups.values()];
}
