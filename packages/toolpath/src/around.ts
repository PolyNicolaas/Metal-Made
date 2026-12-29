import { apply, inverse, type Box, type Point, type Triangles } from './geometry';
import type { Layout } from './layout';
import rules from './rules.json';
import { levelReach } from './reach';
import { standing } from './standing';
import { tableDown } from './views';
import type { AroundPlan, PlanInput, SidePlan, ToolUse, TurnMove } from './types';

const ROUND = 360;
/** Degrees between the places where the part is felt. */
const SAMPLE = rules.around.sample;
/** Degrees between the places where the stock is felt, and the size of its cells. */
const STOCK_SAMPLE = rules.around.stockSample;
const PER_STOCK_SAMPLE = STOCK_SAMPLE / SAMPLE;
const STOCK_CELL = rules.around.stockCell;
const STEEP = rules.around.steep;
const LEAST_JUMP = rules.around.leastJump;
const TOLERANCE = rules.around.tolerance;
const SLACK = 1e-9;
const LEVEL = 1e-6;
const SECONDS = 60;
const NOTHING = -Infinity;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The highest point of a triangle under a flat round tool with its middle at 0, `at`, or -Infinity. Corners are x, y, z. */
export function touchOf([ax, ay, az, bx, by, bz, cx, cy, cz]: readonly number[], at: number, radius: number): number {
  const r2 = radius * radius;
  let top = NOTHING;
  const edge = (px: number, py: number, pz: number, qx: number, qy: number, qz: number) => {
    const [dx, dy] = [qx - px, qy - py];
    const a = dx * dx + dy * dy;
    const c = px * px + py * py - r2;
    if (a < SLACK) {
      if (c <= 0) top = Math.max(top, pz, qz);
      return;
    }
    const b = px * dx + py * dy;
    const root = b * b - a * c;
    if (root < 0) return;
    const s = Math.sqrt(root);
    const [from, to] = [Math.max(0, (-b - s) / a), Math.min(1, (-b + s) / a)];
    if (from <= to) top = Math.max(top, pz + (qz - pz) * from, pz + (qz - pz) * to);
  };
  const [ay0, by0, cy0] = [ay! - at, by! - at, cy! - at];
  edge(ax!, ay0, az!, bx!, by0, bz!);
  edge(bx!, by0, bz!, cx!, cy0, cz!);
  edge(cx!, cy0, cz!, ax!, ay0, az!);
  // the highest spot can also lie inside the triangle, at the edge of the tool
  const [ux, uy, uz, vx, vy, vz] = [bx! - ax!, by0 - ay0, bz! - az!, cx! - ax!, cy0 - ay0, cz! - az!];
  const d = ux * vy - uy * vx;
  if (Math.abs(d) < SLACK) return top;
  const gx = (uz * vy - uy * vz) / d;
  const gy = (ux * vz - uz * vx) / d;
  const steep = Math.hypot(gx, gy);
  const [px, py] = steep > SLACK ? [(gx / steep) * radius, (gy / steep) * radius] : [0, 0];
  const u = ((px - ax!) * vy - (py - ay0) * vx) / d;
  const v = (ux * (py - ay0) - uy * (px - ax!)) / d;
  return u >= 0 && v >= 0 && u + v <= 1 ? Math.max(top, az! + uz * u + vz * v) : top;
}

/** How far from the axis the tip must stay at every row and angle, to keep out of the part. */
function partReach(solid: Triangles, rows: number[], radius: number, turn: (k: number) => readonly [number, number]): Float64Array[] {
  const samples = ROUND / SAMPLE;
  const out = rows.map(() => new Float64Array(samples).fill(NOTHING));
  const turns = Array.from({ length: samples }, (_, k) => turn(k));
  const spacing = rows.length > 1 ? rows[0]! - rows[1]! : 1;
  for (let i = 0; i < solid.length; i += 9) {
    const t = solid.subarray(i, i + 9) as unknown as number[];
    const low = Math.min(t[2]!, t[5]!, t[8]!) - radius;
    const high = Math.max(t[2]!, t[5]!, t[8]!) + radius;
    const first = Math.max(0, Math.ceil((rows[0]! - high) / spacing));
    const last = Math.min(rows.length - 1, Math.floor((rows[0]! - low) / spacing));
    if (first > last) continue;
    for (let k = 0; k < samples; k++) {
      const [c, s] = turns[k]!;
      const x = [0, 3, 6].map((q) => c * t[q]! + s * t[q + 1]!) as Point;
      if ((x[0] > radius && x[1] > radius && x[2] > radius) || (x[0] < -radius && x[1] < -radius && x[2] < -radius)) continue;
      const z = [0, 3, 6].map((q) => s * t[q]! - c * t[q + 1]!) as Point;
      if (z[0] < 0 && z[1] < 0 && z[2] < 0) continue; // another angle does the far half
      const seen = [x[0], t[2]!, z[0], x[1], t[5]!, z[1], x[2], t[8]!, z[2]];
      for (let row = first; row <= last; row++) {
        const touch = touchOf(seen, rows[row]!, radius);
        if (touch > out[row]![k]!) out[row]![k] = touch;
      }
    }
  }
  return out;
}

