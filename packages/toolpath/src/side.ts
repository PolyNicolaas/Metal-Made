import { areaOf, rectangle, type Shape, type XY } from './flat';
import { apply, boxOf, inverse, move, multiply, roundTriangles, SAME, turnBox, type Box, type Matrix, type Triangles } from './geometry';
import { HeightMap, partTops } from './height-map';
import type { Layout } from './layout';
import { levels, SAME_LEVEL, type Levels } from './levels';
import { narrowPath, type Layer, type NarrowInput } from './narrow';
import { PathWriter } from './path';
import { depthLimit, levelReach, lowestOf } from './reach';
import rules from './rules.json';
import { flatFaces } from './slices';
import { LOOK_DOWN, looksBetween, onEnd, outside, ring, standing, STANDING, standsAbove, stockIn, toolSpots, type Feeler } from './standing';
import type { Finding, Move, PathItem, Side, SideInput, SidePlan, ToolUse } from './types';
import { tableDown, turnPath } from './views';
import { SAME_AREA, wallsFor, type Walls } from './walls';
import { widePath } from './wide';

const FACET_SLACK = rules.side.facetSlack; // curves are flat facets, and each step from them to a path rounds a little. So the path may sit this much inside one
const SHANK_FEEL = rules.side.shankFeel; // share of its gap that a shank looks into, so walls cut at the full gap stay reachable
const WALL_FEEL = rules.side.wallFeel; // of a cell: nearer, the coarse maps see the wall itself as stock

export interface SideResult {
  plan: SidePlan | null;
  findings: Finding[];
  /** Deepest place the path cuts into the part. */
  gouge: number;
  /** How far the tool stays off some walls, to keep its shank from rubbing. */
  offWalls: number;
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
  const triangles: Triangles = move(layout.solid, pose);
  const stock = turnBox(pose, layout.stock);
  const top = stock[5];
  const { floor, findings, reachable } = depthLimit(input, layout, side, fromAbove, stock, boxOf(triangles));
  if (!reachable) return { plan: null, findings, gouge: 0, offWalls: 0 };

  // the smooth shank must stay clear of what stands above the cutting edges, even when it is no wider than they are
  const wider = Math.max(0, tool.shankDiameter / 2 - radius + rules.shankGap);
  const flats = flatFaces(layout.post ? move(layout.triangles, pose) : triangles, floor, top - 0.02);
  const stops = [...new Set([...flats.map((f) => f.z), Math.round(floor * 1000) / 1000])].sort((a, b) => b - a);
  // narrow cuts go straight to a flat face, because a wide pass would have to finish it otherwise
  const steps = levels(stops, top, cutting.narrow && cutting.finish ? { ...cutting, finish: { ...cutting.finish, leaveFlats: 0 } } : cutting);
  const walls = wallsFor(triangles, steps, { tool, wider, top, flats, narrow: Boolean(cutting.narrow) });
  const wanted = worthFinishing(steps, walls, side.angled === true);

  const heights = new HeightMap(stock, cell);
  if (layout.bar) startRound(heights, layout.stock, pose);
  // seen at an angle, the box around the blank is mostly air, and around a bar it always is
  const stands = done.length || layout.bar || (!fromAbove && side.pose[8] !== 0) ? standing(layout, done) : null;
  const feeler: Feeler = {
    stock,
    radius,
    minY: lowestY(layout, tool, side, pose[5], pose[8]),
    back,
    spots: toolSpots(radius, cell, tool.round),
    round: tool.round,
    stands,
    shankMeets: wider ? shankFeeler(tool, heights, stock, stands && standing(layout, done, 0), back) : null,
  };
  const onMove = (a: Move, b: Move) => heights.cut(a.x, a.y, a.z, b.x, b.y, b.z, radius, { round: tool.round });

