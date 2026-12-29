import type { Point } from './geometry';

export const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const flip = (p: Point): Point => [-p[0], -p[1], -p[2]];
/** The same direction, one long. */
export const unit = (p: Point): Point => {
  const size = Math.hypot(...p);
  return [p[0] / size, p[1] / size, p[2] / size];
};
