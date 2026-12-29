import type { Matrix, Point, Triangles } from '@metal-made/toolpath';
import { cornersOfBlock, jumps } from './block';
import { eyeOf, project } from './lens';
import { between, cross, dot, middle, subtract, unit } from './linear';
import { tableSeen } from './place';
import rules from './rules.json';
import type { Block, Gray, Lens, Pixel, Pose } from './types';

interface DesignEdge {
  from: Point;
  to: Point;
  faces: { normal: Point; on: Point }[];
  /** Seen from everywhere, not only where it forms the outline. */
  sharp: boolean;
}
const SAME_POINT = 500; // corners closer than 1/500 mm are one corner

/** The edges of a design that a camera can see. */
export function designEdges(triangles: Triangles): DesignEdge[] {
  const least = Math.cos((rules.part.sharpAngle * Math.PI) / 180);
  const edges = new Map<string, DesignEdge>();
  const point = (i: number): Point => [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!];
  const name = (p: Point) => p.map((v) => Math.round(v * SAME_POINT)).join();
  for (let i = 0; i < triangles.length; i += 9) {
    const corners = [point(i), point(i + 3), point(i + 6)];
    const names = corners.map(name);
    if (new Set(names).size < 3) continue;
    const face = { normal: unit(cross(subtract(corners[1]!, corners[0]!), subtract(corners[2]!, corners[0]!))), on: corners[0]! };
    for (let k = 0; k < 3; k++) {
      const n = (k + 1) % 3;
      const key = [names[k]!, names[n]!].sort().join('|');
      const edge = edges.get(key);
      if (edge) edge.faces.push(face);
      else edges.set(key, { from: corners[k]!, to: corners[n]!, faces: [face], sharp: true });
    }
  }
  return [...edges.values()].map((e) => ({ ...e, sharp: e.faces.length !== 2 || dot(e.faces[0]!.normal, e.faces[1]!.normal) < least }));
}

interface Spot {
  at: Pixel;
  away: number;
  on: Point;
}
const LARGEST = rules.compare.largest; // width of the coarse picture that decides what is hidden
const HIDDEN_BY = rules.compare.hiddenBy; // mm that something must be in front to hide an edge
const EVERY = rules.compare.every; // pixels between spots on an edge

/** The parts of the design's edges that show from here, as runs of spots a few pixels apart. */
function visibleEdges(l: Lens, seen: Pose, triangles: Triangles, edges: DesignEdge[]): Spot[][] {
  const s = Math.min(1, LARGEST / l.width);
  const width = Math.ceil(l.width * s);
  const height = Math.ceil(l.height * s);
  const nearest = new Float32Array(width * height).fill(Infinity);
  for (let i = 0; i < triangles.length; i += 9) {
    const p = [0, 3, 6].map((o) => project(l, seen, [triangles[i + o]!, triangles[i + o + 1]!, triangles[i + o + 2]!]));
    if (p.some((q) => !q)) continue;
    const [a, b, c] = p.map((q) => [q![0] * s, q![1] * s, 1 / q![2]]) as [Point, Point, Point];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) continue;
    const right = Math.min(width - 1, Math.max(a[0], b[0], c[0]));
    const bottom = Math.min(height - 1, Math.max(a[1], b[1], c[1]));
    for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))); y <= bottom; y++)
      for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))); x <= right; x++) {
        const u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area;
        const v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = 1 / (a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
        if (z < nearest[y * width + x]!) nearest[y * width + x] = z;
      }
  }
  const shows = ([x, y, z]: Point) => {
    const px = Math.round(x * s);
    const py = Math.round(y * s);
    for (let j = py - 1; j <= py + 1; j++)
      for (let i = px - 1; i <= px + 1; i++) if (i >= 0 && j >= 0 && i < width && j < height && nearest[j * width + i]! > z - HIDDEN_BY) return true;
    return false;
  };
  const eye = eyeOf(seen);
  const out: Spot[][] = [];
  for (const e of edges) {
    const front = e.faces.map((f) => dot(f.normal, subtract(eye, f.on)) > 0);
    if (!front.some(Boolean) || !(e.sharp || front.some((f) => !f))) continue;
    const a = project(l, seen, e.from);
    const b = project(l, seen, e.to);
    if (!a || !b) continue;
    const count = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / EVERY));
    let run: Spot[] = [];
    const end = () => {
      if (run.length > 1) out.push(run);
      run = [];
    };
    for (let i = 0; i <= count; i++) {
      const on = between(e.from, e.to, i / count);
      const p = project(l, seen, on);
      if (p && shows(p)) run.push({ at: [p[0], p[1]], away: p[2], on });
      else end();
    }
    end();
  }
  return out;
}

/**
 * Where the outline of what is left of the blank can be. The cut may end anywhere between the jaws and
 * the part's underside, so it is drawn at every height in between.
 */
function blankLines(l: Lens, seen: Pose, blank: Block, from: number, to: number): Pixel[] {
  const out: Pixel[] = [];
  const levels = Math.max(1, Math.ceil((to - from) / rules.part.blankStep));
  for (let level = 0; level <= levels; level++) {
    const corners = cornersOfBlock({ ...blank, top: from + ((to - from) * level) / levels }, from).slice(0, 4);
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % 4]!;
      const [p, q] = [project(l, seen, a), project(l, seen, b)];
      const count = p && q ? Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / EVERY) : 0;
      for (let k = 0; k <= count; k++) {
        const at = project(l, seen, between(a, b, k / Math.max(1, count)));
        if (at) out.push([at[0], at[1]]);
      }
    });
  }
  return out;
}

