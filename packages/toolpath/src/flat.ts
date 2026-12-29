/// <reference path="./clipper-lib.d.ts" />
import { Clipper, ClipperOffset, ClipType, EndType, JoinType, PolyFillType, PolyTree, PolyType, type IntPoint, type Path, type PolyNode } from 'clipper-lib';
import rules from './rules.json';

/** Shapes seen from the tool. Clipper counts in whole numbers, so one step is a micron. */
export type Shape = Path[];
export type XY = [number, number];
const STEPS_PER_MM = 1000;
const ARC_TOLERANCE = rules.flat.arcTolerance;
const CLEAN = rules.flat.clean; // of the tolerance

export const point = (x: number, y: number): IntPoint => ({ X: Math.round(x * STEPS_PER_MM), Y: Math.round(y * STEPS_PER_MM) });
export const areaOf = (shape: Shape) => shape.reduce((sum, p) => sum + Clipper.Area(p), 0) / STEPS_PER_MM ** 2;
export const isSpeck = (path: Path) => Clipper.Area(path) <= 1;

function combine<T extends Shape | PolyTree>(operation: number, a: Shape, b: Shape, out: T, closed = true): T {
  const clipper = new Clipper();
  clipper.AddPaths(a, PolyType.ptSubject, closed);
  if (b.length) clipper.AddPaths(b, PolyType.ptClip, true);
  clipper.Execute(operation, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return out;
}

const LOST = rules.flat.lost; // mm² that rounding may take off a shape
const TRIES = rules.flat.tries;
const scaled = (shape: Shape, by: number): Shape => shape.map((path) => path.map(({ X, Y }) => ({ X: Math.round(X * by), Y: Math.round(Y * by) })));
/**
 * What either shape covers. `b` has to be a clean shape, `a` may be loose pieces that overlap.
 * Where many slivers meet, Clipper sometimes returns an outline the wrong way around, as if it were a hole. All that it holds would then count
 * as free for the tool. A sum never covers less than `b`, which tells. On a finer grid the slivers fall differently, and it comes out right.
 */
export function union(a: Shape, b: Shape = []): Shape {
  const least = areaOf(b) - LOST;
  const sum = (by: number): Shape => combine(ClipType.ctUnion, scaled(a, by), scaled(b, by), []);
  let best: Shape = combine(ClipType.ctUnion, a, b, []);
  for (const by of TRIES) {
    if (areaOf(best) >= least) break;
    const again = scaled(sum(by), 1 / by).filter((path) => Clipper.Area(path) !== 0);
    if (areaOf(again) > areaOf(best)) best = again;
  }
  return best;
}
export const overlap = (a: Shape, b: Shape): Shape => (b.length ? combine(ClipType.ctIntersection, a, b, []) : []);
export const without = (a: Shape, b: Shape): Shape => combine(ClipType.ctDifference, a, b, []);
export const rectangle = (x0: number, y0: number, x1: number, y1: number): Path => [point(x0, y0), point(x1, y0), point(x1, y1), point(x0, y1)];

/** The separate pieces of a shape, each with its holes. */
export function piecesOf(shape: Shape): Shape[] {
  const out: Shape[] = [];
  const visit = (node: PolyNode) => {
    for (const child of node.Childs()) {
      if (!child.IsHole()) out.push([child.Contour(), ...child.Childs().map((hole) => hole.Contour())]);
      visit(child);
    }
  };
  visit(combine(ClipType.ctUnion, shape, [], new PolyTree()));
  return out;
}

const toXY = ({ X, Y }: IntPoint): XY => [X / STEPS_PER_MM, Y / STEPS_PER_MM];

interface Outline {
  points: XY[];
  closed: boolean;
}
/** The parts of an outline that lie outside another shape, in the direction that keeps the outlined shape on the left. */
export function outlineOutside(shape: Shape, inner: Shape): Outline[] {
  return shape.flatMap((loop): Outline[] => {
    if (loop.length < 3) return [];
    const open = [...loop, loop[0]!];
    const pieces = Clipper.OpenPathsFromPolyTree(combine(ClipType.ctDifference, [open], inner, new PolyTree(), false)).filter((p) => p.length > 1);
    const ends = pieces.map((piece) => piece.map(toXY)).map((p) => (follows(p, loop.map(toXY)) ? p : p.reverse()));
    // the loop was opened at its first point, so a piece can go on where another ends
    const [x, y] = toXY(loop[0]!);
    const at = (p: XY) => p[0] === x && p[1] === y;
    const last = ends.findIndex((p) => at(p.at(-1)!));
    const first = ends.findIndex((p) => at(p[0]!));
    if (last < 0 || first < 0) return ends.map((points) => ({ points, closed: false }));
    if (last === first) return [{ points: ends[last]!.slice(0, -1), closed: true }];
    const joined = [...ends[last]!, ...ends[first]!.slice(1)];
    return [joined, ...ends.filter((_, i) => i !== last && i !== first)].map((points) => ({ points, closed: false }));
  });
}

/** Whether a piece of a loop runs the same way as the loop. */
function follows([a, b]: XY[], loop: XY[]): boolean {
  let best = Infinity;
  let same = true;
  const [mx, my] = [(a![0] + b![0]) / 2, (a![1] + b![1]) / 2];
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length]!;
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const length2 = dx * dx + dy * dy;
    const t = length2 ? Math.max(0, Math.min(1, ((mx - p[0]) * dx + (my - p[1]) * dy) / length2)) : 0;
    const d = Math.hypot(mx - p[0] - dx * t, my - p[1] - dy * t);
    if (d < best) [best, same] = [d, (b![0] - a![0]) * dx + (b![1] - a![1]) * dy > 0];
  });
  return same;
}