/** How far the stock still reaches out under round shapes of a few sizes around the tool, at every row and angle. */
function stockReach(box: Box, stands: (p: Point) => boolean, rows: number[], radii: number[], turn: (k: number) => readonly [number, number]): Float32Array[][] {
  const c = STOCK_CELL;
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((box[k + 3]! - box[k]!) / c)) as Point;
  const at = (i: number, j: number, k: number): Point => [box[0] + (i + 0.5) * c, box[1] + (j + 0.5) * c, box[2] + (k + 0.5) * c];
  const full = new Uint8Array(nx * ny * nz);
  const widest = Math.max(...radii);
  const layers = Array.from({ length: nz }, (_, k) => k).filter((k) => at(0, 0, k)[2] > Math.min(...rows) - widest - c);
  for (const k of layers) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (stands(at(i, j, k))) full[(k * ny + j) * nx + i] = 1;
  const samples = ROUND / STOCK_SAMPLE;
  const columns = 2 * Math.ceil(widest / c);
  const tops = new Float32Array(columns);
  const out = radii.map(() => rows.map(() => new Float32Array(samples).fill(NOTHING)));
  const turns = Array.from({ length: samples }, (_, k) => turn(k * PER_STOCK_SAMPLE));
  for (const k of layers) {
    const height = at(0, 0, k)[2];
    const rim: [number, number][] = [];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const q = (k * ny + j) * nx + i;
        if (!full[q]) continue;
        const inside = i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && full[q - 1] && full[q + 1] && full[q - nx] && full[q + nx];
        if (!inside) rim.push([at(i, j, k)[0], at(i, j, k)[1]]);
      }
    if (!rim.length) continue;
    turns.forEach(([cos, sin], a) => {
      tops.fill(NOTHING);
      for (const [px, py] of rim) {
        const column = Math.floor((cos * px + sin * py) / c) + columns / 2;
        if (column < 0 || column >= columns) continue;
        const z = sin * px - cos * py;
        if (z > tops[column]!) tops[column] = z;
      }
      radii.forEach((radius, r) =>
        rows.forEach((row, i) => {
          const across2 = (radius + c / 2) ** 2 - (row - height) ** 2;
          if (across2 <= 0) return;
          const half = Math.sqrt(across2);
          const own = out[r]![i]!;
          for (let q = Math.max(0, Math.floor(-half / c) + columns / 2); q < Math.min(columns, Math.ceil(half / c) + columns / 2); q++) if (tops[q]! > own[a]!) own[a] = tops[q]!;
        }),
      );
    });
  }
  return out;
}

/** The fewest straight pieces that stay above a row of heights, and hardly higher. Gives the numbers of the places to pass. */
function straighten(heights: Float64Array): number[] {
  const out = [0];
  const last = heights.length - 1;
  while (out.at(-1)! < last) {
    const from = out.at(-1)!;
    let to = from + 1;
    let [low, high] = [-Infinity, Infinity];
    // the slopes that pass every place on the way at the right height
    for (let k = from + 1; k <= last; k++) {
      const rise = heights[k]! - heights[from]!;
      const slope = rise / (k - from);
      if (slope >= low && slope <= high) to = k;
      low = Math.max(low, (rise - TOLERANCE) / (k - from));
      high = Math.min(high, (rise + TOLERANCE) / (k - from));
      if (low > high) break;
    }
    out.push(to);
  }
  return out;
}

/**
 * A light last pass around the part, with the table turning under the tool. The tool stands square to the turning axis and
 * moves in and out with the part, one row at a time from the free end down. It never enters the design, and it takes no more than a
 * thin layer at a time, whatever the sides before left standing.
 */
