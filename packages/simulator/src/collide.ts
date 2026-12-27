import type { Solid } from '@metal-made/catalog';
import { apply, inverse, type Matrix, type Point } from '@metal-made/toolpath';
import { cornersOf, footprint, inBox, inSolid, outline, ring } from './solids';
import type { Moving, Obstacle, SimulatorInput, SimulatorTool, View } from './types';

const TOUCH = 0.01;
const STANDING = 0.05;
const STOCK_HEIGHTS = [0.35, 1.5, 4, 9]; // above the tip, where the tool feels for stock

export interface Pose {
  matrix: Matrix;
  back: Matrix;
  tilt: number;
  /** Highest point of everything that moves with the table. */
  top: number;
  /** Outline of the platform and vise in this pose, in machine axes. */
  platform: Point[];
  vise: Point[];
}

/** Finds what one tool, and all that holds it, touches at one position. Shapes are felt at points, so contacts under a few mm can be missed. */
export class Collider {
  private readonly carried: { what: Moving; solid: Solid; from: number; to: number; spots: [number, number][]; spacing: number }[];
  private readonly tableTop: Point[];
  private readonly platform: Point[];
  private readonly viseEdge: Point[];
  private readonly tipSpots: [number, number][];
  private readonly driveTop: number;
  private readonly driveStart: number;

  constructor(
    private readonly input: SimulatorInput,
    tool: SimulatorTool,
    private readonly views: View[],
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
    this.tableTop = [...cornersOf(stock), ...cornersOf(vise.box), ...ring(shapes.table.radius, 24).map(([x, y]): Point => [x, y, table])];
    this.platform = shapes.platform.flatMap(outline);
    const reach = Math.max(...this.carried.flatMap((c) => c.spots.map(([x]) => x)));
    this.driveTop = Math.max(-Infinity, ...shapes.drive.flatMap(outline).map((p) => p[2]));
    this.driveStart = Math.min(Infinity, ...shapes.drive.flatMap(outline).map((p) => p[0])) - reach;

    // points along the vise's edges, so a corner that meets the flat of the spindle is not missed
    const [x0, y0, z0, x1, y1, z1] = vise.box;
    this.viseEdge = [];
    const parts = [0, 0.25, 0.5, 0.75, 1];
    for (const f of parts)
      for (const g of parts) if (f * g * (1 - f) * (1 - g) === 0) for (const z of [(z0 + z1) / 2, z1]) this.viseEdge.push([x0 + f * (x1 - x0), y0 + g * (y1 - y0), z]);
    this.tipSpots = [[0, 0], ...ring(radius * 0.5, 6), ...ring(Math.max(radius * 0.6, radius - Math.max(0.1 * radius, cell)), 12)];
  }

  poseFor(matrix: Matrix, tilt: number): Pose {
    let top = -Infinity;
    for (const p of this.tableTop) top = Math.max(top, apply(matrix, ...p)[2]);
    const platform = this.platform.map((p) => tilted(p, tilt));
    for (const p of platform) top = Math.max(top, p[2]);
    return { matrix, back: inverse(matrix), tilt, top, platform, vise: this.viseEdge.map((p) => apply(matrix, ...p)) };
  }

  /** Whether the tip at this position is too high to meet anything. */
  isClear({ top }: Pose, tip: Point): boolean {
    return tip[2] > this.reachTop(top, tip) + TOUCH;
  }
  private reachTop(top: number, tip: Point): number {
    return tip[0] > this.driveStart ? Math.max(top, this.driveTop) : top;
  }

  /** Everything solid that the tool, holder or spindle is inside of. */
  contacts(pose: Pose, tip: Point, found: (moving: Moving, obstacle: Obstacle) => void): void {
    if (this.isClear(pose, tip)) return;
    const { vise, mill, table } = this.input;
    const top = this.reachTop(pose.top, tip);
    const { radius, thickness } = mill.shapes.table;
    const cos = Math.cos((pose.tilt * Math.PI) / 180);
    const sin = Math.sin((pose.tilt * Math.PI) / 180);
    for (const { what, from, to, spots, spacing } of this.carried) {
      const start = tip[2] + from + (from ? STANDING : 0);
      for (let z = start; z <= Math.min(tip[2] + to, top); z += spacing)
        for (const [dx, dy] of spots) {
          const x = tip[0] + dx;
          const y = tip[1] + dy;
          const p = apply(pose.back, x, y, z);
          if (p[2] < table - TOUCH && p[2] > table - thickness && p[0] ** 2 + p[1] ** 2 < radius ** 2) found(what, 'table');
          else if (inBox(vise.box, p[0], p[1], p[2] + TOUCH)) found(what, 'vise');
          else if (from && this.inStock(p)) found(what, 'stock');
          const y0 = cos * y + sin * z;
          const z0 = cos * z - sin * y;
          if (mill.shapes.platform.some((s) => inSolid(s, x, y0, z0))) found(what, 'platform');
          else if (mill.shapes.drive.some((s) => inSolid(s, x, y, z))) found(what, 'drive');
        }
    }
    const against = (p: Point, obstacle: Obstacle) => {
      if (p[2] < tip[2]) return;
      const hit = this.carried.find(({ solid }) => inSolid(solid, p[0] - tip[0], p[1] - tip[1], p[2] - tip[2]));
      if (hit) found(hit.what, obstacle);
    };
    for (const p of pose.platform) against(p, 'platform');
    for (const p of pose.vise) against(p, 'vise');
  }

  /** Whether the cutting end of the tool stands in stock. */
  tipInStock(pose: Pose, tip: Point): boolean {
    return STOCK_HEIGHTS.some((h) => tip[2] + h <= pose.top && this.tipSpots.some(([x, y]) => this.inStock(apply(pose.back, tip[0] + x, tip[1] + y, tip[2] + h))));
  }

  private inStock(p: Point): boolean {
    if (!inBox(this.input.stock, p[0], p[1], p[2])) return false;
    return this.views.every(({ pose, heights }) => {
      const q = apply(pose, p[0], p[1], p[2]);
      return heights.at(q[0], q[1]) >= q[2] + STANDING;
    });
  }
}

function tilted([x, y, z]: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  return [x, Math.cos(a) * y - Math.sin(a) * z, Math.sin(a) * y + Math.cos(a) * z];
}