  const wide = (): PathItem[] => {
    // the skin that the rough passes leave on a wall may come off at any depth, so it doesn't count as standing
    const leave = cutting.finish?.leaveWalls ?? 0;
    // every cell under the tool, because a sliver can be thinner than the gaps between a few spots
    const underTool: XY[] = [];
    // and a little around it, because a cell's height is only right in its middle
    const reach = radius + cell / 2;
    for (let a = -reach; a <= reach; a += cell / 2) for (let b = -reach; b <= reach; b += cell / 2) if (Math.hypot(a, b) <= reach) underTool.push([a, b]);
    const wellUnder = underTool.filter(([a, b]) => Math.hypot(a, b) <= Math.max(cell / 2, radius - leave - cell));
    const stepOf = (share: number) => Math.max(rules.minSidewaysStep, share * tool.diameter);
    const writer = new PathWriter({
      clear: top + rules.clearance,
      sidewaysStep: stepOf(cutting.sidewaysStep),
      rampAngle: cutting.rampAngle,
      highest: highestUnder(underTool, feeler, heights),
      tallest: highestUnder(wellUnder, feeler, heights),
      depthPerPass: cutting.depthPerPass,
      onMove,
    });
    return widePath({ writer, tool, cutting, stepOf, levels: steps, wanted, flats, walls, feeler, angled: side.angled === true });
  };
  const narrow = ({ shallow }: NonNullable<ToolUse['cutting']['narrow']>): PathItem[] => {
    const fine = cutting.finish ? steps.fine.filter((z) => wanted.has(z)) : [];
    return narrowPath({
      ...narrowLayers({ ...steps, fine }, walls, feeler, cell),
      leave: cutting.finish?.leaveWalls ?? 0,
      stock,
      radius,
      width: cutting.sidewaysStep * tool.diameter,
      shallow,
      rampAngle: cutting.rampAngle,
      minY: feeler.minY,
      meets: narrowFeeler(feeler, cell),
      shank: floor + tool.cuttingLength < top ? { extra: wider + cell / 2, above: tool.cuttingLength } : null,
      onMove,
    });
  };

  const made = cutting.narrow ? narrow(cutting.narrow) : wide();
  const path = made.filter((item, i, all) => item.kind !== 'stage' || (all[i + 1] && all[i + 1]!.kind !== 'stage'));
  if (!path.length) return { plan: null, findings: findings.length ? findings : [{ level: 'note', code: 'nothing-left', side: side.id }], gouge: 0, offWalls: 0 };
  return {
    plan: { tool: tool.number, side, view: pose, path: turnPath(path, inverse(upright)), heights },
    findings,
    gouge: gougeOf(path, triangles, stock, cell, tool),
    offWalls: cutting.narrow && floor + tool.cuttingLength < boxOf(triangles)[5] ? wider : Math.max(0, ...walls.offWall.values()),
  };
}

/** Leaves out the air beside a round bar, before anything is cut. The bar counts a little too wide, so that no edge of it is missed. */
function startRound(heights: HeightMap, [x0, y0, z0, x1, y1, z1]: Box, pose: Matrix): void {
  const more = rules.barRoom + heights.cell;
  const tops = partTops(move(roundTriangles([x0 - more, y0 - more, z0, x1 + more, y1 + more, z1]), pose), heights);
  const [, , lowest, , , highest] = turnBox(pose, [x0, y0, z0, x1, y1, z1]);
  tops.forEach((z, i) => (heights.h[i] = Math.min(highest, Math.max(lowest, z))));
}

/** The lowest Y of the view where the tool stays clear of the table and the jaws, for a tip at each height. `up` and `towards` say how much of up from the table is up in the view, and towards the tool. */
function lowestY(layout: Layout, tool: ToolUse['tool'], side: Side, up: number, towards: number): Feeler['minY'] {
  if (side.pose[8] === 1) return () => -Infinity;
  // from a level side, Y of the view is height above the table
  const levelY = levelReach(layout, tool);
  if (!side.angled) return () => levelY;
  // tilted, the whole end of the tool and of the holder stays over the jaws, wherever the vise ends
  const { lowestCut, cutterAbove } = lowestOf(layout, tool);
  const lowestHolder = layout.aboveJaws - rules.gripGap + rules.holderGap;
  return (z) => Math.max((lowestCut - towards * z) / up + cutterAbove, (lowestHolder - towards * (z + tool.stickOut)) / up + tool.holderRadius);
}

/** The heights that get a finishing pass. A flat end needs extra fine steps only where the wall is not upright. At an angle nearly all is, and the sides before did those. */
function worthFinishing({ rough, fine }: Levels, { round, shadows }: Walls, angled: boolean): Set<number> {
  if (round) return new Set(fine);
  const wanted = new Set(rough.map((l) => l.z));
  fine.forEach((z, i) => {
    const next = fine[i + 1];
    if (!angled && next !== undefined && Math.abs(areaOf(shadows.get(z)!) - areaOf(shadows.get(next)!)) > SAME_AREA) wanted.add(z);
  });
  return wanted;
}

