import { expect, it } from 'vitest';
import { areaOf, grow, point, type XY } from './flat';

const path = (...points: XY[]) => points.map(([x, y]) => point(x, y));
const square = path([0, 0], [10, 0], [10, 10], [0, 10]);

it('keeps a shape with a hairline hole at its lowest point', () => {
  const hairline = path([5, 10], [5.002, 10], [5.001, 10.002]);
  const holed = areaOf([hairline]) < 0 ? hairline : [...hairline].reverse();
  expect(areaOf([holed])).toBeLessThan(0);
  expect(areaOf(grow([holed, square], 1))).toBeCloseTo(areaOf(grow([square], 1)), 3);
  expect(areaOf(grow([holed, square], 1))).toBeGreaterThan(100);
});

it('still keeps a real hole open', () => {
  const hole = path([3, 3], [3, 7], [7, 7], [7, 3]);
  expect(areaOf([hole])).toBeCloseTo(-16);
  expect(areaOf(grow([square, hole], 1))).toBeCloseTo(areaOf(grow([square], 1)) - 4, 1);
});
