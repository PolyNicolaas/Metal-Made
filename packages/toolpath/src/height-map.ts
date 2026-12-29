import type { Box, Matrix, Triangles } from './geometry';
import { riseOf } from './tip';

const LEVEL = 1e-6;
/** Told about every cell a cut makes lower. */
export type Lowered = (cell: number, from: number, to: number) => void;
/** Marks a cell with no part under it. */
export const NOTHING = -1e9;

/** How high the stock still stands under each spot, seen from one side. */
export class HeightMap {
  readonly nx: number;
  readonly ny: number;
  readonly h: Float32Array;
  readonly x0: number;
  readonly y0: number;

  constructor(
    box: Box,
    readonly cell: number,
    /** Cells each way, for a copy that must match another map. Rounding could give it one more or less. */
    count?: readonly [nx: number, ny: number],
  ) {
    [this.x0, this.y0] = box;
    this.nx = count?.[0] ?? Math.max(1, Math.ceil((box[3] - box[0]) / cell));
    this.ny = count?.[1] ?? Math.max(1, Math.ceil((box[4] - box[1]) / cell));
    this.h = new Float32Array(this.nx * this.ny).fill(box[5]);
  }

  at(x: number, y: number): number {
    return this.h[this.cellAt(x, y)]!;
  }

  // The next two are asked millions of times for one job, so they work out what they need without making a point for it.

  /** Whether the stock at a spot on the table is taken away, for a map seen in this pose. Stock that rises less than `least` over the spot counts as gone. */
  isCut(pose: Matrix, x: number, y: number, z: number, least = 0): boolean {
    return this.at(pose[0] * x + pose[1] * y + pose[2] * z, pose[3] * x + pose[4] * y + pose[5] * z) < pose[6] * x + pose[7] * y + pose[8] * z + least;
  }
  /** Whether stock still stands over a spot on the table, for a map seen in this pose. */
  isOver(pose: Matrix, x: number, y: number, z: number): boolean {
    return this.at(pose[0] * x + pose[1] * y + pose[2] * z, pose[3] * x + pose[4] * y + pose[5] * z) > pose[6] * x + pose[7] * y + pose[8] * z;
  }

  /** The cell a spot lies in, or the nearest one for a spot outside. */
  cellAt(x: number, y: number): number {
    const i = Math.min(this.nx - 1, Math.max(0, Math.floor((x - this.x0) / this.cell)));
    const j = Math.min(this.ny - 1, Math.max(0, Math.floor((y - this.y0) / this.cell)));
    return j * this.nx + i;
  }

  middleOf(cell: number): [number, number] {
    return [this.x0 + ((cell % this.nx) + 0.5) * this.cell, this.y0 + (Math.floor(cell / this.nx) + 0.5) * this.cell];
  }

  /** Whether something holds for any cell with its middle in the ring between two distances from a spot. */
  someAround(x: number, y: number, inner: number, outer: number, test: (cell: number) => boolean): boolean {
    const { cell, x0, y0, nx, ny } = this;
    const column = (v: number) => (v - x0) / cell - 0.5;
    for (let j = Math.max(0, Math.ceil((y - outer - y0) / cell - 0.5)); j < ny; j++) {
      const dy = y0 + (j + 0.5) * cell - y;
      if (dy > outer) break;
      const far = Math.sqrt(outer * outer - dy * dy);
      const near = Math.sqrt(Math.max(0, inner * inner - dy * dy));
      const end = Math.min(nx - 1, Math.floor(column(x + far)));
      const skipFrom = near > 0 ? column(x - near) : Infinity;
      const skipTo = column(x + near);
      for (let i = Math.max(0, Math.ceil(column(x - far))); i <= end; i++) {
        if (i > skipFrom && i < skipTo) i = Math.ceil(skipTo);
        if (i <= end && test(j * nx + i)) return true;
      }
    }
    return false;
  }

