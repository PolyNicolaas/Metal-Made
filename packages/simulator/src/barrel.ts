import type { Mill } from '@metal-made/catalog';
import type { Box, Point, Triangles } from '@metal-made/toolpath';
import { poseOf } from './pose';
import rules from './rules.json';

const ROUND = 360;
const LEVEL = 1e-9;
const ROOM = rules.barrel.room;
const SAMPLE = rules.barrel.sample; // mm between the spots of the part that are looked at

/** A tool that stands still at one angle of the table. */
interface Stand {
  y: number;
  z: number;
  x: number;
  radius: number;
}
interface Place {
  /** The view's x and z for a spot on the table: x·a + y·b and x·c + y·d. */
  m: [number, number, number, number];
  stands: Stand[];
  /** The lowest any of those stood. */
  lowest: number;
}

/**
 * What is cut while the table turns. A flat map can't hold that, so this keeps a narrow one for every small angle:
 * how high the stock still stands under the tool there. It only knows an axis that turns the table about its own upright, with the tool square to it.
 */
export class Barrel {
  private readonly places: Place[];
  private readonly h: Float32Array;
  private readonly nx: number;
  private readonly ny: number;
  private readonly low: number;
  /** From the machine's axes to across and along the turning axis. */
  private readonly along: [number, number];
  private readonly nearest: Float32Array;

  private constructor(
    mill: Mill,
    readonly axis: number,
    private readonly angles: number[],
    stock: Box,
    private readonly half: number,
    private readonly cell: number,
    private readonly per: number,
    along: [number, number],
  ) {
    this.along = along;
    const count = Math.round(ROUND / per);
    this.nx = Math.ceil((2 * half) / cell);
    this.low = stock[2];
    this.ny = Math.max(1, Math.ceil((stock[5] - stock[2]) / cell));
    this.h = new Float32Array(count * this.nx * this.ny).fill(Infinity);
    this.nearest = new Float32Array(this.ny).fill(Infinity);
    this.places = Array.from({ length: count }, (_, k) => {
      const p = poseOf(mill, angles.map((v, i) => (i === axis ? k * per : v)));
      return { m: [along[1] * p[0] - along[0] * p[3], along[1] * p[1] - along[0] * p[4], p[6], p[7]], stands: [], lowest: Infinity };
    });
  }

  /** Null when the mill turns the table another way than this can hold. `widest` is the radius of the widest tool. */
  static around(mill: Mill, axis: number, angles: number[], stock: Box, widest: number, cell: number, per: number): Barrel | null {
    const [a, b] = [0, ROUND / 4].map((v) => poseOf(mill, angles.map((w, i) => (i === axis ? v : w)))) as [ReturnType<typeof poseOf>, ReturnType<typeof poseOf>];
    const upright = [2, 5, 8].every((k) => Math.abs(a[k]! - b[k]!) < LEVEL) && Math.abs(a[8]) < LEVEL;
    return upright ? new Barrel(mill, axis, angles, stock, widest + ROOM, cell, per, [a[2], a[5]]) : null;
  }

  /** Whether it holds turns of this axis with the others at these angles. */
  holds(axis: number, angles: number[]): boolean {
    return axis === this.axis && this.angles.every((v, i) => i === axis || Math.abs(v - angles[i]!) < LEVEL);
  }

  /** Takes away what the tool sweeps between two places while the table turns. False when that is too far beside the axis to keep. */
  cut(a: Point, from: number, b: Point, to: number, radius: number, each?: (at: number) => void): boolean {
    const { per, along, places, half, cell, nx, ny, h } = this;
    const seen = ([x, y, z]: Point) => [along[1] * x - along[0] * y, along[0] * x + along[1] * y, z] as const;
    const [p, q] = [seen(a), seen(b)];
    if (Math.max(Math.abs(p[0]), Math.abs(q[0])) + radius > half) return false;
    const [first, last] = from < to ? [Math.ceil(from / per - LEVEL), Math.floor(to / per + LEVEL)] : [Math.ceil(to / per - LEVEL), Math.floor(from / per + LEVEL)];
    for (let k = first; k <= last; k++) {
      const f = Math.min(1, Math.max(0, (k * per - from) / (to - from)));
      const [x, y, z] = [0, 1, 2].map((i) => p[i]! + (q[i]! - p[i]!) * f) as Point;
      each?.(f);
      const place = ((k % places.length) + places.length) % places.length;
      const { stands } = places[place]!;
      stands.push({ x, y, z, radius });
      places[place]!.lowest = Math.min(places[place]!.lowest, z);
      for (let j = Math.max(0, Math.floor((y - radius - this.low) / cell)); j <= Math.min(ny - 1, Math.floor((y + radius - this.low) / cell)); j++) {
        const dy = this.low + (j + 0.5) * cell - y;
        if (Math.abs(dy) >= radius) continue;
        if (z < this.nearest[j]!) this.nearest[j] = z;
        const row = (place * ny + j) * nx;
        for (let i = 0; i < nx; i++) {
          const dx = (i + 0.5) * cell - half - x;
          if (dx * dx + dy * dy < radius * radius && z < h[row + i]!) h[row + i] = z;
        }
      }
    }
    return true;
  }

