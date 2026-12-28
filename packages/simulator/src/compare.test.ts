import { HeightMap, type Box } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { compare } from './index';

/** A closed box as triangles that face outwards. */
function box([x0, y0, z0, x1, y1, z1]: Box): Float32Array {
  const c = (i: number) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
  const faces = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] as const;
  return new Float32Array(faces.flatMap(([a, b, d, e]) => [a, b, d, a, d, e].flatMap(c)));
}
const stock: Box = [0, 0, 0, 20, 20, 12];
const part = box([4, 4, 2, 16, 16, 10]);
const CELL = 0.2;
/** The blank seen from above, cut around the part and down to a height over it. */
function cutTo(top: number, shiftX = 0) {
  const heights = new HeightMap(stock, CELL);
  for (let i = 0; i < heights.h.length; i++) {
    const [x, y] = heights.middleOf(i);
    const over = x > 4 && x < 16 + shiftX && y > 4 && y < 16;
    heights.h[i] = over ? top : 2;
  }
  return compare(part, stock, { views: [{ pose: [1, 0, 0, 0, 1, 0, 0, 0, 1], heights }], barrels: [] }, CELL);
}

it('finds nothing left on a part that is cut to size', () => {
  const { most, share } = cutTo(10);
  expect(most).toBeLessThan(0.15);
  expect(share).toBeGreaterThan(0.98);
});

it('measures what is left on top and beside the part', () => {
  expect(cutTo(11).most).toBeCloseTo(1, 1);
  expect(Math.abs(cutTo(10, 1.4).most - 1.4)).toBeLessThan(CELL);
  expect(cutTo(11).share).toBeLessThan(0.85);
});

it('measures a cut into the part as below zero', () => {
  const { off, most } = cutTo(9);
  expect(Math.min(...off.filter((v) => !Number.isNaN(v)))).toBeCloseTo(-1, 1);
  expect(most).toBeLessThan(0.15);
});

it('places a wall more precisely than its own cells, with a finer map', () => {
  const [coarse, fine] = [1, 0.05].map((cell) => {
    const map = new HeightMap(stock, cell);
    for (let i = 0; i < map.h.length; i++) {
      const [x, y] = map.middleOf(i);
      map.h[i] = x > 4 && x < 16.2 && y > 4 && y < 16 ? 10 : 2;
    }
    return map;
  }) as [HeightMap, HeightMap];
  const { most, thick, mesh, off } = compare(part, stock, { views: [{ pose: [1, 0, 0, 0, 1, 0, 0, 0, 1], heights: coarse, fine }], barrels: [] }, 1);
  const onWall = [...off].filter((_, i) => mesh.positions[i * 3]! > 15 && Math.abs(mesh.positions[i * 3 + 1]! - 10) < 3 && Math.abs(mesh.positions[i * 3 + 2]! - 6) < 2);
  expect(onWall.length).toBeGreaterThan(5);
  for (const v of onWall) expect(v).toBeCloseTo(0.2, 1);
  expect(most).toBeLessThan(0.3);
  expect(thick).toBeGreaterThan(0.1);
});
