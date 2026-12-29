import type { Solid } from '@metal-made/catalog';
import { apply, inverse, riseOf, type Box, type Matrix, type Point } from '@metal-made/toolpath';
import { cornersOf, footprint, inSolid, inUpright, outline, ring } from './solids';
import { carriedTo } from './pose';
import type { Cuts, Moving, Obstacle, SimulatorInput, SimulatorTool } from './types';
import rules from './rules.json';

const TOUCH = rules.collide.touch;
const STANDING = rules.collide.standing;
const STOCK_HEIGHTS = rules.collide.stockHeights; // above the tip, where the tool feels for stock
const { spacing: SPACING, spots: SPOTS } = rules.collide; // how close together each piece is felt, up along it and around it

interface Placed {
  name?: string;
  bound: Box;
  /** Points of its outline. */
  edge: Point[];
}

export interface Pose {
  matrix: Matrix;
  back: Matrix;
  /** Highest point of everything that moves with the table. */
  top: number;
  /** What there is to touch, each in a box in machine axes, so that only what is close needs a closer look. */
  stock: Box;
  board: Box;
  held: Placed[];
  pieces: (Placed & { solid: Solid; back: Matrix })[];
}

const ROOM = rules.collide.room; // a drawn circle has flat sides, a little inside the real one
function around(points: Point[]): Box {
  const end = (pick: (...v: number[]) => number, k: 0 | 1 | 2, room: number) => points.reduce((v, p) => pick(v, p[k]), points[0]![k]) + room;
  return [end(Math.min, 0, -ROOM), end(Math.min, 1, -ROOM), end(Math.min, 2, -ROOM), end(Math.max, 0, ROOM), end(Math.max, 1, ROOM), end(Math.max, 2, ROOM)];
}

interface Piece {
  name: string;
  solid: Solid;
  /** Number of the turning axis that carries it. */
  axis: number;
  outline: Point[];
}

const RIM = rules.collide.rim;
const PARTS = rules.collide.parts;
/** Points along the edges of a box, halfway up and at its top. */
const edgeOf = ([x0, y0, z0, x1, y1, z1]: Box): Point[] =>
  PARTS.flatMap((f) => PARTS.filter((g) => f * g * (1 - f) * (1 - g) === 0).flatMap((g) => [(z0 + z1) / 2, z1].map((z): Point => [x0 + f * (x1 - x0), y0 + g * (y1 - y0), z])));

/** The same for something round, as wide as its box. */
const rimOf = ([x0, y0, z0, x1, y1, z1]: Box): Point[] => ring((x1 - x0) / 2, RIM).flatMap(([x, y]) => [(z0 + z1) / 2, z1].map((z): Point => [(x0 + x1) / 2 + x, (y0 + y1) / 2 + y, z]));

/** A piece that moves with the tool, measured from its tip. */
interface Carried {
  what: Moving;
  solid: Solid;
  from: number;
  to: number;
  spots: [number, number][];
  spacing: number;
  /** How far it reaches sideways. */
  width: number;
}
const widthOf = (spots: [number, number][]) => Math.max(...spots.map(([x, y]) => Math.hypot(x, y)));
function bigger({ what, solid: s, from, to, spacing }: Carried, gap: number): Carried {
  const solid: Solid =
    s.shape === 'box'
      ? { ...s, min: [s.min[0] - gap, s.min[1] - gap, s.min[2] - gap], max: [s.max[0] + gap, s.max[1] + gap, s.max[2] + gap] }
      : { ...s, radius: s.radius + gap, from: s.from - gap, to: s.to + gap };
  const { spots } = footprint(solid);
  return { what, solid, from: from - gap, to: to + gap, spots, spacing, width: widthOf(spots) };
}

/** Finds what one tool, and all that holds it, touches at one position. Shapes are felt at points, so contacts under a few mm can be missed. */
export class Collider {
  private readonly carried: Carried[];
  private readonly width: number;
  private readonly tableTop: Point[];
  private readonly board: Point[];
  private readonly beside: Box[];
  private readonly pieces: Piece[];
  /** What is fixed to the table, with points along its edges. */
  private readonly held: { what: 'vise' | 'clamp'; name?: string; box: Box; round?: boolean | undefined; edge: Point[] }[];
  /** Spots on the end of the tool, and how far each lies above the tip. */
  private readonly tipSpots: [number, number, number][];
  /** A box around what never turns, wide enough for the tool, holder and spindle beside it. */
  private readonly still: Box | null;