/** Spots by square of the picture, to find neighbours quickly. */
function byPlace<T>(list: T[], at: (item: T) => Pixel, side: number): (p: Pixel) => T[] {
  const squares = new Map<string, T[]>();
  const square = (v: number) => Math.floor(v / side);
  for (const item of list) {
    const [x, y] = at(item);
    const key = `${square(x)},${square(y)}`;
    const group = squares.get(key);
    if (group) group.push(item);
    else squares.set(key, [item]);
  }
  return ([x, y]) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => squares.get(`${square(x) + i},${square(y) + j}`) ?? []));
}

export interface PartSpot {
  at: Pixel;
  state: 'same' | 'off' | 'unclear';
}
export interface PartCheck {
  spots: PartSpot[];
  /** Shares of the visible outline. */
  same: number;
  off: number;
  /** Whether enough of the outline was clear to say anything. */
  clear: boolean;
  /** The worst place that is more than a speck: how far off in mm, where on the part, and where in the picture. */
  worst: { by: number; on: Point; at: Pixel } | null;
}

function lowestOf(triangles: Triangles): number {
  let lowest = Infinity;
  for (let i = 2; i < triangles.length; i += 3) lowest = Math.min(lowest, triangles[i]!);
  return lowest;
}

/**
 * Compares a picture of the finished part with its design. For every edge of the design that should show,
 * it looks sideways for the nearest clear edge in the picture. The part still stands on what is left of the
 * blank, so nothing down there counts, and neither do the blank's own edges.
 */
export function comparePart(l: Lens, camera: Pose, table: Matrix, triangles: Triangles, gray: Gray, blank: Block, jawTop: number): PartCheck {
  const r = rules.part;
  const limits = rules.compare;
  const seen = tableSeen(camera, table);
  const bottom = Math.max(lowestOf(triangles), jawTop);
  const above = bottom + rules.blank.aboveJaws;
  const runs = visibleEdges(l, seen, triangles, designEdges(triangles));
  const ofBlank = byPlace(blankLines(l, seen, blank, jawTop, bottom), (p) => p, 8);
  const others = byPlace(runs.flatMap((run) => run.map((spot) => ({ spot, run }))), (o) => o.spot.at, 8);
  /** Whether another line of the design, or the blank, explains an edge at this place. */
  const isOther = (at: Pixel, run: Spot[]) => {
    const isNear = (p: Pixel) => Math.hypot(p[0] - at[0], p[1] - at[1]) < r.otherLine;
    return others(at).some((o) => o.run !== run && isNear(o.spot.at)) || ofBlank(at).some(isNear);
  };
  const looked: { spot: Spot; nx: number; ny: number; by: number | null }[] = [];
  for (const run of runs) {
    const [a, b] = [run[0]!.at, run.at(-1)!.at];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (n < limits.shortest) continue;
    const nx = -(b[1] - a[1]) / n;
    const ny = (b[0] - a[0]) / n;
    for (const spot of run) {
      if (spot.on[2] <= above) continue;
      const perPixel = spot.away / l.focusX;
      const reach = Math.min(limits.mostReach, r.reach / perPixel);
      const found = jumps(gray, ...spot.at, nx, ny, reach, r.leastContrast).filter(([o]) => Math.abs(o) <= reach);
      const strongest = Math.max(0, ...found.map(([, strength]) => strength));
      const nearest = found
        .filter(([o, strength]) => strength >= limits.strong * strongest && (Math.abs(o) * perPixel <= r.tolerance || !isOther([spot.at[0] + nx * o, spot.at[1] + ny * o], run)))
        .sort(([p], [q]) => Math.abs(p) - Math.abs(q))[0];
      const by = nearest ? nearest[0] * perPixel : null;
      looked.push({ spot, nx, ny, by });
    }
  }

  // one spot is noisy, so each takes the middle value of its neighbours along the same line
  const near = byPlace(looked, (s) => s.spot.at, limits.neighbours);
  const judged = looked.map((s) => {
    const group = near(s.spot.at).flatMap((q) => {
      const same = q.nx * s.nx + q.ny * s.ny;
      const [dx, dy] = [q.spot.at[0] - s.spot.at[0], q.spot.at[1] - s.spot.at[1]];
      const alongside = Math.abs(same) > limits.parallel && Math.hypot(dx, dy) < limits.neighbours && Math.abs(dx * s.nx + dy * s.ny) < limits.sameLine;
      return alongside ? [q.by === null ? null : q.by * Math.sign(same)] : [];
    });
    const values = group.filter((v) => v !== null);
    const by = values.length >= limits.leastValues && values.length >= group.length / 2 ? middle(values) : null;
    const state: PartSpot['state'] = by === null ? 'unclear' : Math.abs(by) <= r.tolerance ? 'same' : 'off';
    return { ...s.spot, by, state };
  });
  const off = judged.filter((s) => s.state === 'off');
  const share = (state: PartSpot['state']) => judged.filter((s) => s.state === state).length / Math.max(1, judged.length);
  let worst: (NonNullable<PartCheck['worst']> & { weight: number }) | null = null;
  for (const s of off) {
    const group = off.filter((q) => Math.hypot(q.at[0] - s.at[0], q.at[1] - s.at[1]) < limits.placeSize);
    if (group.length < limits.leastSpots) continue;
    const by = middle(group.map((q) => Math.abs(q.by!)));
    const weight = by * Math.min(group.length, limits.mostSpots);
    if (!worst || weight > worst.weight) worst = { by, on: s.on, at: s.at, weight };
  }
  return {
    spots: judged.map(({ at, state }) => ({ at, state })),
    same: share('same'),
    off: share('off'),
    clear: judged.length > 0 && 1 - share('unclear') >= r.leastClear,
    worst: worst && { by: worst.by, on: worst.on, at: worst.at },
  };
}
