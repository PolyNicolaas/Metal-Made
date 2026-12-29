import type { Box } from '@metal-made/toolpath';
import type { Cuts } from './types';

export interface StockMesh {
  positions: Float32Array;
  indices: Uint32Array;
}
const EPSILON = 1e-4;

/** The surface of what is left of the blank, with about `across` cells along its longest side (surface nets). */
export function stockMesh(stock: Box, { views, barrels }: Cuts, across: number, bar = false): StockMesh {
  const cell = Math.max(stock[3] - stock[0], stock[4] - stock[1], stock[5] - stock[2]) / across;
  const [nx, ny, nz] = [0, 1, 2].map((i) => Math.ceil((stock[i + 3]! - stock[i]!) / cell) + 3) as [number, number, number];
  const [ox, oy, oz] = [stock[0] - cell, stock[1] - cell, stock[2] - cell];

  const [mx, my, radius] = [(stock[0] + stock[3]) / 2, (stock[1] + stock[4]) / 2, (stock[3] - stock[0]) / 2];
  // how deep each grid point lies in the stock, below zero outside
  const order = [...views]; // the view that cut one point away probably cut the next one too, so it is asked first
  const depth = new Float32Array(nx * ny * nz);
  for (let k = 0, q = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, q++) {
        const x = ox + i * cell;
        const y = oy + j * cell;
        const z = oz + k * cell;
        let d = Math.min(x - stock[0], stock[3] - x, y - stock[1], stock[4] - y, z - stock[2], stock[5] - z);
        if (bar) d = Math.min(d, radius - Math.hypot(x - mx, y - my));
        if (d >= 0) {
          d = Math.min(cell, d + EPSILON);
          for (let v = 0; v < order.length; v++) {
            const { pose: m, heights } = order[v]!;
            const above = m[6] * x + m[7] * y + m[8] * z;
            d = Math.min(d, heights.smooth(m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z) - above);
            if (d > -cell) continue;
            [order[0], order[v]] = [order[v]!, order[0]!];
            break; // as empty as it is kept
          }
          for (const barrel of barrels) if (d > -cell) d = Math.min(d, barrel.over(x, y, z));
        }
        depth[q] = Math.max(-cell, d);
      }

  const vertex = new Int32Array(depth.length).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  const along = [1, nx, nx * ny] as const;
  const corner = Array.from({ length: 8 }, (_, c) => (c & 1) + (c >> 1 & 1) * nx + (c >> 2) * nx * ny);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const q = (k * ny + j) * nx + i;
        let mask = 0;
        for (let c = 0; c < 8; c++) if (depth[q + corner[c]!]! > 0) mask |= 1 << c;
        if (mask === 0 || mask === 255) continue;
        // the vertex sits in the middle of where the surface crosses the cell's edges
        let [x, y, z, n] = [0, 0, 0, 0];
        for (let a = 0; a < 8; a++)
          for (const s of [1, 2, 4]) {
            if (a & s) continue;
            const va = depth[q + corner[a]!]!;
            const vb = depth[q + corner[a | s]!]!;
            if (va > 0 === vb > 0) continue;
            const t = va / (va - vb);
            x += (a & 1) + (s === 1 ? t : 0);
            y += ((a >> 1) & 1) + (s === 2 ? t : 0);
            z += ((a >> 2) & 1) + (s === 4 ? t : 0);
            n++;
          }
        vertex[q] = positions.length / 3;
        positions.push(ox + (i + x / n) * cell, oy + (j + y / n) * cell, oz + (k + z / n) * cell);

        const at = [i, j, k];
        for (let e = 0; e < 3; e++) {
          const u = (e + 1) % 3;
          const w = (e + 2) % 3;
          if (!at[u] || !at[w]) continue;
          const inside = depth[q]! > 0;
          if (inside === depth[q + along[e]!]! > 0) continue;
          const [a, b, c, d] = [vertex[q]!, vertex[q - along[u]!]!, vertex[q - along[u]! - along[w]!]!, vertex[q - along[w]!]!];
          if (inside) indices.push(a, b, c, a, c, d);
          else indices.push(a, c, b, a, d, c);
        }
      }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}
