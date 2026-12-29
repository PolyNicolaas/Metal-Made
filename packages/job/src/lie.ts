import { multiply, turnAbout, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import { laid, type Job } from './job';

const ALIKE = Math.cos((0.5 * Math.PI) / 180);
const SAME_LEVEL = 0.02; // mm
const DECIMALS = 12;

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const corner = (t: Triangles, i: number): Point => [t[i]!, t[i + 1]!, t[i + 2]!];

/** Makes both the length and the direction of a turn exact again, so that many small turns never stretch or skew the part. */
function tidy(m: Matrix): Matrix {
  const unit = (p: Point): Point => p.map((v) => v / Math.hypot(...p)) as Point;
  const x = unit([m[0], m[1], m[2]]);
  const z = unit(cross(x, [m[3], m[4], m[5]]));
  // adding 0 turns -0 into 0
  return [...x, ...cross(z, x), ...z].map((v) => Number(v.toFixed(DECIMALS)) + 0) as unknown as Matrix;
}

/** The way a part lies after turning it about a line that stands still, seen from the front of the mill. */
export const turnedBy = (turned: Matrix, about: Point, degrees: number): Matrix => tidy(multiply(turnAbout(about, degrees), turned));

/** Turns the part no further than needed to point one of its directions, as it lies now, straight at another one. */
export function pointedTo(turned: Matrix, from: Point, to: Point): Matrix {
  const line = cross(from, to);
  const size = Math.hypot(...line);
  // the other way around, any level line will do
  const about: Point = size > 1e-9 ? line : Math.abs(to[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return turnedBy(turned, about, (Math.atan2(size, dot(from, to)) * 180) / Math.PI);
}

/** Which way a face points, from any of its triangles. The small ones alone are too rough to go by, so the whole face counts. */
export function facing(triangles: Triangles, triangle: number): Point | null {
  const normal = (i: number): Point => {
    const [a, b, c] = [corner(triangles, i), corner(triangles, i + 3), corner(triangles, i + 6)];
    return cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
  };
  const at = triangle * 9;
  const own = normal(at);
  const size = Math.hypot(...own);
  if (!(size > 0)) return null;
  const look = own.map((v) => v / size) as Point;
  const level = dot(look, corner(triangles, at));
  const sum: Point = [0, 0, 0];
  for (let i = 0; i < triangles.length; i += 9) {
    const n = i === at ? own : normal(i);
    if (dot(n, look) < ALIKE * Math.hypot(...n)) continue;
    if ([0, 3, 6].some((k) => Math.abs(dot(look, corner(triangles, i + k)) - level) > SAME_LEVEL)) continue;
    for (let k = 0; k < 3; k++) sum[k]! += n[k]!;
  }
  const all = Math.hypot(...sum);
  return sum.map((v) => v / all) as Point;
}

/**
 * The same job with the part lying another way. The sides and small turns were for the old way, so the app looks at the
 * part again. A post stays, because nothing says that it is no longer needed.
 */
export const lay = (job: Job, turned: Matrix): Job => {
  const next = laid(job, turned);
  return { ...next, sideIds: [], improve: { ...next.improve, steps: false, stepAngle: null }, asAdvised: true };
};
