import { areaOf, climbLoops, coarser, covers, grow, rectangle, union, without, type Shape, type XY } from './flat';
import { apply, boxOf, inverse, move, multiply, SAME, turnBox, type Box, type Matrix, type Triangles } from './geometry';
import { HeightMap, partTops } from './height-map';
import type { Layout } from './layout';
import { closeTo, nearest, PathWriter, trim, type Meets, type Probe, type Track } from './path';
import { narrowPath, type Layer } from './narrow';
import { RoundReach } from './round';
import rules from './rules.json';
import { flatFaces, shadowsAt, type FlatFace } from './slices';
import { riseOf } from './tip';
import type { Finding, Move, PathItem, PlanInput, Side, SidePlan, ToolUse } from './types';

const NOTHING_TO_DO = 0.01;
const SAME_LEVEL = 0.006;
const WALL_SLACK = 0.01; // so a track that touches the wall is not counted as inside it
const FACET_SLACK = 0.02; // curves are flat facets, so the path may sit this much inside one
const EDGE_SLACK = 0.02;
const STANDING = 0.05;
const MAX_RINGS = 2000;
const LOOK_DOWN = 0.1;
const TOP_STEP = 0.1;
const SAME_AREA = 0.3;
const SHANK_FEEL = 0.95; // share of its gap that a shank looks into, so walls cut at the full gap stay reachable
const WALL_FEEL = 0.3; // of a cell: nearer, the coarse maps see the wall itself as stock
const OPPOSITE = 0.9999;
const SKIN = 0.02; // above a round end, where it feels for what is left
const LEAST_STEP = 0.004;
const ROUND_CELLS = 8; // in the radius of a round end
const UNCUT = 0.02; // mm² between two passes that neither comes near

/** The job as one of its tools sees it. */
type SideInput = PlanInput & ToolUse;

const outside = (b: Box, x: number, y: number) => x < b[0] || x > b[3] || y < b[1] || y > b[4];

export interface SideResult {
  plan: SidePlan | null;
  findings: Finding[];
  /** Deepest place the path cuts into the part. */
  gouge: number;
  /** How far the tool stays off some walls, to keep its shank from rubbing. */
  offWalls: number;
}

/** Whether two sides look at the part from opposite directions. */
const facesAway = ({ pose: a }: Side, { pose: b }: Side) => a[6] * b[6] + a[7] * b[7] + a[8] * b[8] < -OPPOSITE;

/** The lowest a tool's tip can come, for the travel of the mill. Measured along the tool, from the centre of rotation. */
export const lowestByTravel = ({ travel }: Pick<PlanInput['mill'], 'travel'>, { offset }: Pick<ToolUse['tool'], 'offset'>) => travel.z.min - offset + rules.travelMargin;
/** The deepest a tool can go into a blank before its holder comes too close. */
export const deepestByStickOut = ({ stickOut }: Pick<ToolUse['tool'], 'stickOut'>) => stickOut - rules.blankGap;

/** How deep this side may cut, and what sets that limit. */
function depthLimit(input: SideInput, layout: Layout, side: Side, fromAbove: boolean, stock: Box, part: Box) {
  const { tool, mill, sides } = input;
  const findings: Finding[] = [];
  const top = stock[5];
  const byTravel = lowestByTravel(mill, tool);
  const byStickOut = top - deepestByStickOut(tool);
  // a round end goes that much deeper, because it cuts a wall to size only above its middle
  const deeper = tool.round ? tool.diameter / 2 : 0;
  let floor = fromAbove ? Math.max(layout.part[2] - deeper, layout.aboveJaws) : stock[2];
  if (fromAbove && floor > layout.part[2] + NOTHING_TO_DO) findings.push({ level: 'note', code: 'bottom-gripped', side: side.id, values: { height: floor - layout.part[2] } });
  let limit: 'limited-by-travel' | 'limited-by-stick-out' | null = null;
  if (byTravel > floor) [floor, limit] = [byTravel, 'limited-by-travel'];
  if (byStickOut > floor) [floor, limit] = [byStickOut, 'limited-by-stick-out'];
  // the turn from the other side cuts the far half
  if (side.between && sides.some((s) => facesAway(s, side))) floor = Math.max(floor, (part[2] + part[5]) / 2 - rules.pastMiddle - deeper);
  if (!fromAbove && floor < part[2] - deeper) floor = part[2] - deeper;
  if (floor >= top - NOTHING_TO_DO) {
    const cause = limit === 'limited-by-travel' ? 'travel' : limit ? 'stick-out' : 'vise';
    return { floor, findings: [{ level: 'note', code: 'out-of-reach', side: side.id, cause, values: { distance: floor - top } } satisfies Finding], reachable: false };
  }
  // at an angle, the depth counts from the corner of the tilted blank and says little
  // no news when the side across cuts the rest
  const restCut = !fromAbove && sides.some((s) => facesAway(s, side)) && floor < (part[2] + part[5]) / 2;
  if (limit && !side.angled && !restCut) findings.push({ level: 'note', code: limit, side: side.id, values: { depth: top - floor } });
  return { floor, findings, reachable: true };
}

