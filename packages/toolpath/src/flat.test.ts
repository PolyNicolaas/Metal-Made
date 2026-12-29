import { expect, it } from 'vitest';
import { areaOf, grow, point, union, type XY } from './flat';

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

it('keeps an outline where slivers meet at its edge', () => {
  // from the side of a chess knight, where the whole outline was lost at one height
  const slivers = [path([-4.355, 49.095], [-4.455, 48.913], [-4.622, 48.608], [-4.63, 48.594], [-4.582, 48.681]), path([-4.582, 48.681], [-4.63, 48.594], [-4.624, 48.604])];
  const outline = [path([5.185, 48.676], [-2.787, 51.46], [-4.309, 49.18], [-4.458, 48.908], [-4.479, 48.868], [-4.546, 48.746], [-4.624, 48.604], [-4.553, 48.732], [-4.546, 48.746], [-4.503, 48.824])];
  expect(areaOf(outline)).toBeCloseTo(12.95, 2);
  expect(areaOf(union(slivers, outline))).toBeCloseTo(12.95, 1);
});
