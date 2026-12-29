import { HeightMap, boxOf, gridFor, partTops, type Box, type Point, type Triangles } from '@metal-made/toolpath';
import rules from './rules.json';

const r = rules.steps;
const QUARTER = 90;
const STEEP = rules.steps.steep;
const degrees = (radians: number) => (radians * 180) / Math.PI;
const fromMultiple = (v: number, of: number) => Math.abs(v - Math.round(v / of) * of);

/** The compass direction of each way the tool looks at the part from the side, in degrees. */
export const bearing = ([x, y]: Point) => degrees(Math.atan2(y, x));

/** Points on the outline of the part, slice by slice from the bottom. */
function outlines(t: Triangles, box: Box): [number, number][][] {
  const slices = Array.from({ length: Math.ceil((box[5] - box[2]) / r.slice) || 1 }, (): [number, number][] => []);
  for (let i = 0; i < t.length; i += 9)
    for (const [a, b] of [[0, 3], [3, 6], [6, 0]] as const) {
      const [low, high] = t[i + a + 2]! < t[i + b + 2]! ? [i + a, i + b] : [i + b, i + a];
      const [from, to] = [t[low + 2]!, t[high + 2]!];
      for (let k = Math.max(0, Math.ceil((from - box[2]) / r.slice - 0.5)); k < slices.length; k++) {
        const z = box[2] + (k + 0.5) * r.slice;
        if (z > to || to === from) break;
        const f = (z - from) / (to - from);
        slices[k]!.push([t[low]! + (t[high]! - t[low]!) * f, t[low + 1]! + (t[high + 1]! - t[low + 1]!) * f]);
      }
    }
  return slices;
}

/**
 * How far to turn the part between cuts so that round shapes come out round where the tool can't get from above:
 * those that are hidden, and those below `reached`, the lowest height it comes to.
 * Null when the part has none. `looks` are the level directions the tool already comes from.
 */
export function stepFor(triangles: Triangles, looks: Point[], reached = -Infinity): number | null {
  const start = looks[0] ? bearing(looks[0]) : 0;
  const box = boxOf(triangles);
  const tops = new HeightMap(box, gridFor([box[3] - box[0], box[4] - box[1], box[5] - box[2]]));
  tops.h.set(partTops(triangles, tops));
  const slices = outlines(triangles, box);
  const off: { angle: number; radius: number }[] = [];
  let all = 0;
  let hidden = 0;
  for (let i = 0; i < triangles.length; i += 9) {
    const t = triangles.subarray(i, i + 9) as unknown as [number, number, number, number, number, number, number, number, number];
    const [ux, uy, uz, vx, vy, vz] = [t[3] - t[0], t[4] - t[1], t[5] - t[2], t[6] - t[0], t[7] - t[1], t[8] - t[2]];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const size = Math.hypot(nx, ny, nz);
    if (!size) continue;
    all += size / 2;
    if (Math.abs(nz) / size > STEEP) continue;
    // a wall comes out right when the tool looks straight at it or along it
    const angle = degrees(Math.atan2(ny, nx)) - start;
    if (fromMultiple(angle, QUARTER) < r.offBy) continue;
    const [x, y, z] = [(t[0] + t[3] + t[6]) / 3, (t[1] + t[4] + t[7]) / 3, (t[2] + t[5] + t[8]) / 3];
    const out = Math.hypot(nx, ny) || 1;
    if (z >= reached && tops.at(x + (nx / out) * tops.cell, y + (ny / out) * tops.cell) < z + r.hiddenBy) continue;
    // only what bulges out: the tool passes along it, but a hollow stays out of its way at every angle
    const slice = slices[Math.min(slices.length - 1, Math.floor((z - box[2]) / r.slice))]!;
    const reach = (x * nx + y * ny) / out;
    if (slice.some(([a, b]) => (a * nx + b * ny) / out > reach + r.bulge)) continue;
    const [left, right, near, far] = [0, 1].flatMap((k) => [Math.min, Math.max].map((pick) => slice.reduce((v, p) => pick(v, p[k]!), k ? y : x))) as [number, number, number, number];
    hidden += size / 2;
    off.push({ angle, radius: Math.hypot(x - (left + right) / 2, y - (near + far) / 2) });
  }
  if (hidden < Math.max(r.leastArea, all * r.leastShare)) return null;
  // flat walls at an even angle need no more than that angle
  for (const parts of [2, 3]) if (off.every(({ angle }) => fromMultiple(angle, QUARTER / parts) < r.sameAngle)) return QUARTER / parts;
  // straight cuts around a circle leave a corner between them, and this step keeps it low
  const radius = off.reduce((most, o) => Math.max(most, o.radius), 0);
  const step = Math.max(r.smallest, degrees(2 * Math.acos(radius / (radius + r.leave))));
  return QUARTER / Math.ceil(QUARTER / step - 1e-6);
}