  constructor(
    private readonly input: SimulatorInput,
    tool: SimulatorTool,
    private readonly cuts: Cuts,
    cell: number,
    /** Only these pieces, this much bigger all around, to find what they nearly touch. The blank then doesn't count, because the tool cuts it. */
    private readonly near: { of: Moving[]; gap: number } | null = null,
  ) {
    const { mill, vise, clamps, stock, table } = input;
    const { shapes } = mill;
    const face = tool.stickOut + tool.holder.length;
    const lifted = (s: Solid): Solid =>
      s.shape === 'box' ? { ...s, min: [s.min[0], s.min[1], s.min[2] + face], max: [s.max[0], s.max[1], s.max[2] + face] } : { ...s, from: s.from + face, to: s.to + face };
    const upright = (radius: number, from: number, to: number): Solid => ({ shape: 'cylinder', axis: 'z', radius, from, to });
    const radius = tool.diameter / 2;
    const shank = tool.shankDiameter / 2;
    // one as wide as the cutter follows it into the cut, so only a wider one can hit the blank
    const wider = shank > radius && tool.stickOut > tool.cuttingLength;
    const all = [
      { what: 'tool' as const, solid: upright(radius, 0, tool.stickOut), from: 0, to: tool.stickOut, spots: ring(radius, SPOTS.tool), spacing: SPACING.tool },
      ...(wider
        ? [{ what: 'shank' as const, solid: upright(shank, tool.cuttingLength, tool.stickOut), from: tool.cuttingLength, to: tool.stickOut, spots: ring(Math.max(radius, shank - cell), SPOTS.shank), spacing: SPACING.shank }]
        : []),
      {
        what: 'holder' as const,
        solid: upright(tool.holder.radius, tool.stickOut, face),
        from: tool.stickOut,
        to: face,
        spots: [[0, 0] as [number, number], ...ring(tool.holder.radius * 0.55, SPOTS.insideHolder), ...ring(tool.holder.radius, SPOTS.holder)],
        spacing: SPACING.holder,
      },
      ...shapes.spindle.map(lifted).map((solid) => ({ what: 'spindle' as const, solid, ...footprint(solid), spacing: SPACING.spindle })),
    ];
    this.carried = all.map((c): Carried => ({ ...c, width: widthOf(c.spots) })).flatMap((c) => (!near ? [c] : near.of.includes(c.what) ? [bigger(c, near.gap)] : []));
    this.board = outline(shapes.table).map(([x, y, z]): Point => [x, y, z + table]);
    this.tableTop = [...cornersOf(stock), ...cornersOf(vise.box), ...clamps.flatMap((c) => cornersOf(c.box)), ...this.board];
    this.beside = shapes.tableSide?.solids.map((s) => around(outline(s))) ?? [];
    this.pieces = mill.turning.flatMap((t, axis) => t.shapes.map((solid) => ({ name: t.name, solid, axis, outline: outline(solid) })));
    this.width = Math.max(...this.carried.map((c) => c.width));
    const reach = this.width;
    const edge = shapes.tableSide?.solids.flatMap(outline) ?? [];
    const end = (pick: (...v: number[]) => number, k: number) => pick(...edge.map((p) => p[k]!));
    this.still = edge.length
      ? [end(Math.min, 0) - reach, end(Math.min, 1) - reach, end(Math.min, 2), end(Math.max, 0) + reach, end(Math.max, 1) + reach, end(Math.max, 2)]
      : null;

    // points along their edges, so a corner that meets the flat of the spindle is not missed
    this.held = [{ what: 'vise' as const, box: vise.box, round: vise.round, edge: vise.round ? rimOf(vise.box) : edgeOf(vise.box) }, ...clamps.map(({ name, box }) => ({ what: 'clamp' as const, name, box, edge: edgeOf(box) }))];
    this.tipSpots = [[0, 0], ...ring(radius * 0.5, 6), ...ring(Math.max(radius * 0.6, radius - Math.max(0.1 * radius, cell)), 12)].map(([x, y]) => [x!, y!, riseOf(radius, Math.hypot(x!, y!), tool.round)]);
  }

  poseFor(matrix: Matrix, angles: readonly number[]): Pose {
    let top = -Infinity;
    for (const p of this.tableTop) top = Math.max(top, apply(matrix, ...p)[2]);
    const placed = (points: Point[], by: Matrix) => {
      const edge = points.map((p) => apply(by, ...p));
      return { edge, bound: around(edge) };
    };
    const pieces = this.pieces.map(({ name, solid, axis, outline }) => {
      const turned = carriedTo(this.input.mill, angles, axis);
      const piece = { name, solid, back: inverse(turned), ...placed(outline, turned) };
      for (const p of piece.edge) top = Math.max(top, p[2]);
      return piece;
    });
    const held = this.held.map(({ name, box, edge }) => ({ ...(name && { name }), edge: placed(edge, matrix).edge, bound: placed(cornersOf(box), matrix).bound }));
    return { matrix, back: inverse(matrix), top, stock: placed(cornersOf(this.input.stock), matrix).bound, board: placed(this.board, matrix).bound, held, pieces };
  }

