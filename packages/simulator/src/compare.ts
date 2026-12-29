import { boxOf, type Box, type HeightMap, type Point, type Post, type Triangles } from '@metal-made/toolpath';
import { inUpright } from './solids';
import { stockMesh } from './stock-mesh';
import type { Comparison, Cuts, View } from './types';
import rules from './rules.json';

const CLOSE = rules.compare.close;
const TOO_THICK = rules.compare.tooThick;
const HALVINGS = rules.compare.halvings;
const FURTHEST = rules.compare.furthest; // anything further off counts as this far
const BUCKET = 1;
const NEARBY = rules.compare.nearby;
const TIE = 1e-9;
const HELD = rules.compare.held; // the first bit above where the part is held can't be judged on a grid

/** Finds how far a point is from the surface of the part. */
class Surface {
  private readonly buckets = new Map<number, number[]>();
  private readonly box: Box;
  private readonly n: Point;

  constructor(private readonly t: Triangles) {
    this.box = boxOf(t);
    this.n = [0, 1, 2].map((k) => Math.floor((this.box[k + 3]! - this.box[k]!) / BUCKET) + 1) as Point;
    for (let i = 0; i < t.length; i += 9) {
      const [low, high] = [Math.min, Math.max].map((pick) => [0, 1, 2].map((k) => this.bucket(k, pick(t[i + k]!, t[i + k + 3]!, t[i + k + 6]!)))) as [Point, Point];
      this.each(low, high, (key) => {
        const own = this.buckets.get(key);
        if (own) own.push(i);
        else this.buckets.set(key, [i]);
      });
    }
  }

  private bucket(axis: number, v: number): number {
    return Math.floor((v - this.box[axis]!) / BUCKET);
  }
  private each(low: Point, high: Point, found: (key: number) => void): void {
    const [a, b, c] = [0, 1, 2].map((k) => [Math.max(0, low[k]!), Math.min(this.n[k]! - 1, high[k]!)] as const) as [readonly [number, number], readonly [number, number], readonly [number, number]];
    for (let z = c[0]; z <= c[1]; z++) for (let y = b[0]; y <= b[1]; y++) for (let x = a[0]; x <= a[1]; x++) found((z * this.n[1] + y) * this.n[0] + x);
  }

  /** How far a point is from the part, above zero outside it, and which way is out there. */
  nearest(p: Point): { distance: number; out: Point } {
    let best = FURTHEST ** 2;
    let facing = 1;
    let steepest = 0;
    let closest = -1;
    // look nearby first, because most points lie close to the surface
    for (let reach = NEARBY; ; reach *= 2) {
      const [low, high] = [-reach, reach].map((d) => p.map((v, k) => this.bucket(k, v + d))) as [Point, Point];
      this.each(low, high, (key) => {
        for (const i of this.buckets.get(key) ?? []) {
          const { d2, along } = this.toTriangle(p, i);
          if (d2 > best + TIE) continue;
          // at an edge several faces are as near, and the one that looks at the point most directly knows the side
          if (d2 < best - TIE || Math.abs(along) > steepest) [facing, steepest, closest] = [along < 0 ? -1 : 1, Math.abs(along), i];
          best = Math.min(best, d2);
        }
      });
      if (best <= reach ** 2 || reach >= FURTHEST) return { distance: facing * Math.sqrt(best), out: closest < 0 ? [0, 0, 1] : this.normal(closest) };
    }
  }

