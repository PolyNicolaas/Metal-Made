import { coarser, rectangle, union, type Shape, type XY } from './flat';
import { apply, inRound, type Box, type Matrix } from './geometry';
import type { HeightMap } from './height-map';
import type { Layout } from './layout';
import type { Meets, Probe } from './path';
import rules from './rules.json';
import { riseOf } from './tip';
import type { SidePlan } from './types';

const EDGE_SLACK = rules.standing.edgeSlack;
export const STANDING = rules.standing.standing;
export const LOOK_DOWN = rules.standing.lookDown;
const TOP_STEP = rules.standing.topStep;
const SKIN = rules.standing.skin; // above a round end, where it feels for what is left

export const outside = (b: Box, x: number, y: number) => x < b[0] || x > b[3] || y < b[1] || y > b[4];

/** Whether a spot on the table still holds stock after the sides cut so far. A skin thinner than `least` doesn't count. */
export function standing({ stock, bar }: Pick<Layout, 'stock' | 'bar'>, done: SidePlan[], least = STANDING) {
  let last = done[0]; // the side that cut one spot probably cut the next one too
  return ([x, y, z]: readonly [number, number, number]) => {
    if (x < stock[0] || x > stock[3] || y < stock[1] || y > stock[4] || z < stock[2] || z > stock[5]) return false;
    // a real bar is never quite round or in the middle
    if (bar && !inRound(stock, x, y, rules.barRoom)) return false;
    if (last?.heights.isCut(last.view, x, y, z, least)) return false;
    for (const side of done) {
      if (side === last || !side.heights.isCut(side.view, x, y, z, least)) continue;
      last = side;
      return false;
    }
    return true;
  };
}

export const ring = (radius: number, n: number): XY[] => Array.from({ length: n }, (_, i) => [Math.cos((i * 2 * Math.PI) / n) * radius, Math.sin((i * 2 * Math.PI) / n) * radius]);

/** Whether stock really stands above a height at a spot. It remembers how far down each cell is empty, because shanks ask for it over and over. */
export function standsAbove(map: HeightMap, stands: ((x: number, y: number, z: number) => boolean) | null, careful: boolean) {
  const emptyTo = map.h.slice(); // what is empty stays so, because cutting only takes away
  const half = map.cell / 2;
  // the corners too, because other sides cut across this cell. A shank that could only rub needs less care than one that hits.
  const corners: XY[] = careful ? [[0, 0], [half, half], [half, -half], [-half, half], [-half, -half]] : [[0, 0]];
  return (k: number, height: number): boolean => {
    const top = Math.min(map.h[k]!, emptyTo[k]!);
    if (top <= height || !stands) return top > height;
    const [mx, my] = map.middleOf(k);
    let z = top - TOP_STEP / 2;
    while (z > height && !corners.some(([a, b]) => stands(mx + a, my + b, z))) z -= TOP_STEP;
    emptyTo[k] = z + TOP_STEP / 2;
    return z > height;
  };
}

/** Heights to look at in a layer, its very top included, because other sides can leave a skin there. */
export function looksBetween(z: number, from: number, step: number): number[] {
  const out = [from - LOOK_DOWN / 10];
  for (let h = z + LOOK_DOWN / 2; h < from - LOOK_DOWN / 2; h += step) out.push(h);
  return out;
}

/** The blank between two heights as a shape, less what the sides before took. Rounded up, because the maps of those sides are coarse. */
export function stockIn(stock: Box, cell: number, z: number, from: number, stands: (x: number, y: number, z: number) => boolean, last: Shape): Shape {
  const half = cell / 2;
  const heights = looksBetween(z, from, cell);
  const found: Shape = [];
  const holds = (x: number, y: number) => heights.some((h) => stands(x, y, h) || stands(x - half, y - half, h) || stands(x + half, y - half, h) || stands(x - half, y + half, h) || stands(x + half, y + half, h));
  for (let y = stock[1] + half; y < stock[4] + half; y += cell) {
    let start: number | null = null;
    for (let x = stock[0] + half; ; x += cell) {
      const inside = x < stock[3] + half;
      const held = inside && holds(x, y);
      if (held) start ??= x;
      else if (start !== null) {
        found.push(rectangle(start - cell, y - cell, x, y + cell));
        start = null;
      }
      if (!inside) break;
    }
  }
  // the same object for the same stock, so the layer below can use its passes again
  return JSON.stringify(found) === known.get(last) ? last : remember(coarser(union(found), half / 2), JSON.stringify(found));
}
const known = new WeakMap<Shape, string>();
function remember(shape: Shape, from: string): Shape {
  known.set(shape, from);
  return shape;
}

/** A spot on the end of the tool, and how far that lies above the tip. */
type EndSpot = [x: number, y: number, rise: number];
export const onEnd = (spots: XY[], radius: number, round?: boolean) => spots.map(([x, y]): EndSpot => [x, y, riseOf(radius, Math.hypot(x, y), round)]);

/** Spots spread over the end of the tool, to feel for stock with. */
export function toolSpots(radius: number, cell: number, round?: boolean): EndSpot[] {
  const spots: XY[] = [[0, 0]];
  const widest = Math.max(0.6, 1 - Math.max(0.1, cell / radius));
  for (const share of round ? [0.25, 0.5, 0.7, widest] : [0.5, widest]) spots.push(...ring(radius * share, 10));
  return onEnd(spots, radius, round);
}

export interface Feeler {
  stock: Box;
  radius: number;
  /** The lowest Y where the tool stays clear of what is below, for a tip at this depth. */
  minY: (z: number) => number;
  back: Matrix;
  spots: EndSpot[];
  round?: boolean | undefined;
  stands: ((p: readonly [number, number, number]) => boolean) | null;
  /** Whether a shank wider than the cutter runs into what still stands. Null when it can't. */
  shankMeets: ((x: number, y: number, z: number) => boolean) | null;
}
/** Tells what the tool meets at a depth, looking up to `height` above it. */
export function feel({ stock, radius, minY, back, spots, round, stands, shankMeets }: Feeler, z: number, height: number): Probe {
  const heights: number[] = round ? [z + SKIN] : [];
  for (let h = Math.min(0.35, height * 0.9); h <= height; h += 0.5) heights.push(z + h);
  if (!heights.length) heights.push(z + 0.35);
  const lowest = minY(z);
  return (x, y): Meets => {
    if (y < lowest || shankMeets?.(x, y, z)) return 'blocked';
    const dx = Math.max(stock[0] - x, 0, x - stock[3]);
    const dy = Math.max(stock[1] - y, 0, y - stock[4]);
    if (dx * dx + dy * dy > (radius - EDGE_SLACK) ** 2) return 'air';
    if (!stands) return 'stock';
    return spots.some(([a, b, rise]) => heights.some((h) => stands(apply(back, x + a, y + b, h + rise)))) ? 'stock' : 'air';
  };
}