  /** Whether the tip at this position is too high to meet anything. */
  isClear({ top }: Pose, tip: Point): boolean {
    return tip[2] - (this.near?.gap ?? 0) > this.reachTop(top, tip) + TOUCH;
  }
  private reachTop(top: number, tip: Point): number {
    const b = this.still;
    return b && tip[0] > b[0] && tip[0] < b[3] && tip[1] > b[1] && tip[1] < b[4] ? Math.max(top, b[5]) : top;
  }

  /** Everything solid that the tool, holder or spindle is inside of. */
  contacts(pose: Pose, tip: Point, found: (moving: Moving, obstacle: Obstacle, name?: string) => void): void {
    if (this.isClear(pose, tip)) return;
    const { mill, table } = this.input;
    const top = this.reachTop(pose.top, tip);
    const { table: board, tableSide } = mill.shapes;
    const beside = tableSide?.solids ?? [];
    const lowest = tip[2] - (this.near?.gap ?? 0);
    for (const { what, from, to, spots, spacing, width } of this.carried) {
      const isClose = (b: Box) => tip[0] + width > b[0] && tip[0] - width < b[3] && tip[1] + width > b[1] && tip[1] - width < b[4] && tip[2] + to > b[2] && tip[2] + from < b[5];
      const held = this.held.filter((_, i) => isClose(pose.held[i]!.bound));
      const pieces = pose.pieces.filter((piece) => isClose(piece.bound));
      const besides = beside.filter((_, i) => isClose(this.beside[i]!));
      const nearBoard = isClose(pose.board);
      const nearStock = from !== 0 && !this.near && isClose(pose.stock);
      if (!nearBoard && !nearStock && !held.length && !pieces.length && !besides.length) continue;
      const end = Math.min(tip[2] + to, top);
      for (let z = tip[2] + from + (from ? STANDING : 0); z <= end; z += spacing)
        for (const [dx, dy] of spots) {
          const x = tip[0] + dx;
          const y = tip[1] + dy;
          if (nearBoard || nearStock || held.length) {
            const p = apply(pose.back, x, y, z);
            const holds = held.find(({ box, round }) => inUpright(box, round, p[0], p[1], p[2] + TOUCH));
            if (nearBoard && inSolid(board, p[0], p[1], p[2] - table + TOUCH)) found(what, 'table');
            else if (holds) found(what, holds.what, holds.name);
            else if (nearStock && this.inStock(p)) found(what, 'stock');
          }
          const piece = pieces.find(({ solid, back }) => inSolid(solid, ...apply(back, x, y, z)));
          if (piece) found(what, 'mill', piece.name);
          else if (besides.some((s) => inSolid(s, x, y, z))) found(what, 'mill', tableSide!.name);
        }
    }
    const against = ({ edge, bound, name }: Placed, obstacle: Obstacle) => {
      if (tip[0] + this.width < bound[0] || tip[0] - this.width > bound[3] || tip[1] + this.width < bound[1] || tip[1] - this.width > bound[4] || lowest > bound[5]) return;
      for (const p of edge) {
        if (p[2] < lowest) continue;
        const hit = this.carried.find(({ solid }) => inSolid(solid, p[0] - tip[0], p[1] - tip[1], p[2] - tip[2]));
        if (hit) found(hit.what, obstacle, name);
      }
    };
    for (const piece of pose.pieces) against(piece, 'mill');
    pose.held.forEach((h, i) => against(h, this.held[i]!.what));
  }

  /** Whether the cutting end of the tool stands in stock. */
  tipInStock(pose: Pose, tip: Point): boolean {
    return STOCK_HEIGHTS.some((h) => tip[2] + h <= pose.top && this.tipSpots.some(([x, y, rise]) => this.inStock(apply(pose.back, tip[0] + x, tip[1] + y, tip[2] + h + rise))));
  }

  /** Whether stock stands under the tool this far above its tip. */
  stockAbove(pose: Pose, tip: Point, height: number): boolean {
    return this.tipSpots.some(([x, y, rise]) => this.inStock(apply(pose.back, tip[0] + x, tip[1] + y, tip[2] + height + rise)));
  }

  private inStock(p: Point): boolean {
    if (!inUpright(this.input.stock, this.input.bar, p[0], p[1], p[2])) return false;
    for (const { pose, heights } of this.cuts.views) if (heights.isCut(pose, p[0], p[1], p[2], STANDING)) return false;
    return this.cuts.barrels.every((b) => b.over(p[0], p[1], p[2]) >= STANDING);
  }
}
