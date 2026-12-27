import { apply, inverse, multiply, type Matrix, type Point } from '@metal-made/toolpath';
import { direction, missesOf } from './lens';
import { add, axisOf, cross, dot, emptySquare, fit, leastStretched, scale, size, subtract, turn, unit } from './linear';
import type { Lens, Matches, Pixel, Pose } from './types';

/** Changes a pose by six small numbers, starting at `from` in the list: a turn, then a shift. */
export const nudge = ({ turn: t, shift }: Pose, by: number[], from = 0): Pose => ({
  turn: multiply(turn([by[from]!, by[from + 1]!, by[from + 2]!]), t),
  shift: add(shift, [100 * by[from + 3]!, 100 * by[from + 4]!, 100 * by[from + 5]!]),
});

/** The stretch that takes a flat sheet to a picture. */
export function flatToPicture(points: Point[], pixels: Pixel[]): Matrix {
  const evened = (list: (Pixel | Point)[]): Matrix => {
    const mx = list.reduce((s, p) => s + p[0], 0) / list.length;
    const my = list.reduce((s, p) => s + p[1], 0) / list.length;
    const s = Math.SQRT2 / (list.reduce((a, p) => a + Math.hypot(p[0] - mx, p[1] - my), 0) / list.length);
    return [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1];
  };
  const a = evened(points);
  const b = evened(pixels);
  const sums = emptySquare(9);
  points.forEach((p, i) => {
    const x = a[0] * p[0] + a[2];
    const y = a[4] * p[1] + a[5];
    const u = b[0] * pixels[i]![0] + b[2];
    const v = b[4] * pixels[i]![1] + b[5];
    for (const row of [[x, y, 1, 0, 0, 0, -u * x, -u * y, -u], [0, 0, 0, x, y, 1, -v * x, -v * y, -v]])
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) sums[r]![c]! += row[r]! * row[c]!;
  });
  const back: Matrix = [1 / b[0], 0, -b[2] / b[0], 0, 1 / b[4], -b[5] / b[4], 0, 0, 1];
  return multiply(multiply(back, leastStretched(sums) as unknown as Matrix), a);
}

/** The nearest true turn to a matrix, going by its first two columns. */
function trueTurn(m: number[]): Matrix {
  const x = unit([m[0]!, m[3]!, m[6]!]);
  const raw: Point = [m[1]!, m[4]!, m[7]!];
  const y = unit(subtract(raw, scale(x, dot(x, raw))));
  const z = cross(x, y);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

export interface FlatPose extends Pose {
  /** Average miss in pixels. */
  miss: number;
}

/**
 * Where a flat sheet is, seen from the camera. A small sheet can look the same tipped towards the camera
 * and away from it, so the second answer comes along when it fits almost as well.
 */
export function poseOfFlat(l: Lens, matches: Matches): FlatPose & { other: FlatPose | null } {
  const { points, pixels } = matches;
  const h = flatToPicture(points, pixels.map((p) => direction(l, p)));
  const s = (2 / (Math.hypot(h[0], h[3], h[6]) + Math.hypot(h[1], h[4], h[7]))) * (h[8] < 0 ? -1 : 1);
  const settle = (from: Pose): FlatPose => {
    const f = fit(from, 6, nudge, (p) => missesOf(l, p, matches), 25);
    return { ...f.value, miss: Math.sqrt((2 * f.cost) / f.misses.length) };
  };
  const first = settle({ turn: trueTurn(h.map((v) => v * s)), shift: [h[2] * s, h[5] * s, h[8] * s] });

  const centre = points.reduce<Point>((a, p) => add(a, scale(p, 1 / points.length)), [0, 0, 0]);
  const seenAt = add(apply(first.turn, ...centre), first.shift);
  const sight = unit(seenAt);
  const facing: Point = [first.turn[2], first.turn[5], first.turn[8]];
  const axis = cross(facing, sight);
  const angle = Math.asin(Math.min(1, size(axis)));
  if (angle < 0.02) return { ...first, other: null }; // seen straight on, both answers are the same
  const flip = turn(scale(unit(axis), 2 * angle * (dot(facing, sight) < 0 ? -1 : 1)));
  const flipped = multiply(flip, first.turn);
  const second = settle({ turn: flipped, shift: subtract(seenAt, apply(flipped, ...centre)) });

  const [best, other] = second.miss < first.miss ? [second, first] : [first, second];
  const differs = size(axisOf(multiply(inverse(first.turn), second.turn))) > 0.03;
  return { ...best, other: other.miss < 3 * best.miss + 0.2 && differs ? other : null };
}
