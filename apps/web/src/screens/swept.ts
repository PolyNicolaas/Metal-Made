import type { Pair } from './drawing';

/** A tool seen along its path: where its middle is, and how high its tip. */
export interface Pass {
  middle: number;
  tip: number;
}
interface End {
  radius: number;
  round: boolean;
}

/** How high the end of the tool is above its tip, this far from its middle. */
const riseAt = (off: number, { radius, round }: End) => (Math.abs(off) > radius ? Infinity : round ? radius - Math.sqrt(radius ** 2 - off ** 2) : 0);

/** How high the material still stands after these passes. */
export const heightAfter = (passes: Pass[], end: End) => (x: number) => passes.reduce((low, { middle, tip }) => Math.min(low, tip + riseAt(x - middle, end)), Infinity);

/** Places to look at between two others, with one on either side of every edge so that it stays sharp. */
export function lookAt(from: number, to: number, edges: number[], samples: number, hair: number): number[] {
  const even = Array.from({ length: samples + 1 }, (_, i) => from + ((to - from) * i) / samples);
  return [...even, ...edges.flatMap((e) => [e - hair, e + hair])].filter((x) => x >= from && x <= to).sort((a, b) => a - b);
}

/** The outline of what lies between two heights. */
export const between = (xs: number[], high: (x: number) => number, low: (x: number) => number): Pair[] => [
  ...xs.map((x): Pair => [x, Math.max(high(x), low(x))]),
  ...xs.toReversed().map((x): Pair => [x, low(x)]),
];