const lowestOf = (path: Path) => path.reduce((low, { Y }) => Math.max(low, Y), -Infinity);

/**
 * Clipper takes the path with the lowest point for an outline, and reads every path the other way around when that is a hole.
 * Rounding can leave a hairline hole at the very edge of a shape, which would turn the whole shape inside out.
 */
function withoutEdgeHoles(shape: Shape): Shape {
  const lowest = Math.max(...shape.map((p) => (Clipper.Area(p) > 0 ? lowestOf(p) : -Infinity)));
  return shape.filter((p) => Clipper.Area(p) > 0 || lowestOf(p) < lowest);
}

/** `tolerance` is how far a flat piece may cut off a round corner. */
export function grow(shape: Shape, distance: number, tolerance = ARC_TOLERANCE): Shape {
  if (!shape.length) return [];
  const offset = new ClipperOffset(2, tolerance * STEPS_PER_MM);
  const out: Shape = [];
  offset.AddPaths(withoutEdgeHoles(shape), JoinType.jtRound, EndType.etClosedPolygon);
  offset.Execute(out, distance * STEPS_PER_MM);
  return Clipper.CleanPolygons(out, tolerance * CLEAN * STEPS_PER_MM).filter((p) => p.length > 2);
}

export function covers(shape: Shape, x: number, y: number): boolean {
  let odd = false;
  const at = point(x, y);
  for (const path of shape) {
    const hit = Clipper.PointInPolygon(at, path);
    if (hit === -1) return true;
    if (hit) odd = !odd;
  }
  return odd;
}

/** Loops in millimetres, reversed so the wall is on the right. That makes the tool cut in the climb direction. */
export const climbLoops = (shape: Shape): XY[][] => shape.map((p) => p.map(toXY).reverse());

/** The same line with fewer points. */
export function simplify(points: XY[], tolerance: number): XY[] {
  const keep = new Set([0, points.length - 1]);
  const todo: [number, number][] = [[0, points.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop()!;
    const [a, b] = [points[i]!, points[j]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length2 = dx * dx + dy * dy;
    let [most, at] = [tolerance, -1];
    for (let k = i + 1; k < j; k++) {
      const p = points[k]!;
      const t = length2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2)) : 0;
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
      if (d > most) [most, at] = [d, k];
    }
    if (at < 0) continue;
    keep.add(at);
    todo.push([i, at], [at, j]);
  }
  return points.filter((_, i) => keep.has(i));
}

/** A shape with fewer corners, that lies at most this far from the first one. */
export const coarser = (shape: Shape, tolerance: number): Shape =>
  union(shape.map((loop) => simplify([...loop, loop[0]!].map(toXY), tolerance).slice(0, -1).map(([x, y]) => point(x, y))).filter((p) => p.length > 2));
