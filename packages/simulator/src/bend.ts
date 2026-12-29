import { bendOf, boxOf, type Section } from '@metal-made/toolpath';
import { inUpright } from './solids';
import type { Cuts, SimulatorInput } from './types';
import rules from './rules.json';

const SLICE = rules.bend.slice;
/** How much of the part itself counts, because one that stands on an edge or a corner breaks off right there. */
const FOOT = rules.bend.foot;
const FOOT_SHARE = rules.bend.footShare;

/** How far the top of the part can move, by the bending of what the cut left between the vise and the part, and of the foot of the part. */
export function bend({ part, stock, bar, vise, push }: SimulatorInput, { views, barrels }: Cuts, cell: number): number {
  const box = boxOf(part);
  const from = Math.max(vise.box[5], stock[2]);
  const foot = box[2] + Math.min(FOOT, (box[5] - box[2]) * FOOT_SHARE);
  const height = foot - from;
  if (!views.length || height <= cell) return 0;
  const slices = Math.ceil(height / SLICE);
  const sections: Section[] = [];
  for (let i = 0; i < slices; i++) {
    const z = from + ((i + 0.5) * height) / slices;
    let [n, sx, sy, sxx, syy, sxy] = [0, 0, 0, 0, 0, 0];
    for (let x = stock[0] + cell / 2; x < stock[3]; x += cell)
      for (let y = stock[1] + cell / 2; y < stock[4]; y += cell) {
        const stands = inUpright(stock, bar, x, y, z) && !views.some(({ pose, heights }) => heights.isCut(pose, x, y, z)) && barrels.every((b) => b.over(x, y, z) >= 0);
        if (!stands) continue;
        n++;
        sx += x;
        sy += y;
        sxx += x * x;
        syy += y * y;
        sxy += x * y;
      }
    // it bends most easily about the axis with the least inertia
    const [a, b, c] = n ? [sxx - (sx * sx) / n, syy - (sy * sy) / n, sxy - (sx * sy) / n] : [0, 0, 0];
    const least = ((a + b) / 2 - Math.hypot((a - b) / 2, c)) * cell ** 2 + (n * cell ** 4) / 12;
    if (!(least > 0)) return Infinity;
    sections.push({ from: from + (i * height) / slices, to: from + ((i + 1) * height) / slices, inertia: least });
  }
  return bendOf(sections, box[5], push);
}
