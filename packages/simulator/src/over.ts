import { apply, HeightMap, multiply, TURNED_OVER, type Box, type Point } from '@metal-made/toolpath';
import type { Left } from './types';

/** The same cuts, seen from a blank that was turned over in its place. */
export function turnedOver(left: Left, stock: Box): Left {
  const by: Point = [0, stock[1] + stock[4], stock[2] + stock[5]];
  return left.map(({ pose, heights, fine, box }) => {
    const [x, y, z] = apply(pose, ...by);
    const moved = box.map((v, k) => v - [x, y, z][k % 3]!) as Box;
    const copy = (from: HeightMap) => {
      const map = new HeightMap(moved, from.cell);
      map.h.set(from.h.subarray(0, map.h.length).map((h) => h - z));
      return map;
    };
    return { pose: multiply(pose, TURNED_OVER), box: moved, heights: copy(heights), fine: copy(fine) };
  });
}
