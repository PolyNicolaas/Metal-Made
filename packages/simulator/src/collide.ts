import type { Solid } from '@metal-made/catalog';
import { apply, inverse, type Box, type Matrix, type Point } from '@metal-made/toolpath';
import { cornersOf, footprint, inBox, inSolid, outline, ring } from './solids';
import { carriedTo } from './pose';
import type { Cuts, Moving, Obstacle, SimulatorInput, SimulatorTool } from './types';

const TOUCH = 0.01;
const STANDING = 0.05;
const STOCK_HEIGHTS = [0.35, 1.5, 4, 9]; // above the tip, where the tool feels for stock

export interface Pose {
  matrix: Matrix;
  back: Matrix;
  /** Highest point of everything that moves with the table. */
  top: number;
  /** The pieces that turn along, with their outline in machine axes. */
  pieces: (Piece & { back: Matrix; edge: Point[] })[];
  /** Outline of the vise, in machine axes. */
  vise: Point[];
}

interface Piece {
  name: string;
  solids: Solid[];
  /** Number of the turning axis that carries it. */
  axis: number;
  outline: Point[];
}

/** Finds what one tool, and all that holds it, touches at one position. Shapes are felt at points, so contacts under a few mm can be missed. */
export class Collider {
  private readonly carried: { what: Moving; solid: Solid; from: number; to: number; spots: [number, number][]; spacing: number }[];
  private readonly tableTop: Point[];
  private readonly pieces: Piece[];
  private readonly viseEdge: Point[];
  private readonly tipSpots: [number, number][];
  /** A box around what never turns, wide enough for the tool, holder and spindle beside it. */
  private readonly still: Box | null;

  constructor(
    private readonly input: SimulatorInput,
    tool: SimulatorTool,
    private readonly cuts: Cuts,
    cell: number,
  ) {
    const { mill, vise, stock, table } = input;
    const { shapes } = mill;
    const face = tool.stickOut + tool.holder.length;
    const lifted = (s: Solid): Solid =>
      s.shape === 'box' ? { ...s, min: [s.min[0], s.min[1], s.min[2] + face], max: [s.max[0], s.max[1], s.max[2] + face] } : { ...s, from: s.from + face, to: s.to + face };
    const upright = (radius: number, from: number, to: number): Solid => ({ shape: 'cylinder', axis: 'z', radius, from, to });
    const radius = tool.diameter / 2;
    const shank = tool.shankDiameter / 2;
    // one as wide as the cutter follows it into the cut, so only a wider one can hit the blank
    const wider = shank > radius && tool.stickOut > tool.cuttingLength;
    this.carried = [
      { what: 'tool', solid: upright(radius, 0, tool.stickOut), from: 0, to: tool.stickOut, spots: ring(radius, 6), spacing: 3 },
      ...(wider
        ? [{ what: 'shank' as const, solid: upright(shank, tool.cuttingLength, tool.stickOut), from: tool.cuttingLength, to: tool.stickOut, spots: ring(Math.max(radius, shank - cell), 12), spacing: 1.5 }]
        : []),
      {
        what: 'holder',
        solid: upright(tool.holder.radius, tool.stickOut, face),
        from: tool.stickOut,
        to: face,
        spots: [[0, 0], ...ring(tool.holder.radius * 0.55, 6), ...ring(tool.holder.radius, 14)],
        spacing: 6,
      },
      ...shapes.spindle.map(lifted).map((solid) => ({ what: 'spindle' as const, solid, ...footprint(solid), spacing: 8 })),
    ];
    const board = outline(shapes.table).map(([x, y, z]): Point => [x, y, z + table]);
    this.tableTop = [...cornersOf(stock), ...cornersOf(vise.box), ...board];
    this.pieces = mill.turning.map((t, axis) => ({ name: t.name, solids: t.shapes, axis, outline: t.shapes.flatMap(outline) }));
    const reach = Math.max(...this.carried.flatMap((c) => c.spots.map(([x, y]) => Math.hypot(x, y))));
    const edge = shapes.tableSide?.solids.flatMap(outline) ?? [];
    const end = (pick: (...v: number[]) => number, k: number) => pick(...edge.map((p) => p[k]!));
    this.still = edge.length
      ? [end(Math.min, 0) - reach, end(Math.min, 1) - reach, end(Math.min, 2), end(Math.max, 0) + reach, end(Math.max, 1) + reach, end(Math.max, 2)]
      : null;

    // points along the vise's edges, so a corner that meets the flat of the spindle is not missed
    const [x0, y0, z0, x1, y1, z1] = vise.box;
    this.viseEdge = [];
    const parts = [0, 0.25, 0.5, 0.75, 1];
    for (const f of parts)
      for (const g of parts) if (f * g * (1 - f) * (1 - g) === 0) for (const z of [(z0 + z1) / 2, z1]) this.viseEdge.push([x0 + f * (x1 - x0), y0 + g * (y1 - y0), z]);
    this.tipSpots = [[0, 0], ...ring(radius * 0.5, 6), ...ring(Math.max(radius * 0.6, radius - Math.max(0.1 * radius, cell)), 12)];
  }