  private normal(i: number): Point {
    const { t } = this;
    const [u, v] = [3, 6].map((q) => [0, 1, 2].map((k) => t[i + q + k]! - t[i + k]!)) as [Point, Point];
    const n: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...n) || 1;
    return [n[0] / length, n[1] / length, n[2] / length];
  }

  private toTriangle([px, py, pz]: Point, i: number): { d2: number; along: number } {
    const { t } = this;
    const [ax, ay, az] = [t[i]!, t[i + 1]!, t[i + 2]!];
    const [ux, uy, uz] = [t[i + 3]! - ax, t[i + 4]! - ay, t[i + 5]! - az];
    const [vx, vy, vz] = [t[i + 6]! - ax, t[i + 7]! - ay, t[i + 8]! - az];
    const [wx, wy, wz] = [px - ax, py - ay, pz - az];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const n2 = nx * nx + ny * ny + nz * nz;
    if (!n2) return { d2: Infinity, along: 0 };
    const along = (wx * nx + wy * ny + wz * nz) / Math.sqrt(n2);
    const v = ((uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz) / n2;
    const u = ((wy * vz - wz * vy) * nx + (wz * vx - wx * vz) * ny + (wx * vy - wy * vx) * nz) / n2;
    if (u >= 0 && v >= 0 && u + v <= 1) return { d2: along * along, along };
    const toEdge = (ex: number, ey: number, ez: number, qx: number, qy: number, qz: number) => {
      const s = Math.max(0, Math.min(1, (qx * ex + qy * ey + qz * ez) / (ex * ex + ey * ey + ez * ez || 1)));
      return (qx - s * ex) ** 2 + (qy - s * ey) ** 2 + (qz - s * ez) ** 2;
    };
    const d2 = Math.min(toEdge(ux, uy, uz, wx, wy, wz), toEdge(vx, vy, vz, wx, wy, wz), toEdge(vx - ux, vy - uy, vz - uz, wx - ux, wy - uy, wz - uz));
    return { d2, along };
  }
}

/** Holds what is left of the blank against the design. What lies below the part, and a post that grows into it, is sawn off later and is left out. */
export function compare(part: Triangles, stock: Box, cuts: Omit<Cuts, 'views'> & { views: (View & { fine?: HeightMap })[] }, cell: number, post: Post | null = null, bar = false): Comparison {
  const mesh = stockMesh(stock, cuts, Math.max(stock[3] - stock[0], stock[4] - stock[1], stock[5] - stock[2]) / cell, bar);
  const { positions: p, indices } = mesh;
  const surface = new Surface(part);
  const bottom = boxOf(part)[2] + HELD;
  const stands = (x: number, y: number, z: number) =>
    inUpright(stock, bar, x, y, z) &&
    cuts.views.every(({ pose, heights, fine = heights }) => fine.isOver(pose, x, y, z)) &&
    cuts.barrels.every((b) => b.over(x, y, z) > 0);
  /** The mesh is only as good as its cells, so the edge of the cut is looked up again, straight out from the part. */
  const measure = (at: Point): number => {
    const { distance, out } = surface.nearest(at);
    const standsAt = (d: number) => stands(at[0] + out[0] * (d - distance), at[1] + out[1] * (d - distance), at[2] + out[2] * (d - distance));
    let [low, high] = [distance - cell, distance + cell];
    if (!standsAt(low) || standsAt(high)) return distance;
    for (let i = 0; i < HALVINGS; i++) {
      const middle = (low + high) / 2;
      if (standsAt(middle)) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  };
  const held = (x: number, y: number, z: number) =>
    z < bottom || (post !== null && z < post.box[5] + HELD && x > post.box[0] - HELD && x < post.box[3] + HELD && y > post.box[1] - HELD && y < post.box[4] + HELD && post.box[5] > bottom);
  const off = new Float32Array(p.length / 3);
  for (let i = 0; i < off.length; i++) off[i] = held(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!) ? NaN : measure([p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!]);

  let all = 0;
  let near = 0;
  let thick = 0;
  let most = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const left = (off[a]! + off[b]! + off[c]!) / 3;
    if (Number.isNaN(left)) continue;
    const [u, v] = [b, c].map((q) => [0, 1, 2].map((k) => p[q * 3 + k]! - p[a * 3 + k]!)) as [Point, Point];
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    all += area;
    if (Math.abs(left) < CLOSE) near += area;
    if (left > TOO_THICK) thick += area;
    most = Math.max(most, left);
  }
  return { mesh, off, most, share: all ? near / all : 1, close: CLOSE, thick: all ? thick / all : 0, tooThick: TOO_THICK };
}