  /** The height between cell centres, blended. */
  smooth(x: number, y: number): number {
    const { nx, ny, h } = this;
    const u = Math.max(0, Math.min(nx - 1.001, (x - this.x0) / this.cell - 0.5));
    const v = Math.max(0, Math.min(ny - 1.001, (y - this.y0) / this.cell - 0.5));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const k = j * nx + i;
    const right = a ? 1 : 0;
    const up = b ? nx : 0;
    return (h[k]! * (1 - a) + h[k + right]! * a) * (1 - b) + (h[k + up]! * (1 - a) + h[Math.min(h.length - 1, k + up + right)]! * a) * b;
  }

  /** Takes away what an end mill sweeps between two points. Its end is flat, or half a ball when it is `round`. */
  cut(ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number, { round = false, lowered }: { round?: boolean | undefined; lowered?: Lowered } = {}): void {
    if (Math.abs(az - bz) <= LEVEL) return this.sweep(ax, ay, bx, by, az, radius, round, lowered);
    // a slope becomes short level pieces, each at its higher end
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / this.cell));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const u = (i + 1) / n;
      const z = Math.max(az + (bz - az) * t, az + (bz - az) * u);
      this.sweep(ax + (bx - ax) * t, ay + (by - ay) * t, ax + (bx - ax) * u, ay + (by - ay) * u, z, radius, round, lowered);
    }
    this.sweep(bx, by, bx, by, bz, radius, round, lowered);
  }

  private sweep(ax: number, ay: number, bx: number, by: number, z: number, r: number, round: boolean, lowered?: Lowered): void {
    const { cell, x0, y0, nx, ny, h } = this;
    const dx = bx - ax;
    const dy = by - ay;
    const length2 = dx * dx + dy * dy;
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - r - y0) / cell));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by) + r - y0) / cell));
    for (let j = j0; j <= j1; j++) {
      const py = y0 + (j + 0.5) * cell - ay;
      // only the piece of the move that comes near enough to this row, because a long slanted one passes far from most cells
      const [t0, t1] = Math.abs(dy) > LEVEL ? [(py - r) / dy, (py + r) / dy].map((t) => Math.max(0, Math.min(1, t))) as [number, number] : [0, 1];
      const i0 = Math.max(0, Math.floor((ax + Math.min(dx * t0, dx * t1) - r - x0) / cell) - 1);
      const i1 = Math.min(nx - 1, Math.floor((ax + Math.max(dx * t0, dx * t1) + r - x0) / cell) + 1);
      for (let i = i0; i <= i1; i++) {
        const k = j * nx + i;
        if (h[k]! <= z) continue;
        const px = x0 + (i + 0.5) * cell - ax;
        const t = length2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0;
        const ex = px - dx * t;
        const ey = py - dy * t;
        const away2 = ex * ex + ey * ey;
        if (away2 >= r * r) continue;
        const to = round ? z + riseOf(r, Math.sqrt(away2), true) : z;
        if (h[k]! <= to) continue;
        lowered?.(k, h[k]!, to);
        h[k] = to;
      }
    }
  }
}

/** Calls back for every grid spot under every triangle, with the height there and whether it faces up. */
export function eachSpot(
  t: Triangles,
  grid: { x0: number; y0: number; cell: number; nx: number; ny: number },
  found: (spot: number, z: number, facing: 1 | -1) => void,
): void {
  const { x0, y0, cell, nx, ny } = grid;
  for (let i = 0; i < t.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.subarray(i, i + 9) as unknown as [number, number, number, number, number, number, number, number, number];
    const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(d) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / cell));
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - y0) / cell));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - y0) / cell));
    for (let j = j0; j <= j1; j++)
      for (let q = i0; q <= i1; q++) {
        // odd shifts keep the spots off edges that two triangles share
        const px = x0 + (q + 0.5) * cell + 1.37e-5;
        const py = y0 + (j + 0.5) * cell + 2.71e-5;
        const u = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / d;
        const v = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / d;
        if (u >= 0 && v >= 0 && u + v <= 1) found(j * nx + q, az + (bz - az) * u + (cz - az) * v, d > 0 ? 1 : -1);
      }
  }
}

/** The top of the part under each cell. */
export function partTops(triangles: Triangles, map: HeightMap): Float32Array {
  const out = new Float32Array(map.h.length).fill(NOTHING);
  eachSpot(triangles, map, (k, z) => {
    if (z > out[k]!) out[k] = z;
  });
  return out;
}