export function planAround(input: PlanInput, layout: Layout, use: ToolUse, done: SidePlan[]): AroundPlan | null {
  const { around, mill } = input;
  if (!around) return null;
  const { tool, cutting } = use;
  const { start, axis, direction, from, maxRate } = around;
  const upright = tableDown(start.pose);
  const back = inverse(upright);
  const radius = tool.diameter / 2;
  // the view's x and z of a spot on the table, at each place around
  const zero = Math.atan2(start.pose[6], -start.pose[7]);
  const turn = (k: number) => {
    const angle = zero + radians(direction * (from + k * SAMPLE - start.angles[axis]!));
    return [Math.cos(angle), Math.sin(angle)] as const;
  };

  const step = Math.min(rules.aroundStep, cutting.sidewaysStep * tool.diameter);
  const top = layout.part[5] + radius - step;
  const lowest = Math.max(levelReach(layout, tool), layout.part[2]);
  const rows = Array.from({ length: Math.max(0, Math.floor((top - lowest) / step) + 1) }, (_, i) => top - i * step);
  if (!rows.length) return null;

  const part = partReach(layout.solid, rows, radius, turn);
  const wider = Math.max(radius, tool.shankDiameter / 2) + rules.shankGap;
  const [near, shank, holder] = stockReach(layout.stock, standing(layout, done), rows, [radius, wider, tool.holderRadius + rules.holderGap], turn) as [Float32Array[], Float32Array[], Float32Array[]];
  const deepest = Math.max(0, mill.travel.z.min - tool.offset + rules.travelMargin);
  const layer = cutting.depthPerPass * rules.aroundLayer;
  const samples = ROUND / SAMPLE;
  const corner = Math.max(...[0, 3].flatMap((i) => [1, 4].map((j) => Math.hypot(layout.stock[i]!, layout.stock[j]!))));
  const clear = corner + rules.clearance;

  /** How far out the tip stays during one turn, from the first place to the same place again. */
  const wanted = rows.map((_, row) => {
    const own = part[row]!;
    const raised = new Float64Array(samples + 1);
    for (let k = 0; k <= samples; k++) {
      const here = own[k % samples]!;
      const beside = Math.max(own[(k + samples - 1) % samples]!, own[(k + 1) % samples]!);
      // an upright wall comes in between two places, so the tool goes up before it
      const jump = Math.max(LEAST_JUMP, STEEP * Math.max(0, beside) * radians(SAMPLE));
      const a = Math.floor(k / PER_STOCK_SAMPLE) % (ROUND / STOCK_SAMPLE);
      const b = (a + 1) % (ROUND / STOCK_SAMPLE);
      const held = Math.max(shank[row]![a]!, shank[row]![b]!) - tool.cuttingLength;
      const kept = Math.max(holder[row]![a]!, holder[row]![b]!) - tool.stickOut + rules.holderGap;
      raised[k] = Math.max(deepest, beside - here > jump ? beside : here, held, kept);
    }
    return raised;
  });
  const standsTo = (row: number, k: number) => {
    const a = Math.floor(k / PER_STOCK_SAMPLE) % (ROUND / STOCK_SAMPLE);
    return Math.max(near[row]![a]!, near[row]![(a + 1) % (ROUND / STOCK_SAMPLE)]!);
  };

  const path: TurnMove[] = [];
  const fastest = maxRate * rules.aroundRate; // degrees per second
  // where the table can't turn fast enough for the feed, the spindle slows down as much, or the teeth rub instead of cut
  const furthest = Math.hypot(wanted.reduce((most, row) => row.reduce((a, b) => Math.max(a, b), most), 0), radius);
  const slower = Math.min(1, (radians(fastest) * furthest * SECONDS) / cutting.feed);
  const [feed, plunge] = [cutting.feed * slower, cutting.plunge * slower];
  let last = { turn: from, y: rows[0]!, z: clear };
  const go = (kind: TurnMove['kind'], to: typeof last) => {
    const degrees = Math.abs(to.turn - last.turn);
    const out = Math.hypot(Math.max(last.z, to.z), radius);
    const distance = Math.hypot(radians(degrees) * out, to.y - last.y, to.z - last.z);
    const speed = kind === 'rapid' ? mill.maxFeed : kind === 'plunge' ? plunge : feed;
    const seconds = Math.max((distance / speed) * SECONDS, degrees / fastest, kind === 'rapid' ? 0 : ((last.z - to.z) / plunge) * SECONDS);
    if (distance < LEVEL && degrees < LEVEL && path.length) return;
    const [x, y, z] = apply(back, 0, to.y, to.z);
    path.push({ kind, x, y, z, turn: to.turn, seconds });
    last = to;
  };
  go('rapid', last);
  let forward = true;
  for (let row = 0; row < rows.length; row++) {
    let most = 0;
    let idle = true;
    for (let k = 0; k <= samples; k++) {
      const over = standsTo(row, k) - wanted[row]![k]!;
      most = Math.max(most, over);
      if (over > -STOCK_CELL) idle = false;
    }
    if (idle) continue;
    const passes = Math.min(rules.aroundLayers, Math.max(1, Math.ceil(most / layer - 0.5)));
    for (let n = 1; n <= passes; n++) {
      const heights = wanted[row]!.map((z, k) => Math.max(z, standsTo(row, k) - n * layer) + TOLERANCE);
      if (!forward) heights.reverse();
      const places = straighten(heights);
      const at = (k: number) => ({ turn: from + (forward ? k : samples - k) * SAMPLE, y: rows[row]!, z: heights[k]! });
      const first = at(0);
      // up before it goes along, and down only after
      if (first.z > last.z) go('feed', { ...last, z: first.z });
      go('feed', { ...last, y: first.y });
      go('plunge', first);
      for (const k of places.slice(1)) go('feed', at(k));
      forward = !forward;
    }
  }
  if (path.length < 2) return null;
  go('rapid', { ...last, z: clear });
  const angles = start.angles.map((v, i) => (i === axis ? from : v));
  return {
    tool: tool.number,
    side: { ...start, angles },
    axis,
    to: from + ROUND,
    spindle: Math.max(mill.spindle.min, Math.round(cutting.spindle * slower)),
    path,
    seconds: path.reduce((sum, m) => sum + m.seconds, 0),
  };
}