/** Depths to cut at: every flat face, with even steps between them. */
function levels(stops: number[], top: number, { depthPerPass, finish }: ToolUse['cutting']) {
  const allowance = finish ? Math.min(finish.leaveFlats, depthPerPass / 2) : 0;
  const rough: { z: number; cut: number }[] = [];
  const fine: number[] = [];
  const passes = (height: number, depth: number) => Math.ceil(height / depth - 1e-6);
  let from = top;
  for (const stop of stops) {
    const height = from - stop;
    if (height < SAME_LEVEL) continue;
    const n = passes(height, depthPerPass);
    for (let i = 1; i <= n; i++) {
      const z = i === n ? stop : from - (height * i) / n;
      rough.push({ z, cut: i === n && height > allowance * 1.5 ? stop + allowance : z });
    }
    if (finish) {
      // whole finishing passes in each rough one, because on an upright wall only those that end with a rough pass are cut
      const m = n * passes(height / n, finish.depth);
      const each = m / n;
      for (let i = 1; i <= m; i++) fine.push(i === m ? stop : i % each === 0 ? from - (height * (i / each)) / n : from - (height * i) / m);
    }
    from = stop;
  }
  return { rough, fine, allowance };
}

/** Whether a spot on the table still holds stock after the sides cut so far. A skin thinner than `least` doesn't count. */
export function standing(stock: Box, done: SidePlan[], least = STANDING) {
  const cutBy = ({ view, heights }: SidePlan, p: readonly [number, number, number]) => {
    const q = apply(view, ...p);
    return heights.at(q[0], q[1]) < q[2] + least;
  };
  let last = done[0]; // the side that cut one spot probably cut the next one too
  return (p: readonly [number, number, number]) => {
    for (let i = 0; i < 3; i++) if (p[i]! < stock[i]! || p[i]! > stock[i + 3]!) return false;
    if (last && cutBy(last, p)) return false;
    const by = done.find((side) => side !== last && cutBy(side, p));
    if (by) last = by;
    return !by;
  };
}

const ring = (radius: number, n: number): XY[] => Array.from({ length: n }, (_, i) => [Math.cos((i * 2 * Math.PI) / n) * radius, Math.sin((i * 2 * Math.PI) / n) * radius]);

