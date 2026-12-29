import { boxOf, type Point } from '@metal-made/toolpath';
import type { Log } from './log';
import { giveAt, Slices, type Piece } from './slices';
import { inUpright } from './solids';
import type { Cuts, SimulatorInput, View, Weakest } from './types';

const THICK = 0.5; // of a slice
const FINEST = 0.25; // of a cell
const MOST_CELLS = 2e6;
const SPOT = 2; // pushes this near to each other count as one, in mm
const OFTEN = 100; // looks at what is left each time that this share of the blank is gone
const LOOSE = 5; // cubic mm of the part that nothing holds. Less can be a rough edge of the cells

/** A place where stock went. */
export interface Spot {
  /** Next to what is left. */
  at: Point;
  /** The highest that went there. */
  top: number;
}
/** What places near each other share, so that they count as one. */
export const spotAt = ([x, y, z]: Point) => ((Math.floor(x / SPOT) + 512) * 1024 + Math.floor(y / SPOT) + 512) * 2048 + Math.floor(z / THICK) + 1024;

/** Where the tool took something away, and how hard it pushed there. */
interface Push extends Spot {
  force: number;
  time: number;
  line: number;
}

/**
 * How far the part gives way under the tool at every moment. A push counts on what is left a little later, once more is
 * cut away. So a thin place never looks stiffer than it was.
 */
export class Flex {
  /** The worst moments: where the part itself is the thinnest, and where what is under it is. */
  part: Weakest | null = null;
  under: Weakest | null = null;
  private readonly slices: Slices | null;
  private readonly bottom: number;
  private readonly floor: number;
  private readonly most: number;
  private pushes = new Map<number, Push>();
  private low = Infinity;
  private high = -Infinity;
  private removed = 0;
  private view: View | null = null;
  private turned = false;

  constructor(
    private readonly input: SimulatorInput,
    private readonly cuts: Cuts,
    before: View[],
    inside: (x: number, y: number, z: number) => boolean,
    private readonly log: Log,
  ) {
    const { stock, vise, part, post } = input;
    this.bottom = boxOf(part)[2];
    this.floor = Math.max(vise.box[5], stock[2]);
    const size = [stock[3] - stock[0], stock[4] - stock[1], stock[5] - this.floor] as const;
    const volume = size[0] * size[1] * size[2];
    this.most = volume / OFTEN;
    this.slices = null;
    if (!(size[2] > THICK)) return;
    const cell = Math.max(FINEST, Math.sqrt(volume / THICK / MOST_CELLS));
    this.slices = new Slices([stock[0], stock[1], this.floor, stock[3], stock[4], stock[5]], cell, THICK, (x, y, z) => inside(x, y, z) && !before.some(({ pose, heights }) => heights.isCut(pose, x, y, z)), part, (x, y, z) => (post ? inUpright(post.box, post.round, x, y, z) : z < this.bottom));
  }

  /** Notes what a cut took away, and how hard that pushed. The view is null when the table turned meanwhile. */
  push(view: View | null, spots: Iterable<Spot>, force: number, removed: number, when = this.log.time): void {
    if (view !== this.view) this.look();
    this.view = view;
    this.turned ||= !view;
    for (const { at, top } of spots) {
      const key = spotAt(at);
      const known = this.pushes.get(key);
      this.low = Math.min(this.low, at[2]);
      this.high = Math.max(this.high, top);
      if (!known || force > known.force) this.pushes.set(key, { at, top: Math.max(top, known?.top ?? top), force, time: when, line: this.log.line });
      else if (top > known.top) known.top = top;
    }
    this.removed += removed;
    if (this.removed > this.most) this.look();
  }

  /** Works out how far each push since the last look moved the piece it was on. */
  look(): void {
    const { slices, view, pushes } = this;
    if (slices && pushes.size) {
      const [low, high] = [this.low - THICK - slices.cell, this.high + THICK + slices.cell];
      if (view) slices.take((x, y, z) => view.heights.isCut(view.pose, x, y, z), low, high);
      if (this.turned) slices.take((x, y, z) => this.cuts.barrels.some((b) => b.over(x, y, z) < 0), low, high);
      for (const push of pushes.values()) this.feel(slices, push);
    }
    pushes.clear();
    [this.low, this.high, this.removed, this.turned] = [Infinity, -Infinity, 0, false];
  }

  private feel(slices: Slices, { at, top, force, time, line }: Push): void {
    if (at[2] < this.floor) return;
    // beside the cut, or else under it. A push on waste goes into the part that it is on
    let piece: Piece | null = null;
    for (let s = slices.sliceAt(at[2]); s >= 0 && !piece; s--) piece = slices.nearest(s, at[0], at[1]);
    // what nothing holds is looked for at the end
    if (!piece?.give) return;
    const { stiffness } = this.input.push;
    const height = top - this.floor;
    const bend = (force / stiffness) * giveAt(piece.give, height);
    if (bend <= Math.min(this.part?.bend ?? 0, this.under?.bend ?? 0)) return;
    const thin = thinnest(piece, height, slices.thick);
    const kind = slices.heightOf(thin.slice) > this.bottom ? 'part' : 'under';
    if (bend <= (this[kind]?.bend ?? 0)) return;
    this[kind] = { bend, time, line, at: [...thin.middle, slices.heightOf(thin.slice)], above: slices.heightOf(thin.slice) - this.bottom, thick: slices.thicknessOf(thin) };
  }

  /** Whether the program left a piece of the part that nothing holds. */
  isLoose(): boolean {
    return (this.slices?.loose() ?? 0) > LOOSE;
  }
}

/** The place between a piece and the vise that adds most to how far it moves. */
function thinnest(piece: Piece, height: number, thick: number): Piece {
  let worst = piece;
  let most = 0;
  for (let p: Piece | undefined = piece; p; p = stiffest(p.below)) {
    const share = (height - (p.slice + 0.5) * thick) ** 2 / p.inertia;
    if (share > most) [worst, most] = [p, share];
  }
  return worst;
}

const stiffest = (pieces: Piece[]) => pieces.filter((p) => p.give).sort((p, q) => q.inertia - p.inertia)[0];
