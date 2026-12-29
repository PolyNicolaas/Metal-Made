import { expect, it } from 'vitest';
import { HeightMap } from './height-map';

it('blends heights on a map that is one cell wide', () => {
  const map = new HeightMap([0, 0, 0, 1, 4, 5], 1);
  map.h.set([1, 2, 3, 4]);
  expect([map.smooth(0.2, 1.5), map.smooth(0.9, 2)]).toEqual([2, 2.5]);
});