/** Whether stock really stands above a height at a spot. It remembers how far down each cell is empty, because shanks ask for it over and over. */
function standsAbove(map: HeightMap, stands: ((x: number, y: number, z: number) => boolean) | null, careful: boolean) {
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
function looksBetween(z: number, from: number, step: number): number[] {
  const out = [from - LOOK_DOWN / 10];
  for (let h = z + LOOK_DOWN / 2; h < from - LOOK_DOWN / 2; h += step) out.push(h);
  return out;
}

/** The blank between two heights as a shape, less what the sides before took. Rounded up, because the maps of those sides are coarse. */
function stockIn(stock: Box, cell: number, z: number, from: number, stands: (x: number, y: number, z: number) => boolean, last: Shape): Shape {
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
const onEnd = (spots: XY[], radius: number, round?: boolean) => spots.map(([x, y]): EndSpot => [x, y, riseOf(radius, Math.hypot(x, y), round)]);

/** Spots spread over the end of the tool, to feel for stock with. */
function toolSpots(radius: number, cell: number, round?: boolean): EndSpot[] {
  const spots: XY[] = [[0, 0]];
  const widest = Math.max(0.6, 1 - Math.max(0.1, cell / radius));
  for (const share of round ? [0.25, 0.5, 0.7, widest] : [0.5, widest]) spots.push(...ring(radius * share, 10));
  return onEnd(spots, radius, round);
}

interface Feeler {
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
function feel({ stock, radius, minY, back, spots, round, stands, shankMeets }: Feeler, z: number, height: number): Probe {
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

/** Whether any part of the loops comes near enough to touch the stock. */
function touches(loops: XY[][], stock: Box, radius: number): boolean {
  const near = (x: number, y: number) => x > stock[0] - radius && x < stock[3] + radius && y > stock[1] - radius && y < stock[4] + radius;
  return loops.some((loop) =>
    loop.some((a, i) => {
      const b = loop[(i + 1) % loop.length]!;
      for (let t = 0; t < 1; t += 0.02) if (near(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return true;
      return false;
    }),
  );
}

/** Where the middle of the tool may not come: this far around a shape. */
interface Wall {
  shape: Shape;
  by: number;
}

/** Loops that follow the walls, the one along the wall first. A round end leaves a ridge in the middle unless it goes there too. */
function rings(wall: Wall, stock: Box, radius: number, step: number, leave: number, probe: Probe, round?: boolean): Track[][] {
  const out: Track[][] = [];
  if (!wall.shape.length) {
    const around = (n: number) => {
      const e = radius - step * n;
      return [stock[0] - e, stock[1] - e, stock[3] + e, stock[4] + e] as const;
    };
    const fits = ([x0, y0, x1, y1]: ReturnType<typeof around>) => x1 - x0 >= 0.02 && y1 - y0 >= 0.02;
    const add = ([x0, y0, x1, y1]: ReturnType<typeof around>) => out.unshift(trim([[x0, y0], [x0, y1], [x1, y1], [x1, y0]], probe, radius));
    let n = 1;
    for (; n <= MAX_RINGS && fits(around(n)); n++) add(around(n));
    if (round && fits(around(n - 0.5))) add(around(n - 0.5));
    return out;
  }
  for (let k = 0; k < MAX_RINGS; k++) {
    const at = (n: number) => climbLoops(grow(wall.shape, wall.by + leave + n * step));
    let loops = at(k);
    const last = !loops.length;
    if (last && round && k) loops = at(k - 0.5);
    if (!loops.length) break;
    out.push(loops.flatMap((loop) => trim(loop, probe, radius)));
    if (last || !touches(loops, stock, radius)) break;
  }
  return out;
}

/** Clears everything around the part at one depth, working towards the walls. */
function clearArea(writer: PathWriter, tracks: Track[][], step: number, cut: Parameters<PathWriter['cut']>[1]): void {
  // a loop waits for its neighbours one step further from the wall
  const items = tracks.flatMap((ring, k) => ring.map((track) => ({ track, k, waits: 0, next: [] as number[] })));
  items.forEach((a, i) => {
    for (const b of items)
      if (b.k === a.k + 1 && (closeTo(a.track, b.track, step * 1.6) || closeTo(b.track, a.track, step * 1.6))) {
        a.waits++;
        b.next.push(i);
      }
  });
  const open = items.filter((i) => !i.waits);
  while (open.length) {
    const i = nearest(open, writer.spot, ({ track }) => (track.closed ? track.points : [track.points[0]!]));
    const [item] = open.splice(i, 1);
    writer.cut(item!.track, cut);
    for (const n of item!.next) if (!--items[n]!.waits) open.push(items[n]!);
  }
}

/** Turns a view about the tool, so that up from the table is up in the view, as far as it isn't towards the tool. */
export function tableDown(pose: Matrix): Matrix {
  const across = Math.hypot(pose[2], pose[5]);
  const [x, y] = [pose[2] / across, pose[5] / across];
  return x === 0 && y === 1 ? SAME : [y, -x, 0, x, y, 0, 0, 0, 1];
}
const turnPath = (path: SidePlan['path'], m: Matrix): SidePlan['path'] =>
  m.every((v, i) => v === SAME[i])
    ? path
    : path.map((item) => {
        if (item.kind === 'stage') return item;
        const [x, y, z] = apply(m, item.x, item.y, item.z);
        return { ...item, x, y, z };
      });

/** The lowest height above the table that may be cut from beside it, and how far the middle of the tool stays above that. */
function lowestOf(layout: Layout, tool: ToolUse['tool']) {
  // the smooth shank must stay clear too, when it is wider than the cutting edges
  const wider = tool.shankDiameter > tool.diameter ? (tool.shankDiameter - tool.diameter) / 2 + rules.shankGap : 0;
  return { lowestCut: layout.post ? layout.aboveJaws : Math.max(layout.part[2], layout.aboveJaws), cutterAbove: tool.diameter / 2 + wider };
}
/** How near to the table the middle of the tool may come from a level side. */
export function levelReach(layout: Layout, tool: ToolUse['tool']): number {
  const { lowestCut, cutterAbove } = lowestOf(layout, tool);
  // over a post there is room to pass the holder above the jaws, wherever the vise ends
  const lowestHolder = layout.post ? layout.aboveJaws - rules.gripGap : layout.table;
  return Math.max(lowestCut + cutterAbove, lowestHolder + tool.holderRadius + rules.holderGap);
}

/** Where the middle of a tool with a round end may not come, for a tip at each height. Its shank stays clear of what the passes above it left. */
function keepRoundOff(reach: RoundReach, passes: number[], { wider, cuttingLength, radius, top }: { wider: number; cuttingLength: number; radius: number; top: number }, offWall: Map<number, number>) {
  const known = new Map<number, Shape>();
  return function at(z: number): Shape {
    const seen = known.get(z);
    if (seen) return seen;
    let shape = reach.keepOff(z);
    // a pass takes a wall to its full width from the middle of the round end up
    const beside = z + cuttingLength < top ? passes.find((cut) => cut <= z + cuttingLength - radius) : undefined;
    if (wider && beside !== undefined && beside > z) {
      const kept = union(shape, grow(at(beside), wider));
      if (areaOf(kept) - areaOf(shape) > SAME_AREA) offWall.set(z, wider + (offWall.get(beside) ?? 0));
      shape = kept;
    }
    known.set(z, shape);
    return shape;
  };
}

/** Adds heights where a slope is so shallow that two passes of a round end would be further apart than `across`. */
function closeEnough(heights: number[], top: number, wallAt: (z: number) => Shape, flats: FlatFace[], across: number): number[] {
  const out: number[] = [];
  const add = (from: number, to: number) => {
    // flat faces have passes of their own
    const faces = flats.filter((f) => Math.abs(f.z - from) < SAME_LEVEL).flatMap((f) => f.shape);
    const near = grow(union(wallAt(from), faces), across / 2);
    if (from - to > LEAST_STEP && areaOf(without(grow(wallAt(to), -across / 2), near)) > UNCUT) {
      const middle = Math.round(((from + to) / 2) * 1000) / 1000;
      add(from, middle);
      add(middle, to);
    } else out.push(to);
  };
  heights.forEach((z, i) => add(heights[i - 1] ?? top, z));
  return out;
}

/** Plans everything the tool cuts while the table stands still. */
export function planSide(input: SideInput, layout: Layout, side: Side, done: SidePlan[], cell: number): SideResult {
  const { tool, cutting } = input;
  const fromAbove = side.pose[8] === 1;
  if (side.pose[8] < 0) throw new Error(`Side "${side.id}" looks at the part from below`);
  // planned with the table at the bottom of the view, and turned back to how the mill holds it at the end
  const upright = fromAbove ? SAME : tableDown(side.pose);
  const pose = multiply(upright, side.pose);
  const back = inverse(pose);

  const radius = tool.diameter / 2;
  const stepOf = (share: number) => Math.max(rules.minSidewaysStep, share * tool.diameter);
  const step = stepOf(cutting.sidewaysStep);
  const triangles: Triangles = move(layout.solid, pose);
  const stock = turnBox(pose, layout.stock);
  const top = stock[5];
  const { floor, findings, reachable } = depthLimit(input, layout, side, fromAbove, stock, boxOf(triangles));
  if (!reachable) return { plan: null, findings, gouge: 0, offWalls: 0 };

  // the smooth shank must stay clear of what stands above the cutting edges, even when it is no wider than they are
  const wider = Math.max(0, tool.shankDiameter / 2 - radius + rules.shankGap);

  // from a level side, Y of the view is height above the table
  const { lowestCut, cutterAbove } = lowestOf(layout, tool);
  const levelY = levelReach(layout, tool);
  const [up, towards] = [pose[5], pose[8]]; // how much of up from the table is up in the view, and towards the tool
  // tilted, the whole end of the tool and of the holder stays over the jaws, wherever the vise ends
  const tiltedY = (z: number) =>
    Math.max((lowestCut - towards * z) / up + cutterAbove, (layout.aboveJaws - rules.gripGap + rules.holderGap - towards * (z + tool.stickOut)) / up + tool.holderRadius);
  const minY = fromAbove ? () => -Infinity : side.angled ? tiltedY : () => levelY;
  const flats = flatFaces(layout.post ? move(layout.triangles, pose) : triangles, floor, top - 0.02);
  const stops = [...new Set([...flats.map((f) => f.z), Math.round(floor * 1000) / 1000])].sort((a, b) => b - a);
  // narrow cuts go straight to a flat face, because a wide pass would have to finish it otherwise
  const { rough, fine, allowance } = levels(stops, top, cutting.narrow && cutting.finish ? { ...cutting, finish: { ...cutting.finish, leaveFlats: 0 } } : cutting);
  const depths = new Set(tool.round ? [] : [...rough.flatMap((l) => [l.cut, l.z]), ...fine, ...flats.map((f) => f.z)]);
  const atShank = (z: number) => z + tool.cuttingLength;
  const shadows = shadowsAt(triangles, [...depths].sort((a, b) => b - a));
  // stock beside the shank stands as wide as the first pass below that height left it, which kept its own distance too
  const offWall = new Map<number, number>();
  if (wider && !cutting.narrow)
    for (const z of [...depths].sort((a, b) => b - a)) {
      const beside = atShank(z) < top && rough.find((l) => l.cut <= atShank(z));
      if (!beside || beside.cut <= z) continue;
      const kept = union([...shadows.get(z)!, ...grow(shadows.get(beside.cut)!, wider)]);
      if (areaOf(kept) - areaOf(shadows.get(z)!) > SAME_AREA) offWall.set(z, wider + (offWall.get(beside.cut) ?? 0));
      shadows.set(z, kept);
    }
  const roundWall = tool.round ? keepRoundOff(new RoundReach(triangles, boxOf(triangles), radius, radius / ROUND_CELLS), rough.map((l) => l.cut), { wider, cuttingLength: tool.cuttingLength, radius, top }, offWall) : null;
  const wallAt = (z: number): Wall => (roundWall ? { shape: roundWall(z), by: 0 } : { shape: shadows.get(z)!, by: radius });

  const heights = new HeightMap(stock, cell);
  // seen at an angle, the box around the blank is mostly air
  const stands = done.length || (!fromAbove && side.pose[8] !== 0) ? standing(layout.stock, done) : null;
  // close together, because a spike can be thinner than the gaps between a few spots
  const around = [0, 1].flatMap((cells) => {
    const r = Math.max(radius, tool.shankDiameter / 2 - cell * cells);
    return ring(r, Math.ceil((2 * Math.PI * r) / (2 * cell)));
  });
  // a shank rubs on the thinnest skin too
  const anyStands = stands && standing(layout.stock, done, 0);
  const above = standsAbove(heights, anyStands && ((x, y, z) => anyStands(apply(back, x, y, z))), tool.shankDiameter > tool.diameter);
  const wideMeets = (x: number, y: number, low: number) => around.some(([a, b]) => !outside(stock, x + a, y + b) && above(heights.cellAt(x + a, y + b), low));
  const sameMeets = (x: number, y: number, low: number) => heights.someAround(x, y, radius - cell, radius + rules.shankGap * SHANK_FEEL, (k) => above(k, low));
  const meets = tool.shankDiameter > tool.diameter ? wideMeets : sameMeets;
  const shankMeets = (x: number, y: number, z: number) => atShank(z) + STANDING < top && meets(x, y, atShank(z) + STANDING);
  const feeler: Feeler = { stock, radius, minY, back, spots: toolSpots(radius, cell, tool.round), round: tool.round, stands, shankMeets: wider ? shankMeets : null };
  // every cell under the tool, because a sliver can be thinner than the gaps between a few spots
  const underTool: XY[] = [];
  // and a little around it, because a cell's height is only right in its middle
  const reach = radius + cell / 2;
  for (let a = -reach; a <= reach; a += cell / 2) for (let b = -reach; b <= reach; b += cell / 2) if (Math.hypot(a, b) <= reach) underTool.push([a, b]);
  // the skin that the rough passes leave on a wall may come off at any depth, so it doesn't count as standing
  const leave = cutting.finish?.leaveWalls ?? 0;
  // extra fine steps only where the wall is not upright. At an angle nearly all is, and the sides before did those
  const wanted = new Set(roundWall ? fine : rough.map((l) => l.z));
  if (!roundWall) fine.forEach((z, i) => {
    const next = fine[i + 1];
    if (!side.angled && next !== undefined && Math.abs(areaOf(shadows.get(z)!) - areaOf(shadows.get(next)!)) > SAME_AREA) wanted.add(z);
  });
  const wellUnder = underTool.filter(([a, b]) => Math.hypot(a, b) <= Math.max(cell / 2, radius - leave - cell));
  // found is where the tip would be when the tool just touches
  const highestOf = (spots: XY[]) => {
    const end = onEnd(spots, radius, tool.round);
    return ([x, y]: XY, from: number) => {
      let found = from;
      for (const [a, b, rise] of end)
        for (let z = Math.min(top, heights.at(x + a, y + b)) - LOOK_DOWN / 10; z - rise > found; z -= LOOK_DOWN) {
          if (outside(stock, x + a, y + b) || (feeler.stands && !feeler.stands(apply(back, x + a, y + b, z)))) continue;
          found = z - rise;
        }
      return found;
    };
  };
  const onMove = (a: Move, b: Move) => heights.cut(a.x, a.y, a.z, b.x, b.y, b.z, radius, { round: tool.round });
  const writer = new PathWriter({
    clear: top + rules.clearance,
    sidewaysStep: step,
    rampAngle: cutting.rampAngle,
    highest: highestOf(underTool),
    tallest: highestOf(wellUnder),
    depthPerPass: cutting.depthPerPass,
    onMove,
  });
  const area = (z: number, from: number, probe: Probe, across = step, wall = wallAt(z)) =>
    clearArea(writer, rings(wall, stock, radius, across, leave, probe, tool.round), across, { z, from, probe, wall: grow(wall.shape, wall.by + leave - WALL_SLACK) });

  const wide = (): PathItem[] => {
    writer.stage('rough');
    let from = top;
    for (const { z, cut } of rough) {
      // a round end also has to stay above slopes, by as much as above flat faces
      const wall = roundWall ? wallAt(Math.min(z, cut - allowance)) : wallAt(cut);
      area(cut, from, feel(feeler, cut, Math.max(0.3, from - cut)), step, wall);
      from = cut;
    }
    writer.lift();

    if (cutting.finish) {
      writer.stage('flats');
      const across = stepOf(cutting.finish.sidewaysStep);
      for (const face of flats) {
        const region = grow(union(face.shape), roundWall ? across : radius * 0.9);
        const probe = feel(feeler, face.z, cutting.depthPerPass);
        const onFace: Probe = (x, y) => {
          const meets = probe(x, y);
          if (meets === 'blocked') return meets;
          // the sides before left stairs on a slanted face that are too fine to feel, so all of it gets a pass
          return covers(region, x, y) && (side.angled || meets === 'stock') ? 'stock' : 'air';
        };
        area(face.z, face.z + allowance, onFace, across);
      }
      writer.lift();

      writer.stage('walls');
      let last = top;
      for (const z of roundWall ? closeEnough(fine, top, roundWall, flats, across) : fine) {
        if (!roundWall && !wanted.has(z)) continue;
        const { shape, by } = wallAt(z);
        const wall = grow(shape, by - WALL_SLACK);
        const probe = feel(feeler, z, Math.max(0.3, last - z));
        const tracks = climbLoops(roundWall ? shape : grow(shape, by)).flatMap((loop) => trim(loop, probe, radius));
        while (tracks.length) {
          const [track] = tracks.splice(nearest(tracks, writer.spot, (t) => t.points), 1);
          writer.cut(track!, { z, from: last, wall, probe: feel(feeler, z, 0.5), leadIn: leave + rules.leadInExtra });
        }
        last = z;
      }
      writer.lift();
    }
    return writer.path;
  };
  const narrow = ({ shallow }: NonNullable<ToolUse['cutting']['narrow']>): PathItem[] => {
    const layers = rough.map(({ z }, i) => ({ z, from: rough[i - 1]?.z ?? top }));
    const wantedFine = cutting.finish ? fine.filter((z) => wanted.has(z)) : [];
    let last: Shape = [];
    const standsIn = (z: number, from: number) => (last = stands ? stockIn(stock, cell, z, from, (x, y, h) => stands(apply(back, x, y, h)), last) : last.length ? last : [rectangle(stock[0], stock[1], stock[3], stock[4])]);
    return narrowPath({
      rough: layers.map((l): Layer => ({ ...l, shadow: shadows.get(l.z)!, stock: standsIn(l.z, l.from) })),
      fine: wantedFine.map((z, i) => ({ z, from: wantedFine[i - 1] ?? top, shadow: shadows.get(z)!, rough: layers.findIndex((l) => l.z <= z + SAME_LEVEL) })),
      leave,
      stock,
      radius,
      width: cutting.sidewaysStep * tool.diameter,
      shallow,
      rampAngle: cutting.rampAngle,
      minY,
      meets: stands
        ? (z, from, finishing) => {
            // close together at the edge, because a sliver missed here makes the next cut wider
            const spots = [...ring(finishing ? radius - cell * WALL_FEEL : radius, 72), ...ring(radius / 2, 12)];
            const looks = looksBetween(z, from, cell);
            return (x, y) => (spots.some(([a, b]) => looks.some((h) => stands(apply(back, x + a, y + b, h)))) ? 'stock' : 'air');
          }
        : () => (x, y) => (Math.hypot(Math.max(stock[0] - x, 0, x - stock[3]), Math.max(stock[1] - y, 0, y - stock[4])) < radius ? 'stock' : 'air'),
      shank: atShank(floor) < top ? { extra: wider + cell / 2, above: tool.cuttingLength } : null,
      onMove,
    });
  };

  const made = cutting.narrow ? narrow(cutting.narrow) : wide();
  const path = made.filter((item, i, all) => item.kind !== 'stage' || (all[i + 1] && all[i + 1]!.kind !== 'stage'));
  if (!path.length) return { plan: null, findings: findings.length ? findings : [{ level: 'note', code: 'nothing-left', side: side.id }], gouge: 0, offWalls: 0 };

  const slack = new HeightMap(stock, cell);
  let previous = null;
  for (const m of path) {
    if (m.kind === 'stage') continue;
    if (previous) slack.cut(previous.x, previous.y, previous.z, m.x, m.y, m.z, radius - FACET_SLACK, { round: tool.round });
    previous = m;
  }
  const gouge = partTops(triangles, slack).reduce((worst, z, i) => Math.max(worst, z - slack.h[i]!), 0);
  return { plan: { tool: tool.number, side, view: pose, path: turnPath(path, inverse(upright)), heights }, findings, gouge, offWalls: cutting.narrow && atShank(floor) < boxOf(triangles)[5] ? wider : Math.max(0, ...offWall.values()) };
}
