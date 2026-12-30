import { expect, it } from 'vitest';
import { heightAfter } from './swept';

it('a flat end leaves a flat floor, and a round one ridges as high as its passes are apart', () => {
  const passes = [0, 1, 2].map((middle) => ({ middle, tip: 0 }));
  expect(heightAfter(passes, { radius: 1, round: false })(0.5)).toBe(0);
  expect(heightAfter(passes, { radius: 1, round: true })(0.5)).toBeCloseTo(1 - Math.sqrt(0.75));
  expect(heightAfter(passes, { radius: 1, round: false })(-1.5)).toBe(Infinity);
});
