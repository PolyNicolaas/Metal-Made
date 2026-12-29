/** Nine numbers per triangle: x, y and z of its three corners. */
export type Triangles = Float32Array;

export interface Body {
  /** Empty when the file gives no name. */
  name: string;
  triangles: Triangles;
}

/** A design as it is in the file. Millimetres, unless the file does not say. */
export interface Part {
  bodies: Body[];
  /** False for formats that carry no units. The numbers then need the person's answer. */
  unitsKnown: boolean;
}

export type ImportProblem = 'unsupported' | 'damaged' | 'empty' | 'too-detailed' | 'open';

/** Carries a reason instead of a sentence, so each app can word it. */
export class ImportError extends Error {
  constructor(
    readonly problem: ImportProblem,
    /** How far up the part it is, from 0 to 1, for a problem in one place. */
    readonly height?: number,
  ) {
    super(problem);
    this.name = 'ImportError';
  }
}

export const MM_PER_UNIT = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 } as const;
export type LengthUnit = keyof typeof MM_PER_UNIT;

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

export function boxOf(part: Part): Box {
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const { triangles } of part.bodies)
    for (let i = 0; i < triangles.length; i++) {
      const axis = (i % 3) as 0 | 1 | 2;
      const v = triangles[i]!;
      if (v < box.min[axis]) box.min[axis] = v;
      if (v > box.max[axis]) box.max[axis] = v;
    }
  return box;
}

export const sizeOf = ({ min, max }: Box): [number, number, number] => [max[0] - min[0], max[1] - min[1], max[2] - min[2]];

/** How much material the part is, in cubic millimetres. Bodies that overlap count twice. */
export function volumeOf(part: Part): number {
  // measured from a corner of its own, because small numbers add up more exactly
  const [x, y, z] = boxOf(part).min;
  let sum = 0;
  for (const { triangles: t } of part.bodies) {
    let body = 0;
    for (let i = 0; i < t.length; i += 9) {
      const [a, b, c] = [t[i]! - x, t[i + 1]! - y, t[i + 2]! - z];
      const [d, e, f] = [t[i + 3]! - x, t[i + 4]! - y, t[i + 5]! - z];
      const [g, h, k] = [t[i + 6]! - x, t[i + 7]! - y, t[i + 8]! - z];
      body += a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
    }
    // a file can have all faces of a body inside out
    sum += Math.abs(body) / 6;
  }
  return sum;
}

/** The same part read in another unit. */
export function inUnit(part: Part, unit: LengthUnit): Part {
  const factor = MM_PER_UNIT[unit];
  if (factor === 1) return part;
  return { ...part, bodies: part.bodies.map((b) => ({ ...b, triangles: b.triangles.map((v) => v * factor) })) };
}
