import { eachSpot, type Box, type Triangles } from '@metal-made/toolpath';

const CLEARLY = 1; // square mm of the design in a piece, from which it counts as part of it

/** How far something moves when it is pushed at a height: a·h² − 2·b·h + c, for a push of one newton and a stiffness of one. */
type Give = readonly [a: number, b: number, c: number];
export const giveAt = ([a, b, c]: Give, height: number) => a * height ** 2 - 2 * b * height + c;

/** One separate piece of a slice. Two prongs of a fork are two, and so are a part and the waste beside it. */
export interface Piece {
  slice: number;
  /** Resistance to bending about its weakest line, in mm to the fourth power. */
  inertia: number;
  middle: [x: number, y: number];
  /** Whether it holds some of what has to stay, rather than only waste. */
  stays: boolean;
  /** The way it bends most easily. */
  weakest: [x: number, y: number];
  below: Piece[];
  above: Piece[];
  /** How everything between here and the vise gives. Null when it hangs on nothing. */
  give: Give | null;
}

/** Two supports side by side share the push. Each bends by itself, which is less stiff than the two really are together. */
function together(p: Give, q: Give): Give {
  const inverse = ([a, b, c]: Give): Give => {
    const d = a * c - b * b;
    return [c / d, -b / d, a / d];
  };
  const [u, v] = [inverse(p), inverse(q)];
  return inverse([u[0] + v[0], u[1] + v[1], u[2] + v[2]]);
}

/** What is left of the blank above the vise, in thin level slices of small cells. */
export class Slices {
  readonly count: number;
  readonly thick: number;
  private readonly nx: number;
  private readonly ny: number;
  private readonly stands: Uint8Array;
  /** Which cells have to stay: the design, and what holds it. */
  private readonly stays: Uint8Array;
  /** Which piece of its slice each cell belongs to, counted from 1. */
  private readonly of: Uint16Array;
  private readonly pieces: Piece[][];
  private readonly stack: Int32Array;

  constructor(
    private readonly box: Box,
    readonly cell: number,
    thick: number,
    inside: (x: number, y: number, z: number) => boolean,
    design: Triangles,
    holds: (x: number, y: number, z: number) => boolean,
  ) {
    this.nx = Math.max(1, Math.ceil((box[3] - box[0]) / cell));
    this.ny = Math.max(1, Math.ceil((box[4] - box[1]) / cell));
    this.count = Math.max(1, Math.ceil((box[5] - box[2]) / thick));
    this.thick = (box[5] - box[2]) / this.count;
    this.stands = new Uint8Array(this.nx * this.ny * this.count).fill(1);
    this.stays = this.cellsOf(design, holds);
    this.of = new Uint16Array(this.stands.length);
    this.stack = new Int32Array(this.nx * this.ny);
    this.pieces = Array.from({ length: this.count }, () => []);
    this.take((x, y, z) => !inside(x, y, z), box[2], box[5], true);
  }

  private cellsOf(design: Triangles, holds: (x: number, y: number, z: number) => boolean): Uint8Array {
    const { nx, ny, cell, box, count } = this;
    const out = new Uint8Array(nx * ny * count);
    // a cell is inside when one more face above it looks up than down
    const over = new Int8Array(out.length);
    eachSpot(design, { x0: box[0], y0: box[1], cell, nx, ny }, (spot, z, facing) => {
      for (let s = 0; s < count && this.heightOf(s) < z; s++) over[s * nx * ny + spot]! += facing;
    });
    for (let s = 0, k = 0; s < count; s++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) out[k] = over[k]! > 0 || holds(box[0] + (i + 0.5) * cell, box[1] + (j + 0.5) * cell, this.heightOf(s)) ? 1 : 0;
    return out;
  }

  /** The height of the middle of a slice. */
  heightOf(slice: number): number {
    return this.box[2] + (slice + 0.5) * this.thick;
  }
  sliceAt(z: number): number {
    return Math.min(this.count - 1, Math.max(0, Math.floor((z - this.box[2]) / this.thick)));
  }

  /** Takes away every cell that is gone, between two heights, and works out again what holds what. */
  take(isGone: (x: number, y: number, z: number) => boolean, low: number, high: number, all = false): void {
    const { nx, ny, cell, box, stands } = this;
    const changes: number[] = [];
    for (let s = this.sliceAt(low); s <= this.sliceAt(high); s++) {
      const z = this.heightOf(s);
      let changed = all;
      for (let j = 0, k = s * nx * ny; j < ny; j++) {
        const y = box[1] + (j + 0.5) * cell;
        for (let i = 0; i < nx; i++, k++)
          if (stands[k] && isGone(box[0] + (i + 0.5) * cell, y, z)) {
            stands[k] = 0;
            changed = true;
          }
      }
      if (!changed) continue;
      this.divide(s);
      changes.push(s);
    }
    if (changes.length) this.connect(new Set(changes));
  }

