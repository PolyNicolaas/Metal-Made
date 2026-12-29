import { boxOf, move, SAME, type Box, type Triangles } from './geometry';
import { postSolid, postUnder, widestPost, type Post, type PostRoom } from './post';
import type { PlanInput } from './types';

export interface Layout {
  /** The stock as a box on the table, measured from the centre of rotation. */
  stock: Box;
  /** Whether it is a round bar, as wide as that box. */
  bar: boolean;
  part: Box;
  triangles: Triangles;
  /** The post under the part. */
  post: Post | null;
  /** What there is room for under the part. Null when no post is wanted. */
  room: PostRoom | null;
  /** The part and its post, which the tool must stay out of. */
  solid: Triangles;
  /** Height of the table. */
  table: number;
  /** Lowest height that is free of the vise. */
  aboveJaws: number;
}

/** Puts the part in the stock and the stock on the table. */
export function layOut({ triangles, stock, part, mill, post: wanted }: PlanInput, gripGap: number): Layout {
  const table = -mill.tableOffset;
  const [x, y] = stock.centre;
  const [w, d, h] = stock.size;
  const underside = stock.top - h;
  // a bar goes on through the table, where nothing gets to it
  const box: Box = [x - w / 2, y - d / 2, table + (stock.bar ? Math.max(0, underside) : underside), x + w / 2, y + d / 2, table + underside + h];
  const b = boxOf(triangles);
  const placed = move(triangles, SAME, [x + part.shift[0] - (b[0] + b[3]) / 2, y + part.shift[1] - (b[1] + b[4]) / 2, box[5] - part.below - b[5]]);
  const aboveJaws = table + stock.jawTop + gripGap;
  const room = wanted ? widestPost(placed, wanted.width) : null;
  const post = wanted && room ? postUnder(boxOf(placed)[2], aboveJaws, wanted.width, room) : null;
  return { stock: box, bar: Boolean(stock.bar), part: boxOf(placed), triangles: placed, post, room, solid: post ? new Float32Array([...placed, ...postSolid(post)]) : placed, table, aboveJaws };
}
