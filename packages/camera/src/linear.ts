import type { Matrix, Point } from '@metal-made/toolpath';

export const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Point, k: number): Point => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const size = (a: Point) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Point): Point => scale(a, 1 / (size(a) || 1));
export const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const squares = (list: number[]) => list.reduce((sum, v) => sum + v * v, 0);
export function middle(list: number[]): number {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? NaN;
}

/** The turn around an axis, whose length is the angle in radians. */
export function turn(axis: Point): Matrix {
  const angle = size(axis);
  if (angle < 1e-12) return [1, -axis[2], axis[1], axis[2], 1, -axis[0], -axis[1], axis[0], 1];
  const [x, y, z] = scale(axis, 1 / angle);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}

/** The axis and angle of a turn. The opposite of `turn`. */
export function axisOf(m: Matrix): Point {
  const angle = Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2)));
  const v: Point = [m[7] - m[5], m[2] - m[6], m[3] - m[1]];
  if (angle < 1e-7) return scale(v, 0.5);
  if (Math.PI - angle < 1e-4) {
    // half a turn: only the squares of the axis are left in the matrix
    const a = [m[0], m[4], m[8]].map((x) => Math.sqrt(Math.max(0, (x + 1) / 2)));
    const k = a.indexOf(Math.max(...a));
    return a.map((x, i) => (i !== k && m[k * 3 + i]! + m[i * 3 + k]! < 0 ? -x : x) * angle) as Point;
  }
  return scale(v, angle / (2 * Math.sin(angle)));
}

const empty = (n: number) => Array.from({ length: n }, () => new Array<number>(n).fill(0));
export { empty as emptySquare };

/** Solves a set of equations. Null when they have no single answer. */
export function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[p]![i]!)) p = r;
    [m[i], m[p]] = [m[p]!, m[i]!];
    if (!(Math.abs(m[i]![i]!) >= 1e-300)) return null;
    for (let r = i + 1; r < n; r++) {
      const f = m[r]![i]! / m[i]![i]!;
      if (f) for (let c = i; c <= n; c++) m[r]![c]! -= f * m[i]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let v = m[i]![n]!;
    for (let c = i + 1; c < n; c++) v -= m[i]![c]! * x[c]!;
    x[i] = v / m[i]![i]!;
  }
  return x;
}

/** The diagonal of the inverse: how uncertain each unknown is. */
export function uncertainty(a: number[][]): number[] | null {
  const out: number[] = [];
  for (let j = 0; j < a.length; j++) {
    const column = solve(a, a.map((_, i) => (i === j ? 1 : 0)));
    if (!column) return null;
    out.push(column[j]!);
  }
  return out;
}

/** The direction a symmetric matrix stretches least (Jacobi's method). */
export function leastStretched(symmetric: number[][]): number[] {
  const n = symmetric.length;
  const a = symmetric.map((r) => [...r]);
  const v = a.map((_, i) => a.map((_, j) => (i === j ? 1 : 0)) as number[]);
  const rotate = (m: number[][], c: number, s: number, p: number, q: number) => {
    for (const row of m) [row[p], row[q]] = [c * row[p]! - s * row[q]!, s * row[p]! + c * row[q]!];
  };
  for (let round = 0; round < 60; round++) {
    let off = 0;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        const apq = a[p]![q]!;
        off += apq ** 2;
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        rotate(a, c, s, p, q);
        for (let i = 0; i < n; i++) [a[p]![i], a[q]![i]] = [c * a[p]![i]! - s * a[q]![i]!, s * a[p]![i]! + c * a[q]![i]!];
        rotate(v, c, s, p, q);
      }
    if (off < 1e-22) break;
  }
  let k = 0;
  for (let i = 1; i < n; i++) if (a[i]![i]! < a[k]![k]!) k = i;
  return v.map((r) => r[k]!);
}

export interface Fit<P> {
  value: P;
  misses: number[];
  cost: number;
  /** How strongly the misses depend on each unknown. */
  normal: number[][];
}
const NUDGE = 1e-5;

/** One step of a fit: tries ever shorter steps until one makes the misses smaller. */
function improve<T>(normal: number[][], slope: number[], cost: number, damping: number, tries: number, attempt: (step: number[]) => { value: T; cost: number }) {
  for (let t = 0; t < tries; t++) {
    const step = solve(normal.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damping) + 1e-12 : v))), slope);
    const next = step && attempt(step);
    if (next && next.cost <= cost) return { next, damping: Math.max(1e-9, damping / 6) };
    damping *= 7;
  }
  return null;
}
export { improve as fitStep };

/** Changes a value until its misses are as small as they get (Levenberg-Marquardt). */
export function fit<P>(start: P, unknowns: number, change: (value: P, by: number[]) => P, missesOf: (value: P) => number[], rounds = 40): Fit<P> {
  let value = start;
  let misses = missesOf(value);
  let cost = squares(misses);
  let damping = 1e-3;
  let normal: number[][] = [];
  for (let round = 0; round < rounds; round++) {
    const slopes: number[][] = [];
    for (let j = 0; j < unknowns; j++) {
      const by = new Array<number>(unknowns).fill(0);
      by[j] = NUDGE;
      const up = missesOf(change(value, by));
      by[j] = -NUDGE;
      const down = missesOf(change(value, by));
      slopes.push(up.map((v, i) => (v - down[i]!) / (2 * NUDGE)));
    }
    const product = (a: number[], b: number[]) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
      return sum;
    };
    normal = slopes.map((a) => slopes.map((b) => product(a, b)));
    const found = improve(normal, slopes.map((a) => -product(a, misses)), cost, damping, 12, (step) => {
      const v = change(value, step);
      const m = missesOf(v);
      return { value: { v, m }, cost: squares(m) };
    });
    if (!found) break;
    const small = cost - found.next.cost <= 1e-10 * cost;
    ({ v: value, m: misses } = found.next.value);
    ({ cost } = found.next);
    ({ damping } = found);
    if (small) break;
  }
  return { value, misses, cost, normal };
}
