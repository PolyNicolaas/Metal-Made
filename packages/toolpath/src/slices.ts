import { grow, isSpeck, point, union, type Shape } from './flat';
import type { Point, Triangles } from './geometry';
import rules from './rules.json';

const JUST_ABOVE = rules.slices.justAbove;
const HAIRLINE = rules.slices.hairline;
const FLAT = 0.99999;
const LEVEL_SLACK = rules.slices.levelSlack;
const UPWARD = 1e-7;

/** The piece of a polygon above (or, with sign -1, below) a height. */
function cutAt(polygon: Point[], z: number, sign: 1 | -1): Point[] {
  const out: Point[] = [];
  polygon.forEach((a, k) => {
    const b = polygon[(k + 1) % polygon.length]!;
    const da = sign * (a[2] - z);
    const db = sign * (b[2] - z);
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const [p, q] = a[2] < b[2] ? [a, b] : [b, a]; // always from below, so neighbours agree exactly
      const t = (z - p[2]) / (q[2] - p[2]);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, z]);
    }
  });
  return out;
}

/**
 * What the part covers above each height, seen from the tool. Any solid point above a height has an
 * upward face over it, so only upward faces are needed. Heights must run from high to low.
 */
export function shadowsAt(triangles: Triangles, heights: number[]): Map<number, Shape> {
  const t = triangles;
  const upward: { at: number; low: number; high: number }[] = [];
  for (let i = 0; i < t.length; i += 9) {
    const nz = (t[i + 3]! - t[i]!) * (t[i + 7]! - t[i + 1]!) - (t[i + 4]! - t[i + 1]!) * (t[i + 6]! - t[i]!);
    if (nz > UPWARD) upward.push({ at: i, low: Math.min(t[i + 2]!, t[i + 5]!, t[i + 8]!), high: Math.max(t[i + 2]!, t[i + 5]!, t[i + 8]!) });
  }
  const out = new Map<number, Shape>();
  let covered: Shape = [];
  let closed: Shape = [];
  let above = Infinity;
  for (const height of heights) {
    const z = height + JUST_ABOVE;
    const added: Shape = [];
    for (const { at, low, high } of upward) {
      if (high <= z || low >= above) continue;
      let polygon = [0, 3, 6].map((k): Point => [t[at + k]!, t[at + k + 1]!, t[at + k + 2]!]);
      if (low < z) polygon = cutAt(polygon, z, 1);
      if (high > above) polygon = cutAt(polygon, above, -1);
      if (polygon.length < 3) continue;
      const path = polygon.map((p) => point(p[0], p[1]));
      if (!isSpeck(path)) added.push(path);
    }
    if (added.length) {
      covered = union(added, covered);
      closed = grow(grow(covered, HAIRLINE), -HAIRLINE); // on a copy, so rounding never adds up
    }
    out.set(height, closed);
    above = z;
  }
  return out;
}

export interface FlatFace {
  z: number;
  shape: Shape;
}

/** Faces that lie square to the tool, from high to low. */
export function flatFaces(triangles: Triangles, low: number, high: number): FlatFace[] {
  const t = triangles;
  const faces = new Map<number, FlatFace & { area: number }>();
  for (let i = 0; i < t.length; i += 9) {
    const [ux, uy, uz] = [t[i + 3]! - t[i]!, t[i + 4]! - t[i + 1]!, t[i + 5]! - t[i + 2]!];
    const [vx, vy, vz] = [t[i + 6]! - t[i]!, t[i + 7]! - t[i + 1]!, t[i + 8]! - t[i + 2]!];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(nx, ny, nz);
    if (!(nz / length > FLAT)) continue;
    const z = Math.round(((t[i + 2]! + t[i + 5]! + t[i + 8]!) / 3) * 100) / 100;
    if (z < low - LEVEL_SLACK || z > high + LEVEL_SLACK) continue;
    const face = faces.get(z) ?? { z, area: 0, shape: [] };
    face.area += length / 2;
    face.shape.push([0, 3, 6].map((k) => point(t[i + k]!, t[i + k + 1]!)));
    faces.set(z, face);
  }
  return [...faces.values()]
    .filter((f) => f.area > rules.smallestFlat)
    .sort((a, b) => b.z - a.z)
    .slice(0, rules.maxFlats);
}
