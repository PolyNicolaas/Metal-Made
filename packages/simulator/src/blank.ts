import type { Mill } from '@metal-made/catalog';
import { apply, HeightMap, type Box } from '@metal-made/toolpath';
import { Barrel } from './barrel';
import type { Pose } from './collide';
import { spotAt, type Spot } from './flex';
import { poseOf } from './pose';
import { cornersOf, inUpright } from './solids';
import type { Cuts, View } from './types';
import { WidthGauge } from './width';
import rules from './rules.json';

const FINE_CELL = rules.blank.fineCell;
const MOST_FINE_CELLS = rules.blank.mostFineCells;
const BARREL_CELL = rules.blank.barrelCell;
const BARREL_STEP = rules.blank.barrelStep; // degrees

/** One way the table stands, with what was cut from there. */
export interface OwnView extends View {
  id: string;
  at: Pose;
  box: Box;
  /** Cut by a tool a little too thin, to find cuts into the part with. */
  slack: HeightMap;
  /** Only for measuring the result, so it can be finer than what every move is checked with. */
  fine: HeightMap;
  cut: boolean;
  gauge: WidthGauge;
}
export type Stands = (x: number, y: number, z: number) => boolean;

/** The blank as the program leaves it so far. */
export class Blank implements Cuts {
  readonly views: OwnView[] = [];
  readonly barrels: Barrel[] = [];

  constructor(
    private readonly mill: Mill,
    private readonly stock: Box,
    private readonly cell: number,
    /** Whether it is a round bar. */
    private readonly bar = false,
  ) {}

  /** Number of the view with the table at these angles. */
  viewAt(angles: number[], poseFor: (matrix: View['pose'], angles: number[]) => Pose): number {
    const id = angles.join('|');
    const seen = this.views.findIndex((v) => v.id === id);
    if (seen >= 0) return seen;
    const pose = poseOf(this.mill, angles);
    const box: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const c of cornersOf(this.stock))
      apply(pose, ...c).forEach((v, k) => {
        box[k] = Math.min(box[k]!, v);
        box[k + 3] = Math.max(box[k + 3]!, v);
      });
    const fineCell = Math.max(FINE_CELL, Math.sqrt(((box[3] - box[0]) * (box[4] - box[1])) / MOST_FINE_CELLS));
    const map = (cell: number) => new HeightMap(box, cell);
    return this.views.push({ id, pose, box, at: poseFor(pose, angles), heights: map(this.cell), slack: map(this.cell), fine: map(fineCell), cut: false, gauge: new WidthGauge() }) - 1;
  }

  /** What is cut while this axis turns, with the others at these angles. Null when the mill turns the table another way than that can hold. */
  barrelAt(axis: number, angles: number[], widest: number): Barrel | null {
    const seen = this.barrels.find((b) => b.holds(axis, angles));
    if (seen) return seen;
    const made = Barrel.around(this.mill, axis, angles, this.stock, widest, BARREL_CELL, BARREL_STEP);
    if (made) this.barrels.push(made);
    return made;
  }

  /** Whether a spot in one view still holds stock, going by what the other sides took. */
  standsFor(own: OwnView): Stands {
    return (x, y, z) => {
      const p = apply(own.at.back, x, y, z);
      if (!inUpright(this.stock, this.bar, ...p)) return false;
      for (const v of this.views) if (v !== own && v.cut && !v.heights.isOver(v.pose, ...p)) return false;
      return true;
    };
  }

  /** Counts the stock a cut really takes away, how deep that is at once, and where it was. What other sides already took from under it doesn't count. */
  taken(own: OwnView) {
    const { cell } = this;
    let volume = 0;
    let deepest = 0;
    const spots = new Map<number, Spot>();
    const stands = this.standsFor(own);
    const count = (k: number, from: number, to: number) => {
      const [x, y] = own.heights.middleOf(k);
      let n = 0;
      let [low, high] = [0, 0];
      for (let z = to + cell / 2; z < from; z += cell) {
        if (!stands(x, y, z)) continue;
        if (!n++) low = z;
        high = z;
      }
      if (!n) return;
      volume += n * cell ** 3;
      deepest = Math.max(deepest, Math.min(n * cell, from - to));
      const at = apply(own.at.back, x, y, low);
      const top = Math.max(at[2], apply(own.at.back, x, y, high)[2]);
      const key = spotAt(at);
      const known = spots.get(key);
      if (!known) spots.set(key, { at, top });
      else if (top > known.top) known.top = top;
    };
    return { count, volume: () => volume, deepest: () => deepest, spots };
  }
}
