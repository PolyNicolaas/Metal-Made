import { HeightMap, type Box, type Matrix } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { turnedOver } from './over';

const FLAT: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];

it('keeps every column in place, wherever the blank stands', () => {
  // shifting the edges of this blank rounds them, which must not add a row of cells
  const stock: Box = [-16.05, -16.05, 3, -16.05 + 5.4, -16.05 + 5.4, 20];
  const heights = new HeightMap(stock, 0.1);
  heights.h.forEach((_, k) => (heights.h[k] = 3 + (k % 17)));
  const [after] = turnedOver([{ pose: FLAT, box: stock, heights, fine: heights }], stock);
  expect([after!.heights.nx, after!.heights.ny]).toEqual([heights.nx, heights.ny]);
  for (const k of [0, 100, 1000, heights.h.length - 1]) {
    const [x, y] = heights.middleOf(k);
    const [, up, out] = [0, -(stock[1] + stock[4]), -(stock[2] + stock[5])];
    expect(after!.heights.at(x, y + up)).toBeCloseTo(heights.h[k]! + out, 4);
  }
});
