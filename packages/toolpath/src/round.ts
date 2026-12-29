import { coarser, point, type Shape, type XY } from './flat';
import type { Box, Triangles } from './geometry';
import { riseOf } from './tip';
import rules from './rules.json';

const BUCKET = 0.5;
const UPWARD = 1e-7;
const LEVEL = 1e-9;
const MOST_LOOKS = rules.round.mostLooks;
const CLOSE = rules.round.close;
const TOLERANCE = rules.round.tolerance;
const NOTHING = -Infinity;

interface Face {
  /** Corners as x, y, z, seen from the tool. */
  at: number[];
  top: number;
  /** The rectangle around it: lowest X and Y, then highest. */
  around: [number, number, number, number];
  /** Straight out from the face. */
  out: [number, number, number];
}

/** How low a tool with a round end can come over a part, worked out from the part's own triangles. */
export class RoundReach {
  private readonly buckets = new Map<number, Face[]>();
  private readonly x0: number;
  private readonly y0: number;
  private readonly nx: number;
  private readonly ny: number;
  private readonly heights: Float64Array;
  /** For each line of the grid, the last two spots found on either side of the outline: how far along they are, and how high the tip is held there. */
  private readonly crossed = new Map<number, { a: number; low: number; held: number; high: number; free: number }>();

  constructor(
    triangles: Triangles,
    box: Box,
    private readonly radius: number,
    private readonly cell: number,
  ) {
    const reach = radius + 2 * cell;
    [this.x0, this.y0] = [box[0] - reach, box[1] - reach];
    this.nx = Math.ceil((box[3] + reach - this.x0) / cell) + 1;
    this.ny = Math.ceil((box[4] + reach - this.y0) / cell) + 1;
    this.sort(triangles);
    this.heights = new Float64Array(this.nx * this.ny);
    for (let k = 0; k < this.heights.length; k++) this.heights[k] = this.lowest(...this.spot(k));
  }

