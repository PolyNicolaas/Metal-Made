import type { Mill } from '@metal-made/catalog';
import { poseAt, type Matrix, type Point, type Side } from '@metal-made/toolpath';

const TRY = 37; // any angle that is no quarter turn
const LEVEL = 1e-9;
const SAME = 0.9999;
const ROUND = 360;

/** From the part to the tool, in the part's own axes. */
export const lookOf = (pose: Matrix): Point => [pose[6], pose[7], pose[8]];
const same = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > SAME;

/** The turning axis that takes the tool around the part while it stays level, or -1 when this mill has none. */
function aroundAxis(mill: Mill, level: Side): number {
  return mill.turning.findIndex((_, i) => {
    const look = lookOf(poseAt(mill, level.angles.map((v, k) => (k === i ? v + TRY : v))));
    return Math.abs(look[2]) < LEVEL && !same(look, lookOf(level.pose));
  });
}

/** The level sides of a mill. */
export const levelSides = (sides: Side[]) => sides.filter(({ pose }) => Math.abs(pose[8]) < LEVEL);
/** Whether the mill can go around the part in steps. */
export const canGoAround = (mill: Mill, sides: Side[]) => levelSides(sides).some((s) => aroundAxis(mill, s) >= 0);

/** The turns that, together with the chosen sides, go all around the part in even steps. */
export function turnsBetween(mill: Mill, all: Side[], chosen: Side[], step: number): Side[] {
  const own = levelSides(chosen);
  const start = [...own, ...levelSides(all)].find((s) => aroundAxis(mill, s) >= 0);
  if (!start) return [];
  const axis = aroundAxis(mill, start);
  const { letter, min, max } = mill.turning[axis]!;
  const out: Side[] = [];
  for (let k = 0; k * step < ROUND - LEVEL; k++) {
    const angle = [0, -ROUND, ROUND].map((lap) => start.angles[axis]! + k * step + lap).find((a) => a >= min && a <= max);
    if (angle === undefined) continue;
    const angles = start.angles.map((v, i) => (i === axis ? Number(angle.toFixed(3)) : v));
    const pose = poseAt(mill, angles);
    if (own.some((s) => same(lookOf(s.pose), lookOf(pose)))) continue;
    out.push({ id: `${letter}${angles[axis]}`, name: `${letter}${angles[axis]}`, between: true, angles, pose });
  }
  return out;
}
