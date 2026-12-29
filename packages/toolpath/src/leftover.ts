import { apply, inRound, type Box, type Triangles } from './geometry';
import { eachSpot } from './height-map';
import type { Layout } from './layout';
import rules from './rules.json';
import type { SidePlan } from './types';

const CELLS_ACROSS = rules.leftover.cellsAcross;
const FINEST = rules.leftover.finest;
const STANDING = rules.leftover.standing;

/** Marks the cells of a box that lie inside a closed part. */
export function insideOf(triangles: Triangles, box: Box, cell: number) {
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((box[k + 3]! - box[k]!) / cell)) as [number, number, number];
  const columns = new Map<number, { z: number; facing: number }[]>();
  eachSpot(triangles, { x0: box[0], y0: box[1], cell, nx, ny }, (k, z, facing) => {
    const column = columns.get(k);
    if (column) column.push({ z, facing });
    else columns.set(k, [{ z, facing }]);
  });
  const filled = new Uint8Array(nx * ny * nz);
  for (const [k, column] of columns) {
    column.sort((a, b) => a.z - b.z);
    let depth = 0;
    column.forEach(({ z, facing }, i) => {
      depth -= facing;
      const next = column[i + 1];
      if (depth <= 0 || !next) return;
      const last = Math.min(nz - 1, Math.floor((next.z - box[2]) / cell - 0.5));
      for (let q = Math.max(0, Math.ceil((z - box[2]) / cell - 0.5)); q <= last; q++) filled[q * nx * ny + k] = 1;
    });
  }
  return { filled, nx, ny, nz };
}

/** Cubic millimetres of stock still standing around the part, leaving out what lies against it or below it. */
export function leftover(triangles: Triangles, { stock, bar, part: [, , partBottom] }: Pick<Layout, 'stock' | 'bar' | 'part'>, sides: SidePlan[]): number {
  const cell = Math.max(FINEST, Math.max(stock[3] - stock[0], stock[4] - stock[1], stock[5] - stock[2]) / CELLS_ACROSS);
  const { filled, nx, ny, nz } = insideOf(triangles, stock, cell);
  const near = Math.max(1, Math.round(rules.leftoverNearPart / cell));
  const skip = new Uint8Array(filled.length);
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        if (!filled[(z * ny + y) * nx + x]) continue;
        for (let c = Math.max(0, z - near); c <= Math.min(nz - 1, z + near); c++)
          for (let b = Math.max(0, y - near); b <= Math.min(ny - 1, y + near); b++)
            for (let a = Math.max(0, x - near); a <= Math.min(nx - 1, x + near); a++) skip[(c * ny + b) * nx + a] = 1;
      }
  let count = 0;
  for (let z = Math.max(0, Math.ceil((partBottom - stock[2]) / cell) + near); z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        if (skip[(z * ny + y) * nx + x]) continue;
        const spot = [stock[0] + (x + 0.5) * cell, stock[1] + (y + 0.5) * cell, stock[2] + (z + 0.5) * cell] as const;
        if (bar && !inRound(stock, spot[0], spot[1])) continue;
        const stands = sides.every(({ view, heights }) => {
          const p = apply(view, ...spot);
          return heights.smooth(p[0], p[1]) - p[2] > STANDING;
        });
        if (stands) count++;
      }
  return count * cell ** 3;
}