  /** Finds the separate pieces of a slice, and how stiff each is. */
  private divide(slice: number): void {
    const { nx, ny, cell, box, stands, stays, of, stack } = this;
    const start = slice * nx * ny;
    of.fill(0, start, start + nx * ny);
    const found: Piece[] = [];
    for (let first = 0; first < nx * ny; first++) {
      if (!stands[start + first] || of[start + first]) continue;
      const name = found.length + 1;
      let [n, sx, sy, sxx, syy, sxy] = [0, 0, 0, 0, 0, 0];
      let size = 0;
      let kept = 0;
      const visit = (k: number) => {
        if (!stands[start + k] || of[start + k]) return;
        of[start + k] = name;
        stack[size++] = k;
      };
      visit(first);
      while (size) {
        const k = stack[--size]!;
        const i = k % nx;
        const j = (k - i) / nx;
        n++;
        kept += stays[start + k]!;
        sx += i;
        sy += j;
        sxx += i * i;
        syy += j * j;
        sxy += i * j;
        if (i > 0) visit(k - 1);
        if (i < nx - 1) visit(k + 1);
        if (j > 0) visit(k - nx);
        if (j < ny - 1) visit(k + nx);
      }
      const [a, b, c] = [sxx - (sx * sx) / n, syy - (sy * sy) / n, sxy - (sx * sy) / n];
      // it bends most easily about the axis with the least inertia. Each cell has a little of its own
      const least = (a + b) / 2 - Math.hypot((a - b) / 2, c);
      const along = Math.atan2(2 * c, a - b) / 2; // the way it is longest
      found.push({
        slice,
        inertia: (Math.max(0, least) + n / 12) * cell ** 4,
        stays: kept * cell ** 2 >= CLEARLY || kept * 2 >= n,
        middle: [box[0] + (sx / n + 0.5) * cell, box[1] + (sy / n + 0.5) * cell],
        weakest: [-Math.sin(along), Math.cos(along)],
        below: [],
        above: [],
        give: null,
      });
    }
    this.pieces[slice] = found;
  }

  /** Works out which piece stands on which where slices changed, and then how far each can give. */
  private connect(changed: Set<number>): void {
    const { nx, ny, of, pieces } = this;
    for (let s = 1; s < this.count; s++) {
      if (!changed.has(s) && !changed.has(s - 1)) continue;
      for (const p of pieces[s]!) p.below = [];
      for (const p of pieces[s - 1]!) p.above = [];
      let last = 0;
      for (let k = s * nx * ny, end = k + nx * ny; k < end; k++) {
        const up = of[k]!;
        const down = of[k - nx * ny]!;
        if (!up || !down || up * 65536 + down === last) continue;
        last = up * 65536 + down;
        const [p, q] = [pieces[s]![up - 1]!, pieces[s - 1]![down - 1]!];
        if (p.below.includes(q)) continue;
        p.below.push(q);
        q.above.push(p);
      }
    }
    for (let s = 0; s < this.count; s++) for (const p of pieces[s]!) p.give = this.giveOf(p);
    // what hangs from above is held by what it hangs from
    for (let s = this.count - 2; s >= 0; s--) for (const p of pieces[s]!) p.give ??= p.above.find((q) => q.give)?.give ?? null;
  }

  private giveOf(p: Piece): Give | null {
    const held = p.below.flatMap((q) => (q.give ? [q.give] : []));
    if (p.slice && !held.length) return null;
    const [low, high] = [p.slice * this.thick, (p.slice + 1) * this.thick];
    const own: Give = [this.thick / p.inertia, (high ** 2 - low ** 2) / 2 / p.inertia, (high ** 3 - low ** 3) / 3 / p.inertia];
    if (!held.length) return own;
    const under = held.reduce(together);
    return [own[0] + under[0], own[1] + under[1], own[2] + under[2]];
  }

  /** The piece nearest to a spot in one slice that has to stay. */
  nearest(slice: number, x: number, y: number): Piece | null {
    const { nx, ny, cell, box, of, pieces } = this;
    if (!pieces[slice]!.some((p) => p.stays)) return null;
    const [u, v] = [(x - box[0]) / cell - 0.5, (y - box[1]) / cell - 0.5];
    let best = Infinity;
    let found: Piece | null = null;
    for (let j = 0, k = slice * nx * ny; j < ny; j++)
      for (let i = 0; i < nx; i++, k++) {
        const far = (i - u) ** 2 + (j - v) ** 2;
        if (!of[k] || far >= best) continue;
        const piece = pieces[slice]![of[k]! - 1]!;
        if (piece.stays) [best, found] = [far, piece];
      }
    return found;
  }

  /** How thick a piece is across the way it bends most easily. */
  thicknessOf({ slice, middle, weakest }: Piece): number {
    const { nx, ny, cell, box, of, pieces } = this;
    const name = pieces[slice]!.findIndex((p) => p.middle === middle) + 1;
    let [low, high] = [Infinity, -Infinity];
    for (let j = 0, k = slice * nx * ny; j < ny; j++)
      for (let i = 0; i < nx; i++, k++) {
        if (of[k] !== name) continue;
        const at = (box[0] + (i + 0.5) * cell - middle[0]) * weakest[0] + (box[1] + (j + 0.5) * cell - middle[1]) * weakest[1];
        [low, high] = [Math.min(low, at), Math.max(high, at)];
      }
    return high - low + cell;
  }

  /** How many cubic mm that have to stay are held by nothing. */
  loose(): number {
    const { nx, ny, cell, of, stays, pieces } = this;
    let n = 0;
    for (let s = 0; s < this.count; s++) {
      if (pieces[s]!.every((p) => p.give)) continue;
      for (let k = s * nx * ny; k < (s + 1) * nx * ny; k++) if (of[k] && stays[k] && !pieces[s]![of[k]! - 1]!.give) n++;
    }
    return n * cell ** 2 * this.thick;
  }
}