  /** The lowest its tip can be here without cutting into the part, or -Infinity where the part is out of its way. */
  lowest(x: number, y: number): number {
    let best = NOTHING;
    for (const face of this.buckets.get(this.bucketOf(x, y)) ?? []) {
      // no face holds the tip higher than its own highest corner, and the highest come first
      if (face.top <= best) break;
      const [x0, y0, x1, y1] = face.around;
      const [dx, dy] = [Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)];
      const away2 = dx * dx + dy * dy;
      // most faces are too far off to matter, which is quicker to see than how high they hold the tip
      if (away2 >= this.radius * this.radius || face.top - riseOf(this.radius, Math.sqrt(away2), true) <= best) continue;
      best = Math.max(best, this.over(face, x, y));
    }
    return best;
  }

  /** Where the middle of the tool may not come with its tip at this height. */
  keepOff(z: number): Shape {
    return this.outline(z);
  }

  private spot(k: number): XY {
    return [this.x0 + (k % this.nx) * this.cell, this.y0 + Math.floor(k / this.nx) * this.cell];
  }
  private bucketOf(x: number, y: number): number {
    return Math.floor((y - this.y0) / BUCKET) * 100_000 + Math.floor((x - this.x0) / BUCKET);
  }

  /** Any solid point has an upward face over it, so only those can be touched first. */
  private sort(t: Triangles): void {
    for (let i = 0; i < t.length; i += 9) {
      const at = Array.from(t.subarray(i, i + 9));
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = at as [number, number, number, number, number, number, number, number, number];
      const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
      if (n[2] <= UPWARD) continue;
      const size = Math.hypot(...n);
      const around: Face['around'] = [Math.min(ax, bx, cx), Math.min(ay, by, cy), Math.max(ax, bx, cx), Math.max(ay, by, cy)];
      const face: Face = { at, top: Math.max(az, bz, cz), around, out: [n[0] / size, n[1] / size, n[2] / size] };
      const [low, high] = [[around[0] - this.radius, around[1] - this.radius], [around[2] + this.radius, around[3] + this.radius]] as [XY, XY];
      for (let y = Math.floor((low[1] - this.y0) / BUCKET); y <= Math.floor((high[1] - this.y0) / BUCKET); y++)
        for (let x = Math.floor((low[0] - this.x0) / BUCKET); x <= Math.floor((high[0] - this.x0) / BUCKET); x++) {
          const key = y * 100_000 + x;
          const own = this.buckets.get(key);
          if (own) own.push(face);
          else this.buckets.set(key, [face]);
        }
    }
    for (const own of this.buckets.values()) own.sort((a, b) => b.top - a.top);
  }

  /** How high one face holds the tip: by its inside, one of its edges or one of its corners. */
  private over({ at, out }: Face, x: number, y: number): number {
    const r = this.radius;
    const [ax, ay, az] = [at[0]!, at[1]!, at[2]!];
    const [ux, uy, vx, vy] = [at[3]! - ax, at[4]! - ay, at[6]! - ax, at[7]! - ay];
    const [px, py] = [x - r * out[0] - ax, y - r * out[1] - ay];
    const d = ux * vy - uy * vx;
    const u = (px * vy - py * vx) / d;
    const v = (ux * py - uy * px) / d;
    if (u >= 0 && v >= 0 && u + v <= 1) return az + u * (at[5]! - az) + v * (at[8]! - az) + r * out[2] - r;
    let best = NOTHING;
    for (let i = 0; i < 9; i += 3) {
      const j = (i + 3) % 9;
      const [qx, qy, qz] = [at[i]!, at[i + 1]!, at[i + 2]!];
      const away = Math.hypot(x - qx, y - qy);
      if (away < r) best = Math.max(best, qz - riseOf(r, away, true));
      const [dx, dy, dz] = [at[j]! - qx, at[j + 1]! - qy, at[j + 2]! - qz];
      const length = Math.hypot(dx, dy);
      if (length < LEVEL) continue;
      const beside = ((x - qx) * dy - (y - qy) * dx) / length;
      if (Math.abs(beside) >= r) continue;
      // cut along the edge, the round end is a smaller circle that rests on a sloping line
      const circle = Math.sqrt(r * r - beside * beside);
      const slope = dz / length;
      const tilt = Math.hypot(1, slope);
      const along = ((x - qx) * dx + (y - qy) * dy) / length + (circle * slope) / tilt;
      if (along >= 0 && along <= length) best = Math.max(best, qz + slope * along + circle / tilt - r);
    }
    return best;
  }

  /** Follows the edge between where the tip can be this low and where it can't. */
  private outline(z: number): Shape {
    const { nx, ny, heights } = this;
    const next = new Map<number, number>();
    const inside = (k: number) => heights[k]! > z;
    // an edge of the grid is known by its lower spot, and by whether it goes along Y
    const [along, up] = [(k: number) => k * 2, (k: number) => k * 2 + 1];
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const k = j * nx + i;
        const first = heights[k]! > z;
        if (heights[k + 1]! > z === first && heights[k + nx]! > z === first && heights[k + 1 + nx]! > z === first) continue;
        const corners = [k, k + 1, k + 1 + nx, k + nx].map(inside);
        const edges = [along(k), up(k + 1), along(k + nx), up(k)];
        // going around the tool's room keeps the part on the left, as every shape has it
        const starts = [0, 1, 2, 3].filter((c) => corners[c] && !corners[(c + 1) % 4]);
        for (const c of starts) {
          let e = (c + 1) % 4;
          while (!(!corners[e] && corners[(e + 1) % 4])) e = (e + 1) % 4;
          next.set(edges[c]!, edges[e]!);
        }
      }
    const loops: Shape = [];
    while (next.size) {
      const loop: Shape[number] = [];
      let edge = next.keys().next().value as number;
      for (let to = next.get(edge); to !== undefined; to = next.get(edge)) {
        loop.push(point(...this.crossing(edge, z)));
        next.delete(edge);
        edge = to;
      }
      if (loop.length > 2) loops.push(loop);
    }
    return loops.length ? coarser(loops, TOLERANCE) : [];
  }

  /** Where a line of the grid crosses that edge, on the side where the tool has room. */
  private crossing(edge: number, z: number): XY {
    const k = edge >> 1;
    const other = edge & 1 ? k + this.nx : k + 1;
    const [a, b] = this.heights[k]! > z ? [k, other] : [other, k];
    const [from, to] = [this.spot(a), this.spot(b)];
    const at = (f: number): XY => [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f];
    // the pass above often crossed at nearly the same place, so what was found there narrows it down
    let near = this.crossed.get(edge);
    if (near?.a !== a) this.crossed.set(edge, (near = { a, low: 0, held: this.heights[a]!, high: 1, free: this.heights[b]! }));
    if (near.free > z) Object.assign(near, { low: near.high, held: near.free, high: 1, free: this.heights[b]! });
    else if (near.held <= z) Object.assign(near, { high: near.low, free: near.held, low: 0, held: this.heights[a]! });
    for (let i = 0; i < MOST_LOOKS && (near.high - near.low) * this.cell > TOLERANCE / 2; i++) {
      const straight = i % 3 < 2 && near.free > NOTHING ? (near.held - z) / (near.held - near.free) : 0.5;
      const f = near.low + (near.high - near.low) * straight;
      const height = this.lowest(...at(f));
      if (height > z) Object.assign(near, { low: f, held: height });
      else Object.assign(near, { high: f, free: height });
      if (Math.abs(height - z) < CLOSE) return at(f);
    }
    return at(near.high);
  }
}
