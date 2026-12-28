import { describe, expect, it } from 'vitest';
import { areaOf, point, without, type Shape, type XY } from './flat';
import { peel, stepFor } from './peel';

const RADIUS = 1.5;
const WIDTH = 0.3;
const path = (...points: XY[]) => points.map(([x, y]) => point(x, y));
const square = (size: number): Shape => [path([0, 0], [size, 0], [size, size], [0, size])];
const how = { radius: RADIUS, width: WIDTH, sharpest: 0.25 * RADIUS, widest: 2 * RADIUS };

it('a pass moves over less in a sharper bend, and never more than the width of the cut', () => {
  const steps = [0.4, 1.5, 3, 100].map((bend) => stepFor(bend, RADIUS, WIDTH));
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  expect(steps[0]).toBeGreaterThan(0);
  expect(steps.at(-1)).toBeLessThanOrEqual(WIDTH);
  expect(steps.at(-1)).toBeGreaterThan(WIDTH * 0.95);
});

describe.each<[string, Shape, number]>([
  ['closed on all sides', [], 1],
  ['open at one side', [path([-5, -1], [0.2, -1], [0.2, 11], [-5, 11])], 0],
])('a pocket that is %s', (_, free, entries) => {
  const room = square(10);
  const made = peel({ room, free, ...how });
  it('is cleared up to its walls, apart from the corners a round tool path leaves', () => {
    expect(made.entries).toHaveLength(entries);
    expect(areaOf(without(room, made.free))).toBeLessThan(0.3);
  });
  it('never moves the tool out of it', () => {
    for (const { points } of made.passes) for (const [x, y] of points) for (const v of [x, y]) expect(Math.abs(v - 5)).toBeLessThan(5.01);
  });
  it('takes no strip wider than allowed', () => {
    for (const { step } of made.passes) expect(step).toBeLessThanOrEqual(WIDTH);
  });
});
