import { areaOf, grow, union, without, type Shape } from './flat';
import type { FlatFace } from './slices';
import type { ToolUse } from './types';
import rules from './rules.json';

export const SAME_LEVEL = rules.levels.sameLevel;
const LEAST_STEP = rules.levels.leastStep;
const UNCUT = rules.levels.uncut; // mm² between two passes that neither comes near

/** Heights to cut at, from the top down. */
export interface Levels {
  /** `z` is where a layer ends, and `cut` where the tool goes, which can leave a little on a flat face. */
  rough: { z: number; cut: number }[];
  fine: number[];
  /** What stays on flat faces. */
  allowance: number;
}

/** Depths to cut at: every flat face, with even steps between them. */
export function levels(stops: number[], top: number, { depthPerPass, finish }: ToolUse['cutting']): Levels {
  const allowance = finish ? Math.min(finish.leaveFlats, depthPerPass / 2) : 0;
  const rough: { z: number; cut: number }[] = [];
  const fine: number[] = [];
  const passes = (height: number, depth: number) => Math.ceil(height / depth - 1e-6);
  let from = top;
  for (const stop of stops) {
    const height = from - stop;
    if (height < SAME_LEVEL) continue;
    const n = passes(height, depthPerPass);
    for (let i = 1; i <= n; i++) {
      const z = i === n ? stop : from - (height * i) / n;
      rough.push({ z, cut: i === n && height > allowance * 1.5 ? stop + allowance : z });
    }
    if (finish) {
      // whole finishing passes in each rough one, because on an upright wall only those that end with a rough pass are cut
      const m = n * passes(height / n, finish.depth);
      const each = m / n;
      for (let i = 1; i <= m; i++) fine.push(i === m ? stop : i % each === 0 ? from - (height * (i / each)) / n : from - (height * i) / m);
    }
    from = stop;
  }
  return { rough, fine, allowance };
}

/** Adds heights where a slope is so shallow that two passes of a round end would be further apart than `across`. */
export function closeEnough(heights: number[], top: number, wallAt: (z: number) => Shape, flats: FlatFace[], across: number): number[] {
  const out: number[] = [];
  const add = (from: number, to: number) => {
    // flat faces have passes of their own
    const faces = flats.filter((f) => Math.abs(f.z - from) < SAME_LEVEL).flatMap((f) => f.shape);
    const near = grow(union(wallAt(from), faces), across / 2);
    if (from - to > LEAST_STEP && areaOf(without(grow(wallAt(to), -across / 2), near)) > UNCUT) {
      const middle = Math.round(((from + to) / 2) * 1000) / 1000;
      add(from, middle);
      add(middle, to);
    } else out.push(to);
  };
  heights.forEach((z, i) => add(heights[i - 1] ?? top, z));
  return out;
}
