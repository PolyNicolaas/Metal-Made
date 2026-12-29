import { unit } from './vectors';

/** x, y and z of the lowest corner, then of the highest. */
export type Box = [number, number, number, number, number, number];
/** Three by three, row by row. */
export type Matrix = readonly [number, number, number, number, number, number, number, number, number];
export type Point = [number, number, number];
export type Triangles = Float32Array;

export const SAME: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** How a mill holds the part: where the part's X and Z point with every angle at 0, and what turns it, from the frame to the part. */
export interface Holding {
  lies: { x: Point; z: Point };
  turning: { about: Point }[];
}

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

/** Counterclockwise when the line points at you. */
export function turnAbout(about: Point, degrees: number): Matrix {
  const [x, y, z] = unit(about);
  const angle = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}

/** Turns table positions into machine positions, with the mill's turning axes at these angles. */
export function poseAt({ lies, turning }: Holding, angles: readonly number[]): Matrix {
  const [x, z] = [unit(lies.x), unit(lies.z)];
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const lying = [0, 1, 2].flatMap((r) => [x[r]!, y[r]!, z[r]!]) as unknown as Matrix;
  const pose = turning.reduceRight((m, { about }, i) => multiply(turnAbout(about, angles[i]!), m), lying);
  return pose.map((v) => (Math.abs(v - Math.round(v)) < ROUNDING ? Math.round(v) || 0 : v)) as unknown as Matrix;
}

/** Whether a spot is within the round bar, as wide as this box and `over` more. Says nothing about its ends. */
export function inRound([x0, y0, , x1, y1]: Box, x: number, y: number, over = 0): boolean {
  const [dx, dy, r] = [x - (x0 + x1) / 2, y - (y0 + y1) / 2, (x1 - x0) / 2 + over];
  return dx * dx + dy * dy <= r * r;
}

/** The thinnest round bar, with its middle in the middle of the part's box, that holds all of the part. */
export function roundWidth(triangles: Triangles, [x0, y0, , x1, y1]: Box): number {
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  let far = 0;
  for (let i = 0; i < triangles.length; i += 3) far = Math.max(far, (triangles[i]! - x) ** 2 + (triangles[i + 1]! - y) ** 2);
  return 2 * Math.sqrt(far);
}

/** A round bar on its end, as wide as this box. */
export function roundTriangles([x0, y0, z0, x1, y1, z1]: Box, parts = 96): Triangles {
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const at = (i: number, z: number): Point => [x + (Math.cos((2 * Math.PI * i) / parts) * (x1 - x0)) / 2, y + (Math.sin((2 * Math.PI * i) / parts) * (y1 - y0)) / 2, z];
  const wedge = (i: number): Point[] => [[x, y, z0], at(i + 1, z0), at(i, z0), [x, y, z1], at(i, z1), at(i + 1, z1), at(i, z0), at(i + 1, z0), at(i + 1, z1), at(i, z0), at(i + 1, z1), at(i, z1)];
  return new Float32Array(Array.from({ length: parts }, (_, i) => wedge(i)).flat(2));
}

/** Which corners of a box make the two triangles of each face, seen from outside. */
const FACES = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] as const;
export function trianglesOf(b: Box): Triangles {
  const corner = (i: number): Point => [b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]];
  return new Float32Array(FACES.flatMap(([p, q, r, s]) => [p, q, r, p, r, s].flatMap(corner)));
}