  poseFor(matrix: Matrix, angles: readonly number[]): Pose {
    let top = -Infinity;
    for (const p of this.tableTop) top = Math.max(top, apply(matrix, ...p)[2]);
    const pieces = this.pieces.map((piece) => {
      const turned = carriedTo(this.input.mill, angles, piece.axis);
      const edge = piece.outline.map((p) => apply(turned, ...p));
      for (const p of edge) top = Math.max(top, p[2]);
      return { ...piece, back: inverse(turned), edge };
    });
    return { matrix, back: inverse(matrix), top, pieces, vise: this.viseEdge.map((p) => apply(matrix, ...p)) };
  }

  /** Whether the tip at this position is too high to meet anything. */
  isClear({ top }: Pose, tip: Point): boolean {
    return tip[2] > this.reachTop(top, tip) + TOUCH;
  }
  private reachTop(top: number, tip: Point): number {
    const b = this.still;
    return b && tip[0] > b[0] && tip[0] < b[3] && tip[1] > b[1] && tip[1] < b[4] ? Math.max(top, b[5]) : top;
  }

  /** Everything solid that the tool, holder or spindle is inside of. */
  contacts(pose: Pose, tip: Point, found: (moving: Moving, obstacle: Obstacle, name?: string) => void): void {
    if (this.isClear(pose, tip)) return;
    const { vise, mill, table } = this.input;
    const top = this.reachTop(pose.top, tip);
    const { table: board, tableSide } = mill.shapes;
    for (const { what, from, to, spots, spacing } of this.carried) {
      const start = tip[2] + from + (from ? STANDING : 0);
      for (let z = start; z <= Math.min(tip[2] + to, top); z += spacing)
        for (const [dx, dy] of spots) {
          const x = tip[0] + dx;
          const y = tip[1] + dy;
          const p = apply(pose.back, x, y, z);
          if (inSolid(board, p[0], p[1], p[2] - table + TOUCH)) found(what, 'table');
          else if (inBox(vise.box, p[0], p[1], p[2] + TOUCH)) found(what, 'vise');
          else if (from && this.inStock(p)) found(what, 'stock');
          const piece = pose.pieces.find(({ solids, back }) => {
            if (!solids.length) return false;
            const q = apply(back, x, y, z);
            return solids.some((s) => inSolid(s, ...q));
          });
          if (piece) found(what, 'mill', piece.name);
          else if (tableSide?.solids.some((s) => inSolid(s, x, y, z))) found(what, 'mill', tableSide.name);
        }
    }
    const against = (p: Point, obstacle: Obstacle, name?: string) => {
      if (p[2] < tip[2]) return;
      const hit = this.carried.find(({ solid }) => inSolid(solid, p[0] - tip[0], p[1] - tip[1], p[2] - tip[2]));
      if (hit) found(hit.what, obstacle, name);
    };
    for (const { edge, name } of pose.pieces) for (const p of edge) against(p, 'mill', name);
    for (const p of pose.vise) against(p, 'vise');
  }

  /** Whether the cutting end of the tool stands in stock. */
  tipInStock(pose: Pose, tip: Point): boolean {
    return STOCK_HEIGHTS.some((h) => tip[2] + h <= pose.top && this.tipSpots.some(([x, y]) => this.inStock(apply(pose.back, tip[0] + x, tip[1] + y, tip[2] + h))));
  }

  /** Whether stock stands under the tool this far above its tip. */
  stockAbove(pose: Pose, tip: Point, height: number): boolean {
    return this.tipSpots.some(([x, y]) => this.inStock(apply(pose.back, tip[0] + x, tip[1] + y, tip[2] + height)));
  }

  private inStock(p: Point): boolean {
    if (!inBox(this.input.stock, p[0], p[1], p[2])) return false;
    const still = this.cuts.views.every(({ pose, heights }) => {
      const q = apply(pose, p[0], p[1], p[2]);
      return heights.at(q[0], q[1]) >= q[2] + STANDING;
    });
    return still && this.cuts.barrels.every((b) => b.over(p[0], p[1], p[2]) >= STANDING);
  }
}
