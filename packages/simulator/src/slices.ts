import { eachSpot, type Box, type Triangles } from '@metal-made/toolpath';
import { brace, type Joint, type Spot3 } from './frame';
import rules from './rules.json';

const CLEARLY = rules.slices.clearly; // square mm of the design in a piece, from which it counts as part of it

/** One separate piece of a slice. Two prongs of a fork are two, and so are a part and the waste beside it. */
export interface Piece extends Joint {
  slice: number;
  /** Whether it holds some of what has to stay, rather than only waste. */
  stays: boolean;
  /** The way it bends most easily. */
  weakest: [x: number, y: number];
  below: Piece[];
  above: Piece[];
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
      // it bends most easily about the axis with the least inertia
      const least = (a + b) / 2 - Math.hypot((a - b) / 2, c);
      const along = Math.atan2(2 * c, a - b) / 2; // the way it is longest
      found.push({
        slice,
        inertia: (Math.max(0, least) + n / 12) * cell ** 4,
        stays: kept * cell ** 2 >= CLEARLY || kept * 2 >= n,
        at: [box[0] + (sx / n + 0.5) * cell, box[1] + (sy / n + 0.5) * cell, this.heightOf(slice)],
        area: n * cell ** 2,
        // each cell has a little of its own
        spread: [(a + n / 12) * cell ** 4, (b + n / 12) * cell ** 4, c * cell ** 4],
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
    brace(pieces, {
      thick: this.thick,
      solid: (piece, spot) => this.solid(piece.at, spot),
      covers: ({ at }, [x, y]) => {
        const s = this.sliceAt(at[2]);
        const name = of[s * nx * ny + Math.floor((y - this.box[1]) / this.cell) * nx + Math.floor((x - this.box[0]) / this.cell)];
        return !!name && pieces[s]![name - 1]!.at === at;
      },
    });
  }

  /** How much of the way between two spots goes through what stands at the height of the first. Never none, so that it still holds. */
  private solid(from: Spot3, to: Spot3): number {
    const { nx, cell, box, of } = this;
    const start = this.sliceAt(from[2]) * nx * this.ny;
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / cell) + 1;
    let n = 0;
    for (let k = 0; k < steps; k++) {
      const [x, y] = [0, 1].map((a) => Math.floor((from[a]! + ((to[a]! - from[a]!) * (k + 0.5)) / steps - box[a]!) / cell));
      if (of[start + y! * nx + x!]) n++;
    }
    return Math.max(n, 1) / steps;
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
  thicknessOf({ slice, at: middle, weakest }: Piece): number {
    const { nx, ny, cell, box, of, pieces } = this;
    const name = pieces[slice]!.findIndex((p) => p.at === middle) + 1;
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