/** Tells whether the smooth shank runs into what still stands beside it. `stands` counts the thinnest skin too, because a shank rubs on that. */
function shankFeeler(tool: ToolUse['tool'], heights: HeightMap, stock: Box, stands: ReturnType<typeof standing> | null, back: Parameters<typeof apply>[0]): NonNullable<Feeler['shankMeets']> {
  const { cell } = heights;
  const radius = tool.diameter / 2;
  const isWider = tool.shankDiameter > tool.diameter;
  const above = standsAbove(heights, stands && ((x, y, z) => stands(apply(back, x, y, z))), isWider);
  // close together, because a spike can be thinner than the gaps between a few spots
  const around = [0, 1].flatMap((cells) => {
    const r = Math.max(radius, tool.shankDiameter / 2 - cell * cells);
    return ring(r, Math.ceil((2 * Math.PI * r) / (2 * cell)));
  });
  const wideMeets = (x: number, y: number, low: number) => around.some(([a, b]) => !outside(stock, x + a, y + b) && above(heights.cellAt(x + a, y + b), low));
  const sameMeets = (x: number, y: number, low: number) => heights.someAround(x, y, radius - cell, radius + rules.shankGap * SHANK_FEEL, (k) => above(k, low));
  const meets = isWider ? wideMeets : sameMeets;
  return (x, y, z) => {
    const low = z + tool.cuttingLength + STANDING;
    return low < stock[5] && meets(x, y, low);
  };
}

/** Finds how high the stock stands under these spots of the tool: where its tip would be when it just touches, or `from` when that is higher. */
function highestUnder(spots: XY[], { stock, radius, round, back, stands }: Feeler, heights: HeightMap) {
  const end = onEnd(spots, radius, round);
  return ([x, y]: XY, from: number): number => {
    let found = from;
    for (let i = 0; i < end.length; i++) {
      const [a, b, rise] = end[i]!;
      let z = Math.min(stock[5], heights.at(x + a, y + b)) - LOOK_DOWN / 10;
      if (z - rise <= found || outside(stock, x + a, y + b)) continue;
      while (stands && z - rise > found && !stands(apply(back, x + a, y + b, z))) z -= LOOK_DOWN;
      found = Math.max(found, z - rise);
    }
    return found;
  };
}

/** What narrow cuts have to clear at every height. */
function narrowLayers({ rough, fine }: Levels, { shadows }: Walls, { stock, back, stands }: Feeler, cell: number): Pick<NarrowInput, 'rough' | 'fine'> {
  const top = stock[5];
  const layers = rough.map(({ z }, i) => ({ z, from: rough[i - 1]?.z ?? top }));
  let last: Shape = stands ? [] : [rectangle(stock[0], stock[1], stock[3], stock[4])];
  const standsIn = (z: number, from: number) => (last = stands ? stockIn(stock, cell, z, from, (x, y, h) => stands(apply(back, x, y, h)), last) : last);
  return {
    rough: layers.map((l): Layer => ({ ...l, shadow: shadows.get(l.z)!, stock: standsIn(l.z, l.from) })),
    fine: fine.map((z, i) => ({ z, from: fine[i - 1] ?? top, shadow: shadows.get(z)!, rough: layers.findIndex((l) => l.z <= z + SAME_LEVEL) })),
  };
}

/** Tells whether a tool that makes narrow cuts really meets stock. */
function narrowFeeler({ stock, radius, back, stands }: Feeler, cell: number): NarrowInput['meets'] {
  if (!stands) return () => (x, y) => (Math.hypot(Math.max(stock[0] - x, 0, x - stock[3]), Math.max(stock[1] - y, 0, y - stock[4])) < radius ? 'stock' : 'air');
  return (z, from, finishing) => {
    // close together at the edge, because a sliver missed here makes the next cut wider
    const spots = [...ring(finishing ? radius - cell * WALL_FEEL : radius, 72), ...ring(radius / 2, 12)];
    const looks = looksBetween(z, from, cell);
    return (x, y) => (spots.some(([a, b]) => looks.some((h) => stands(apply(back, x + a, y + b, h)))) ? 'stock' : 'air');
  };
}

/** The deepest place where a path cuts into the part. */
function gougeOf(path: PathItem[], triangles: Triangles, stock: Box, cell: number, { diameter, round }: ToolUse['tool']): number {
  const slack = new HeightMap(stock, cell);
  let last: Move | null = null;
  for (const m of path) {
    if (m.kind === 'stage') continue;
    if (last) slack.cut(last.x, last.y, last.z, m.x, m.y, m.z, diameter / 2 - FACET_SLACK, { round });
    last = m;
  }
  return partTops(triangles, slack).reduce((worst, z, i) => Math.max(worst, z - slack.h[i]!), 0);
}
