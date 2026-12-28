import type { Point } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { WidthGauge } from './width';

const RADIUS = 1.5;
const SHALLOW = 0.1;
/** Stock everywhere right of x = 0, up to z = 0. */
const stands = (x: number, _: number, z: number) => x > 0 && z < 0;
const widest = (gauge: WidthGauge, a: Point, b: Point) => gauge.widest(a, b, RADIUS, SHALLOW, [], stands);

it('measures the strip that a tool takes along an edge', () => {
  const x = 0.3 - RADIUS;
  expect(widest(new WidthGauge(), [x, 0, -1], [x, 10, -1])).toBeCloseTo(0.3, 0);
  expect(widest(new WidthGauge(), [0, 0, -1], [0, 10, -1])).toBeCloseTo(RADIUS, 0);
  expect(widest(new WidthGauge(), [5, 0, -1], [5, 10, -1])).toBeCloseTo(2 * RADIUS, 1);
});

it('knows what an earlier move took, and only down to where it went', () => {
  const gauge = new WidthGauge();
  gauge.add([5, 0, -1], [5, 10, -1], RADIUS);
  expect(widest(gauge, [5, 0, -1], [5, 10, -1])).toBe(0);
  expect(widest(gauge, [5.3, 2, -1], [5.3, 8, -1])).toBeLessThan(0.6);
  expect(widest(gauge, [5, 0, -2], [5, 10, -2])).toBeCloseTo(2 * RADIUS, 1);
});

it('leaves out cuts that are shallow', () => {
  expect(widest(new WidthGauge(), [5, 0, -SHALLOW], [5, 10, -SHALLOW])).toBe(0);
});

it('counts going straight down into stock as cutting with the whole tool', () => {
  const gauge = new WidthGauge();
  expect(widest(gauge, [5, 5, 1], [5, 5, -1])).toBe(2 * RADIUS);
  expect(widest(gauge, [-RADIUS, 5, 1], [-RADIUS, 5, -1])).toBe(0);
  gauge.add([5, 0, -1], [5, 10, -1], RADIUS);
  expect(widest(gauge, [5, 5, 1], [5, 5, -1])).toBe(0);
});

it('coming down beside a wall may touch it, but not land on it', () => {
  const down = (x: number) => widest(new WidthGauge(), [x - RADIUS, 5, 1], [x - RADIUS, 5, -1]);
  expect(down(0.08)).toBe(0);
  expect(down(0.4)).toBe(2 * RADIUS);
});
