import { apply, type Point } from '@metal-made/toolpath';
import { direction, eyeOf, project } from './lens';
import { add, between, cross, dot, subtract, unit } from './linear';
import type { Lens, Picture, Pose } from './types';
import rules from './rules.json';

export type Colour = [number, number, number];
/** A flat piece: from a corner along two sides. A triangle is half of that. */
export interface Face {
  corner: Point;
  across: Point;
  down: Point;
  triangle?: true;
  colour: Colour;
  /** Dark print on the face, by the share of the way across and down. */
  ink?: { colour: Colour; covers: (across: number, down: number) => boolean };
}
export interface Light {
  towards: Point;
  strength: number;
}
export interface Look {
  background: Colour;
  ambient: number;
  lights: Light[];
  /** Printed sheets are drawn as bright as they are, without light and shade. */
  flat?: true;
}

const SAMPLES = [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] as const;
const EDGE_STEPS = rules.render.edgeSteps; // a bent lens curves straight edges, so more than the corners is needed

/** Draws simple scenes the way a camera with a bent lens would see them. Used for practice and for tests. */
export function renderer(l: Lens, noise: number, seed: number) {
  const { width, height } = l;
  const across = width + 1;
  const looks = new Float32Array(across * (height + 1) * 2);
  for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) looks.set(direction(l, [x, y]), (y * across + x) * 2);
  const nearness = new Float32Array(width * height * SAMPLES.length);
  const paints = new Uint32Array(nearness.length);
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  return (faces: Face[], pose: Pose, look: Look): Picture => {
    nearness.fill(0);
    paints.fill(0);
    const palette: Colour[] = [look.background];
    const eye = eyeOf(pose);
    for (const face of faces) {
      const far = add(add(face.corner, face.across), face.down);
      const outline = [face.corner, add(face.corner, face.across), ...(face.triangle ? [] : [far]), add(face.corner, face.down)];
      const seen = outline.flatMap((p, i) => Array.from({ length: EDGE_STEPS }, (_, k) => project(l, pose, between(p, outline[(i + 1) % outline.length]!, k / EDGE_STEPS))));
      if (seen.some((p) => !p)) continue; // partly behind the camera, which these scenes avoid
      const xs = seen.map((p) => p![0]);
      const ys = seen.map((p) => p![1]);

      let normal = unit(cross(face.across, face.down));
      if (dot(normal, subtract(eye, face.corner)) < 0) normal = [-normal[0], -normal[1], -normal[2]];
      const light = look.flat || face.ink ? 1 : look.ambient + look.lights.reduce((s, { towards, strength }) => s + strength * Math.max(0, dot(normal, unit(towards))), 0);
      const paint = palette.length;
      palette.push(face.colour.map((c) => c * light) as Colour, face.ink?.colour ?? face.colour);

      // o + s·a + t·b = z·d, solved for s/z, t/z and 1/z, which are plain sums over the direction d
      const a = apply(pose.turn, ...face.across);
      const b = apply(pose.turn, ...face.down);
      const o = add(apply(pose.turn, ...face.corner), pose.shift);
      const whole = dot(a, cross(b, o));
      if (Math.abs(whole) < 1e-9) continue; // seen from its edge
      const [sx, sy, sz] = cross(b, o).map((v) => v / whole) as Point;
      const [tx, ty, tz] = cross(o, a).map((v) => v / whole) as Point;
      const [nx, ny, nz] = cross(a, b).map((v) => v / whole) as Point;

      const left = Math.max(0, Math.floor(Math.min(...xs)) - 2);
      const right = Math.min(width - 1, Math.ceil(Math.max(...xs)) + 2);
      const bottom = Math.min(height - 1, Math.ceil(Math.max(...ys)) + 2);
      for (let y = Math.max(0, Math.floor(Math.min(...ys)) - 2); y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          const at = (y * across + x) * 2;
          const u0 = looks[at]!;
          const v0 = looks[at + 1]!;
          for (let k = 0; k < SAMPLES.length; k++) {
            const [dx, dy] = SAMPLES[k]!;
            const u = u0 + dx * (looks[at + 2]! - u0) + dy * (looks[at + across * 2]! - u0);
            const v = v0 + dx * (looks[at + 3]! - v0) + dy * (looks[at + across * 2 + 1]! - v0);
            const near = nx * u + ny * v + nz;
            const sample = (y * width + x) * SAMPLES.length + k;
            if (near <= nearness[sample]!) continue;
            const s = (sx * u + sy * v + sz) / near;
            const t = (tx * u + ty * v + tz) / near;
            if (s < 0 || t < 0 || (face.triangle ? s + t > 1 : s > 1 || t > 1)) continue;
            nearness[sample] = near;
            paints[sample] = face.ink?.covers(s, t) ? paint + 1 : paint;
          }
        }
    }
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const grain = (random() + random() + random() - 1.5) * 2 * noise;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = 0; k < SAMPLES.length; k++) sum += palette[paints[i * SAMPLES.length + k]!]![c]!;
        data[i * 4 + c] = sum / SAMPLES.length + grain;
      }
      data[i * 4 + 3] = 255;
    }
    return { width, height, data };
  };
}
