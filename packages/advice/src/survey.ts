import { HeightMap, NOTHING, apply, boxOf, insideOf, move, partTops, turnBox, type Box, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import rules from './rules.json';

const UP = 0.99;

/** The heights a flat tool of this radius leaves over a part, seen along the tool. */
function closed(tops: HeightMap, radius: number, blockedBelow: boolean): Float32Array {
  const { nx, ny, cell } = tops;
  // the grid only sees middles of cells, so a full circle would find corners that aren't there
  const reach = radius / cell - rules.survey.roundTool;
  if (reach < 1) return tops.h;
  const pad = Math.ceil(reach) * 2;
  const [w, h] = [nx + 2 * pad, ny + 2 * pad];
  const spans: { dy: number; dx: number }[] = [];
  for (let dy = -Math.floor(reach); dy <= reach; dy++) spans.push({ dy, dx: Math.floor(Math.sqrt(reach ** 2 - dy ** 2)) });
  const over = (from: Float32Array, pick: (a: number, b: number) => number, start: number) => {
    const out = new Float32Array(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        let v = start;
        for (const { dy, dx } of spans) {
          if (j + dy < 0 || j + dy >= h) continue;
          for (let q = Math.max(0, i - dx); q <= Math.min(w - 1, i + dx); q++) v = pick(v, from[(j + dy) * w + q]!);
        }
        out[j * w + i] = v;
      }
    return out;
  };
  const wide = new Float32Array(w * h).fill(NOTHING);
  if (blockedBelow) wide.fill(Infinity, 0, pad * w);
  for (let j = 0; j < ny; j++) wide.set(tops.h.subarray(j * nx, (j + 1) * nx), (j + pad) * w + pad);
  const tip = over(wide, Math.max, NOTHING);
  const left = over(tip, Math.min, Infinity);
  const out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) out.set(left.subarray((j + pad) * w + pad, (j + pad) * w + pad + nx), j * nx);
  return out;
}

/** Looks along the tool, with up from the table along Y for a level tool. */
function viewFrom([x, y, z]: Point): Matrix {
  return z > UP ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : [-y, x, 0, 0, 0, 1, x, y, 0];
}

export interface Spots {
  /** Middles of the cells, three numbers each. */
  points: Float32Array;
  volume: number;
  /** How many separate places. */
  count: number;
}

/** A part as small cells, to find out which empty ones a tool can get to. */
export class Survey {
  readonly box: Box;
  readonly cell: number;
  private readonly wide: Box;
  private readonly inside: ReturnType<typeof insideOf>;
  private readonly looks = new Map<string, { view: Matrix; tops: HeightMap }>();

  constructor(
    private readonly triangles: Triangles,
    cells: number = rules.survey.cells,
    /** How many empty cells to look at beside the part, to find the outer walls that no tool gets down to. */
    beside = 0,
  ) {
    this.box = boxOf(triangles);
    const b = this.box;
    this.cell = Math.max(rules.survey.finestCell, Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / cells);
    const m = beside * this.cell;
    this.wide = [b[0] - m, b[1] - m, b[2], b[3] + m, b[4] + m, b[5]];
    this.inside = insideOf(triangles, this.wide, this.cell);
  }

  /** The empty cells inside the part's box, and those beside it. */
  empty(): number[] {
    const out: number[] = [];
    this.inside.filled.forEach((full, k) => full || out.push(k));
    return out;
  }

  middleOf(k: number): Point {
    const { nx, ny } = this.inside;
    return [this.wide[0] + ((k % nx) + 0.5) * this.cell, this.wide[1] + ((Math.floor(k / nx) % ny) + 0.5) * this.cell, this.wide[2] + (Math.floor(k / nx / ny) + 0.5) * this.cell];
  }

  /**
   * How deep a tool must go from its side of the part to clear each of these cells, or Infinity where it can't.
   * `look` points from the part to the tool. Without room below, a level tool can't dip under the part.
   */
  depths(cells: number[], look: Point, radius: number, roomBelow: boolean): Float32Array {
    const key = look.join();
    let seen = this.looks.get(key);
    if (!seen) {
      const view = viewFrom(look);
      const tops = new HeightMap(turnBox(view, this.wide), this.cell);
      tops.h.set(partTops(move(this.triangles, view), tops));
      this.looks.set(key, (seen = { view, tops }));
    }
    const { view, tops } = seen;
    const left = closed(tops, radius, look[2] < UP && !roomBelow);
    const top = turnBox(view, this.box)[5];
    return Float32Array.from(cells, (k) => {
      const [x, y, z] = apply(view, ...this.middleOf(k));
      return left[tops.cellAt(x, y)]! <= z + this.cell ? top - z : Infinity;
    });
  }

  volumeOf(count: number): number {
    return count * this.cell ** 3;
  }

  /** Cells that touch, taken together. Specks are left out, and with `thickOnly` also films so thin that the grid may have made them up. */
  spots(cells: number[], thickOnly = false): Spots {
    const { nx, ny } = this.inside;
    const open = new Set(cells);
    const all = new Set(cells);
    const block = [0, 1].flatMap((c) => [0, 1].flatMap((b) => [0, 1].map((a) => a + nx * (b + ny * c))));
    const thick = (k: number) => block.every((step) => all.has(k + step));
    const kept: number[] = [];
    let count = 0;
    for (const first of cells) {
      if (!open.delete(first)) continue;
      const spot = [first];
      for (let i = 0; i < spot.length; i++) {
        const k = spot[i]!;
        const x = k % nx;
        const y = Math.floor(k / nx) % ny;
        for (let c = -1; c <= 1; c++)
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++) {
              if (x + a < 0 || x + a >= nx || y + b < 0 || y + b >= ny) continue;
              const next = k + a + nx * (b + ny * c);
              if (open.delete(next)) spot.push(next);
            }
      }
      if (this.volumeOf(spot.length) < rules.survey.leastSpot || (thickOnly && !spot.some(thick))) continue;
      count++;
      for (const k of spot) kept.push(k);
    }
    const every = Math.max(1, Math.ceil(kept.length / rules.survey.marks));
    return { points: new Float32Array(kept.filter((_, i) => i % every === 0).flatMap((k) => this.middleOf(k))), volume: this.volumeOf(kept.length), count };
  }
}