  /** How far the stock stands above a spot on the table, on the side where the least is left. Below zero where it is cut away. */
  over(x: number, y: number, z: number): number {
    const { cell, nx, ny, half, h } = this;
    const j = Math.floor((z - this.low) / cell);
    if (j < 0 || j >= ny) return Infinity;
    const far = Math.hypot(x, y);
    // no angle takes away anything this near to the axis
    if (this.nearest[j]! === Infinity) return Infinity;
    if (this.nearest[j]! - far > cell * 2) return this.nearest[j]! - far;
    let least = Infinity;
    const { places } = this;
    const [first, last] = this.near(x, y, far);
    for (let q = first; q < last; q++) {
      const k = this.placeOf(q);
      const { m } = places[k]!;
      const i = Math.floor((m[0] * x + m[1] * y + half) / cell);
      if (i < 0 || i >= nx) continue;
      const left = h[(k * ny + j) * nx + i]! - (m[2] * x + m[3] * y);
      if (left < least) least = left;
    }
    return least;
  }

  private placeOf(q: number): number {
    const n = this.places.length;
    return ((q % n) + n) % n;
  }
  /** The angles that can bring a spot under the tool, from the first up to the last. They can run past a full turn. */
  private near(x: number, y: number, far: number): [first: number, last: number] {
    const { places, half } = this;
    const n = places.length;
    const [a, b, c, d] = places[0]!.m;
    const [px, pz] = [a * x + b * y, c * x + d * y];
    const next = places[1]!.m;
    const way = next[0] * c + next[1] * d > 0 ? 1 : -1; // whether a spot in front of the tool then moves to its right or left
    const middle = Math.round((Math.atan2(-way * px, pz) * 180) / Math.PI / this.per);
    const reach = far <= half ? n / 2 : Math.ceil((Math.asin(half / far) * 180) / Math.PI / this.per) + 1;
    return [middle - Math.floor(reach), middle + reach];
  }

  /** How deep the tool went into the part, felt at spots all over it. Works from where the tool stood and not from the map. */
  gouge(part: Triangles, slack: number): number {
    let worst = 0;
    const feel = (x: number, y: number, z: number) => {
      const j = Math.min(this.ny - 1, Math.max(0, Math.floor((z - this.low) / this.cell)));
      const far = Math.hypot(x, y);
      if (this.nearest[j]! - far > this.cell) return;
      const [first, last] = this.near(x, y, far);
      for (let q = first; q < last; q++) {
        const { m, stands, lowest } = this.places[this.placeOf(q)]!;
        const pz = m[2] * x + m[3] * y;
        if (lowest >= pz - worst) continue;
        const px = m[0] * x + m[1] * y;
        for (const s of stands) if (s.z < pz - worst && (px - s.x) ** 2 + (z - s.y) ** 2 < (s.radius - slack) ** 2) worst = pz - s.z;
      }
    };
    for (let i = 0; i < part.length; i += 9) {
      const t = part.subarray(i, i + 9) as unknown as number[];
      const side = (p: number, q: number) => Math.hypot(t[q]! - t[p]!, t[q + 1]! - t[p + 1]!, t[q + 2]! - t[p + 2]!);
      const n = Math.max(1, Math.ceil(Math.max(side(0, 3), side(3, 6), side(6, 0)) / SAMPLE));
      for (let a = 0; a <= n; a++)
        for (let b = 0; a + b <= n; b++) {
          const [u, v] = [a / n, b / n];
          const at = (k: number) => t[k]! + (t[k + 3]! - t[k]!) * u + (t[k + 6]! - t[k]!) * v;
          feel(at(0), at(1), at(2));
        }
    }
    return worst;
  }
}
