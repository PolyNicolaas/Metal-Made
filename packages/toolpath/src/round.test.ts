import { expect, it } from 'vitest';
import { areaOf, climbLoops, covers } from './flat';
import { boxOf, trianglesOf, type Triangles } from './geometry';
import { HeightMap } from './height-map';
import { RoundReach } from './round';
import { riseOf } from './tip';

const R = 1.5;
const reachOver = (part: Triangles) => new RoundReach(part, boxOf(part), R, R / 8);

/** The lowest tip over points spread all over the faces, which can only be a little too low. */
function byPoints(t: Triangles, x: number, y: number, parts = 60): number {
  let best = -Infinity;
  for (let i = 0; i < t.length; i += 9)
    for (let a = 0; a <= parts; a++)
      for (let b = 0; a + b <= parts; b++) {
        const [u, v] = [a / parts, b / parts];
        const [px, py, pz] = [0, 1, 2].map((k) => t[i + k]! * (1 - u - v) + t[i + 3 + k]! * u + t[i + 6 + k]! * v) as [number, number, number];
        const away = Math.hypot(px - x, py - y);
        if (away < R) best = Math.max(best, pz - riseOf(R, away, true));
      }
  return best;
}

it('rests on faces, edges and corners just where a ball would', () => {
  // a roof with a corner that points up, over a block
  const roof = new Float32Array([...trianglesOf([0, 0, 0, 10, 8, 2]), ...[[0, 0, 2, 10, 0, 2, 5, 4, 7], [10, 0, 2, 10, 8, 2, 5, 4, 7], [10, 8, 2, 0, 8, 2, 5, 4, 7], [0, 8, 2, 0, 0, 2, 5, 4, 7]].flat()]);
  const reach = reachOver(roof);
  for (let i = 0; i < 60; i++) {
    const [x, y] = [-1.4 + ((i * 7.37) % 12.8), -1.4 + ((i * 3.19) % 10.8)];
    const [exact, near] = [reach.lowest(x, y), byPoints(roof, x, y)];
    if (near === -Infinity) continue;
    expect(exact).toBeGreaterThanOrEqual(near - 1e-4);
    expect(exact).toBeLessThan(near + 0.05);
  }
  expect(reach.lowest(5, 4)).toBeCloseTo(7, 6);
  expect(reach.lowest(-2, 4)).toBe(-Infinity);
});

it('keeps off a wall by its radius, and by less where only the round end passes it', () => {
  const reach = reachOver(trianglesOf([0, 0, 0, 10, 8, 5]));
  const area = (by: number) => 10 * 8 + 2 * (10 + 8) * by + Math.PI * by * by;
  expect(areaOf(reach.keepOff(1))).toBeCloseTo(area(R), 0);
  const low = 0.4; // below the top of the block
  expect(areaOf(reach.keepOff(5 - low))).toBeCloseTo(area(Math.sqrt(R * R - (R - low) ** 2)), 0);
  expect(reach.keepOff(5.01)).toEqual([]);
  for (const [x, y] of climbLoops(reach.keepOff(1)).flat()) expect(Math.hypot(Math.max(-x, 0, x - 10), Math.max(-y, 0, y - 8))).toBeGreaterThan(R - 0.006);
  // a pit stays open in the middle
  const ring = [[0, 0, 0, 12, 3, 5], [0, 9, 0, 12, 12, 5], [0, 0, 0, 3, 12, 5], [9, 0, 0, 12, 12, 5]].flatMap((b) => [...trianglesOf(b as [number, number, number, number, number, number])]);
  const pit = reachOver(new Float32Array(ring)).keepOff(1);
  expect([covers(pit, 6, 6), covers(pit, 4.4, 6), covers(pit, 4.6, 6)]).toEqual([false, true, false]);
});

it('a round end leaves a round groove, and a flat one a square groove', () => {
  const across = (round: boolean) => {
    const map = new HeightMap([0, 0, 0, 10, 10, 10], 0.1);
    map.cut(-3, 5, 6, 13, 5, 6, 2, { round });
    return [0.05, 1.05, 1.95, 2.05].map((d) => map.at(5, 5 + d));
  };
  across(true).forEach((h, i) => expect(h).toBeCloseTo([6 + riseOf(2, 0.05, true), 6 + riseOf(2, 1.05, true), 6 + riseOf(2, 1.95, true), 10][i]!, 2));
  expect(across(false)).toEqual([6, 6, 6, 10]);
});
