import { areaOf, grow, overlap, rectangle, union, without, type Shape } from './flat';
import { boxOf, move, type Box, type Matrix, type Point, type Triangles } from './geometry';
import rules from './rules.json';
import { shadowsAt } from './slices';

/** Turned over about the table's X, so the left side of the blank stays on the left. */
export const TURNED_OVER: Matrix = [1, 0, 0, 0, -1, 0, 0, 0, -1];
const JOIN = rules.under.join; // above the very bottom, where the outline of the underside is sure
const STEPS_PER_MM = 1000;

/** A flat shape as triangles that face up, exact, in strips between the heights of its corners. */
function flat(shape: Shape, z: number): number[] {
  const edges = shape.flatMap((loop) => loop.map((a, i) => [a, loop[(i + 1) % loop.length]!] as const)).filter(([a, b]) => a.Y !== b.Y);
  const rows = [...new Set(edges.flatMap(([a, b]) => [a.Y, b.Y]))].sort((a, b) => a - b);
  const out: number[] = [];
  const at = (x: number, y: number): Point => [x / STEPS_PER_MM, y / STEPS_PER_MM, z];
  rows.slice(1).forEach((high, i) => {
    const low = rows[i]!;
    const crossing = edges
      .filter(([a, b]) => Math.min(a.Y, b.Y) <= low && Math.max(a.Y, b.Y) >= high)
      .map(([a, b]) => [low, high].map((y) => a.X + ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y)) as [number, number])
      .sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (let k = 0; k + 1 < crossing.length; k += 2) {
      const [l, r] = [crossing[k]!, crossing[k + 1]!];
      out.push(...at(l[0], low), ...at(r[0], low), ...at(r[1], high), ...at(l[0], low), ...at(r[1], high), ...at(l[1], high));
    }
  });
  return out;
}
/** The upright walls of a shape between two heights. */
const walls = (shape: Shape, low: number, high: number): number[] =>
  shape.flatMap((loop) =>
    loop.flatMap((a, i) => {
      const b = loop[(i + 1) % loop.length]!;
      const [ax, ay, bx, by] = [a.X, a.Y, b.X, b.Y].map((v) => v / STEPS_PER_MM) as [number, number, number, number];
      return [ax, ay, low, bx, by, low, bx, by, high, ax, ay, low, bx, by, high, ax, ay, high];
    }),
  );

/** What is open in the underside of a part: the mouths of its holes and hollows. */
function mouths(turned: Triangles): Shape {
  const top = boxOf(turned)[5];
  const height = top - JOIN;
  const under = shadowsAt(turned, [height]).get(height)!;
  const filled = union(under.filter((loop) => areaOf([loop]) > 0));
  // specks and gaps between faces are no holes
  const open = without(filled, under);
  return grow(grow(open, -rules.leastMouth / 2), rules.leastMouth / 2);
}

/** How much blank must stay above a part this tall, so that the jaws hold nothing that is cut from below. */
export const aboveForUnder = (height: number, held: number) => held + rules.gripGap + rules.pastMiddle - height / 2;

/** Whether the underside of a part has holes or hollows to cut from below. */
export const hasMouths = (triangles: Triangles) => mouths(move(triangles, TURNED_OVER)).length > 0;

/**
 * The blank turned over, as a shape to cut from above: everything stays but the holes and hollows in the underside of the part.
 * They are cut straight through what is below the part, so all of the vise's and the post's material stays around them.
 * A hole that goes through is only cut halfway, because the other half is reached from the other side.
 * Null when the underside has none. `stock` and `placed` are how the part lies in the blank afterwards.
 */
export function fromBelow(placed: Triangles, stock: Box): Triangles | null {
  const middle = [0, 1, 2].map((k) => (stock[k]! + stock[k + 3]!) / 2) as Point;
  const turned = move(placed, TURNED_OVER, middle.map((v, k) => (k ? 2 * v : 0)) as Point);
  const open = mouths(turned);
  if (!open.length) return null;
  const box = boxOf(turned);
  const blank = [rectangle(stock[0], stock[1], stock[3], stock[4])];
  const kept = without(blank, open);
  // the smooth shank passes through the scrap too, and would otherwise be kept off the edge that this is for
  const scrap = without(blank, grow(open, rules.mouthRoom));
  const ledge = box[5] + rules.mouthRoom;
  const through = without(open, shadowsAt(turned, [box[2] - 1]).get(box[2] - 1)!);
  const halfway = (box[2] + box[5]) / 2 - rules.pastMiddle;
  return new Float32Array([
    ...turned,
    ...flat(scrap, stock[5]),
    ...walls(scrap, ledge, stock[5]),
    ...flat(kept, ledge),
    ...walls(kept, box[5], ledge),
    // a little wider, so nothing is open between it and the wall of the hole
    ...(areaOf(through) > 0 ? flat(overlap(grow(through, 1), blank), halfway) : []),
  ]);
}
