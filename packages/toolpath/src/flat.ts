/// <reference path="./clipper-lib.d.ts" />
import { Clipper, ClipperOffset, ClipType, EndType, JoinType, PolyFillType, PolyType, type IntPoint, type Path } from 'clipper-lib';

/** Shapes seen from the tool. Clipper counts in whole numbers, so one step is a micron. */
export type Shape = Path[];
export type XY = [number, number];
const STEPS_PER_MM = 1000;
const ARC_TOLERANCE = 0.004;
const CLEAN = 0.0015;

export const point = (x: number, y: number): IntPoint => ({ X: Math.round(x * STEPS_PER_MM), Y: Math.round(y * STEPS_PER_MM) });
export const areaOf = (shape: Shape) => shape.reduce((sum, p) => sum + Clipper.Area(p), 0) / STEPS_PER_MM ** 2;
export const isSpeck = (path: Path) => Clipper.Area(path) <= 1;

export function union(a: Shape, b: Shape = []): Shape {
  const clipper = new Clipper();
  const out: Shape = [];
  clipper.AddPaths(a, PolyType.ptSubject, true);
  if (b.length) clipper.AddPaths(b, PolyType.ptClip, true);
  clipper.Execute(ClipType.ctUnion, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return out;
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

export function grow(shape: Shape, distance: number): Shape {
  if (!shape.length) return [];
  const offset = new ClipperOffset(2, ARC_TOLERANCE * STEPS_PER_MM);
  const out: Shape = [];
  offset.AddPaths(withoutEdgeHoles(shape), JoinType.jtRound, EndType.etClosedPolygon);
  offset.Execute(out, distance * STEPS_PER_MM);
  return Clipper.CleanPolygons(out, CLEAN * STEPS_PER_MM).filter((p) => p.length > 2);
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
export const climbLoops = (shape: Shape): XY[][] => shape.map((p) => p.map((q): XY => [q.X / STEPS_PER_MM, q.Y / STEPS_PER_MM]).reverse());
