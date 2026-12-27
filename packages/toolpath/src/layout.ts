import { boxOf, move, SAME, type Box, type Triangles } from './geometry';
import type { PlanInput } from './types';

export interface Layout {
  /** The stock as a box on the table, measured from the centre of rotation. */
  stock: Box;
  part: Box;
  triangles: Triangles;
  /** Height of the table. */
  table: number;
  /** Lowest height that is free of the vise. */
  aboveJaws: number;
}

/** Puts the part in the stock and the stock on the table. */
export function layOut({ triangles, stock, part, mill }: PlanInput, gripGap: number): Layout {
  const table = -mill.tableOffset;
  const [x, y] = stock.centre;
  const [w, d, h] = stock.size;
  const underside = stock.top - h;
  const box: Box = [x - w / 2, y - d / 2, table + underside, x + w / 2, y + d / 2, table + underside + h];
  const b = boxOf(triangles);
  const placed = move(triangles, SAME, [x + part.shift[0] - (b[0] + b[3]) / 2, y + part.shift[1] - (b[1] + b[4]) / 2, box[5] - part.below - b[5]]);
  return { stock: box, part: boxOf(placed), triangles: placed, table, aboveJaws: table + stock.jawTop + gripGap };
}
