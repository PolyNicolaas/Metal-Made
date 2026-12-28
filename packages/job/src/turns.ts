import type { Mill } from '@metal-made/catalog';
import { poseAt, type Matrix, type PlanInput, type Point, type Side } from '@metal-made/toolpath';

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

/** The pass that goes all around the part while it cuts, or null when this mill can't turn that far, or not while it cuts. */
export function goingAround(mill: Mill, all: Side[]): NonNullable<PlanInput['around']> | null {
  const start = levelSides(all).find((s) => aroundAxis(mill, s) >= 0);
  if (!start || !mill.controller.program.turnWhileCutting) return null;
  const axis = aroundAxis(mill, start);
  const { min, max, maxRate } = mill.turning[axis]!;
  if (max - min < ROUND) return null;
  // how far round the tool is, seen from the table
  const around = (angles: number[]) => {
    const look = lookOf(poseAt(mill, angles));
    return Math.atan2(look[0], -look[1]);
  };
  const turned = around(start.angles.map((v, i) => (i === axis ? v + 1 : v))) - around(start.angles);
  return { start, axis, direction: Math.sin(turned) > 0 ? 1 : -1, from: Math.min(Math.max(0, min), max - ROUND), maxRate: maxRate.value };
}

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

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (p: Point): Point => p.map((v) => v / Math.hypot(...p)) as Point;
const TO_TOOL: Point = [0, 0, 1];
/** Degrees about a line that take one direction to another at the same slant. */
function turnAbout(line: Point, from: Point, to: Point): number {
  const flat = (p: Point): Point => p.map((v, k) => v - line[k]! * dot(p, line)) as Point;
  const [a, b] = [flat(from), flat(to)];
  return (Math.atan2(dot(line, cross(a, b)), dot(a, b)) * 180) / Math.PI;
}

/**
 * The angles that bring a direction of the part to the tool, or null when this mill can't.
 * There are often two ways. The one that stays between the angles of the mill's own sides wins, because that is where it has room.
 */
export function anglesTo(mill: Mill, look: Point): number[] | null {
  if (mill.turning.length !== 2) return null;
  const [w1, w2] = mill.turning.map((t) => unit(t.about)) as [Point, Point];
  const d = dot(w1, w2);
  if (1 - d * d < LEVEL) return null;
  const still = poseAt(mill, [0, 0]);
  const own = [0, 3, 6].map((r) => still[r]! * look[0] + still[r + 1]! * look[1] + still[r + 2]! * look[2]) as Point;
  // halfway, the direction is as far along the second axis as it was, and along the first as it must become
  const [p, q] = [dot(w1, TO_TOOL), dot(w2, own)];
  const a = (p - d * q) / (1 - d * d);
  const b = (q - d * p) / (1 - d * d);
  const normal = cross(w1, w2);
  const rest = (1 - a * a - b * b - 2 * a * b * d) / dot(normal, normal);
  if (rest < -LEVEL) return null;
  const ways = [1, -1].map((sign) => {
    const c = sign * Math.sqrt(Math.max(0, rest));
    const halfway = w1.map((v, k) => a * v + b * w2[k]! + c * normal[k]!) as Point;
    return [turnAbout(w1, halfway, TO_TOOL), turnAbout(w2, own, halfway)];
  });
  const outside = (v: number, k: number) => {
    const { min, max } = mill.turning[k]!;
    if (max - min >= ROUND) return 0; // all the way around, every angle is as good
    const all = mill.sides.map((s) => s.angles[k]!);
    return Math.max(0, Math.min(...all) - v, v - Math.max(...all));
  };
  const possible = ways.flatMap((way) => {
    const fitted = way.map((v, k) => [0, ROUND, -ROUND].map((lap) => Number((v + lap).toFixed(3))).find((x) => x > -LEVEL && x <= mill.turning[k]!.max) ?? Number(v.toFixed(3)));
    const near = way.map((v) => Number(v.toFixed(3)));
    return [fitted, near].filter((all) => all.every((v, k) => v >= mill.turning[k]!.min && v <= mill.turning[k]!.max)).map((all) => ({ all, cost: all.reduce((sum, v, k) => sum + outside(v, k), 0) }));
  });
  return possible.length ? possible.reduce((x, y) => (y.cost < x.cost - LEVEL ? y : x)).all : null;
}

/** Whether the mill can bring any side of the part to the tool. */
export const canTilt = (mill: Mill) => mill.sides.length > 1 && anglesTo(mill, unit([1, 1, 1])) !== null;

/** The side of the part that a direction asks for, or null when the mill can't turn that way. */
export function angledSide(mill: Mill, look: Point): Side | null {
  const angles = anglesTo(mill, look);
  if (!angles) return null;
  const name = angles.map((v, k) => `${mill.turning[k]!.letter}${v}`).join(' ');
  return { id: name, name, angled: true, angles, pose: poseAt(mill, angles) };
}
