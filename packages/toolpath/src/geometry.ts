/** x, y and z of the lowest corner, then of the highest. */
export type Box = [number, number, number, number, number, number];
/** Three by three, row by row. */
export type Matrix = readonly [number, number, number, number, number, number, number, number, number];
export type Point = [number, number, number];
export type Triangles = Float32Array;

export const SAME: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const ROUNDING = 1e-12;

/** First b, then a. */
export function multiply(a: Matrix, b: Matrix): Matrix {
  const out: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!);
  return out as unknown as Matrix;
}
export const apply = (m: Matrix, x: number, y: number, z: number): Point => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
];
/** Turns the other way. Only right for matrices that turn without stretching. */
export const inverse = (m: Matrix): Matrix => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

export function boxOf(triangles: Triangles): Box {
  const box: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < triangles.length; i++) {
    const k = i % 3;
    const v = triangles[i]!;
    if (v < box[k]!) box[k] = v;
    if (v > box[k + 3]!) box[k + 3] = v;
  }
  return box;
}

export function move(triangles: Triangles, m: Matrix, by: Point = [0, 0, 0]): Triangles {
  const out = new Float32Array(triangles.length);
  for (let i = 0; i < triangles.length; i += 3) {
    const p = apply(m, triangles[i]!, triangles[i + 1]!, triangles[i + 2]!);
    for (let k = 0; k < 3; k++) out[i + k] = p[k]! + by[k]!;
  }
  return out;
}

/** The box around a turned box. */
export function turnBox(m: Matrix, b: Box): Box {
  const corners: number[] = [];
  for (let i = 0; i < 8; i++) corners.push(...apply(m, b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]));
  return boxOf(new Float32Array(corners));
}

/**
 * Where the machine carries a point on its table when it stands at these angles. On the table Z points
 * up and the front faces the viewer. In the machine the tool points along -Z.
 * The tilt axis is the machine's X. The turn axis stands on the table and tilts along with it.
 */
export function poseAt(tilt: number, turn: number): Matrix {
  const a = (tilt * Math.PI) / 180;
  const b = (turn * Math.PI) / 180;
  const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
  const tilted: Matrix = [1, 0, 0, 0, ca, -sa, 0, sa, ca];
  const turned: Matrix = [cb, 0, sb, 0, 1, 0, -sb, 0, cb];
  const standing: Matrix = [1, 0, 0, 0, 0, 1, 0, -1, 0];
  return multiply(multiply(tilted, turned), standing).map((v) => (Math.abs(v - Math.round(v)) < ROUNDING ? Math.round(v) || 0 : v)) as unknown as Matrix;
}
