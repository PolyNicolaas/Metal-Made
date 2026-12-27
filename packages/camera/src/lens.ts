import { apply, inverse, type Point } from '@metal-made/toolpath';
import { add, scale } from './linear';
import type { Lens, Matches, Pixel, Pose } from './types';

const NEAREST = 1e-3;

const bent = (l: Lens, r: number) => 1 + r * (l.bend + r * l.bendMore);
function toPixel(l: Lens, x: number, y: number): Pixel {
  const d = bent(l, x * x + y * y);
  return [l.focusX * x * d + l.centreX, l.focusY * y * d + l.centreY];
}

/** The direction a pixel looks in, at distance 1. */
export function direction(l: Lens, [u, v]: Pixel): Pixel {
  const atX = (u - l.centreX) / l.focusX;
  const atY = (v - l.centreY) / l.focusY;
  let [x, y] = [atX, atY];
  for (let i = 0; i < 12; i++) {
    const d = bent(l, x * x + y * y);
    [x, y] = [atX / d, atY / d];
  }
  return [x, y];
}

/** Where a point shows up in the picture, and how far away it is. Null when it is behind the camera. */
export function project(l: Lens, { turn, shift }: Pose, p: Point): [number, number, number] | null {
  const [x, y, z] = add(apply(turn, ...p), shift);
  return z > NEAREST ? [...toPixel(l, x / z, y / z), z] : null;
}

/** Where the camera is, as seen by the thing it looks at. */
export const eyeOf = ({ turn, shift }: Pose): Point => apply(inverse(turn), ...scale(shift, -1));

const BEHIND = 1e4; // a miss so large that no fit keeps it
/** How far, across and down, each point is from where the picture shows it. */
export function missesOf(l: Lens, pose: Pose, { points, pixels }: Matches, out: number[] = [], weight = 1): number[] {
  points.forEach((p, i) => {
    const at = project(l, pose, p);
    if (at) out.push((at[0] - pixels[i]![0]) * weight, (at[1] - pixels[i]![1]) * weight);
    else out.push(BEHIND, BEHIND);
  });
  return out;
}
