import type { Mill } from '@metal-made/catalog';
import type { Matrix, Point } from '@metal-made/toolpath';

const ROUNDING = 1e-9;

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const along = (p: Point, size: number): Point => [p[0] * size, p[1] * size, p[2] * size];
const straighten = (p: Point): Point => along(p, 1 / Math.sqrt(dot(p, p)));
const exact = (v: number) => (Math.abs(v - Math.round(v)) < ROUNDING ? Math.round(v) || 0 : v);

/** Turns a point about a line through the centre of rotation, by splitting it in a part along the line and a part around it. */
function around(p: Point, about: Point, degrees: number): Point {
  const line = straighten(about);
  const still = along(line, dot(p, line));
  const out: Point = [p[0] - still[0], p[1] - still[1], p[2] - still[2]];
  const side = cross(line, out);
  const angle = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [still[0] + c * out[0] + s * side[0], still[1] + c * out[1] + s * side[1], still[2] + c * out[2] + s * side[2]];
}

/** Where the turning axes up to and including number `last` take a piece of the mill. */
export function carriedTo({ turning }: Pick<Mill, 'turning'>, angles: readonly number[], last: number): Matrix {
  const columns = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Point[]).map((p) => {
    for (let i = last; i >= 0; i--) p = around(p, turning[i]!.about, angles[i]!);
    return p;
  });
  return [0, 1, 2].flatMap((r) => columns.map((c) => exact(c[r]!))) as unknown as Matrix;
}

/**
 * Table position to machine position. Written on its own and not shared with the planner,
 * so a mistake in one of them shows up as a difference.
 */
export function poseOf(mill: Pick<Mill, 'turning' | 'lies'>, angles: readonly number[]): Matrix {
  const carried = carriedTo(mill, angles, mill.turning.length - 1);
  const x = straighten(mill.lies.x);
  const z = straighten(mill.lies.z);
  const columns = [x, cross(z, x), z];
  return [0, 1, 2].flatMap((r) => columns.map((c) => exact(carried[r * 3]! * c[0] + carried[r * 3 + 1]! * c[1] + carried[r * 3 + 2]! * c[2]))) as unknown as Matrix;
}
