import { boxOf, canCarry, growsInto, move, multiply, needsPost, postBend, postWidth, SAME, turnAbout, TURNED_OVER, bestPost, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import { angledLooks } from './angles';
import rules from './rules.json';

const r = rules.lie;
const degrees = (radians: number) => (radians * 180) / Math.PI;
const cos = (angle: number) => Math.cos((angle * Math.PI) / 180);
const SAME_WAY = cos(r.sameWay);
const SQUARE = Math.sin((r.sameWay * Math.PI) / 180);
const LEVEL = 1e-3;
const QUARTER = 90;
const FULL = 360;

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const flip = (p: Point): Point => [-p[0], -p[1], -p[2]];
const UP: Point = [0, 0, 1];

export interface Facing {
  look: Point;
  area: number;
}

/** Which ways the surface points, with how much of it, the largest first. */
export function facings(t: Triangles): Facing[] {
  const found: { sum: Point; look: Point; area: number }[] = [];
  const known = new Map<string, (typeof found)[number]>();
  for (let i = 0; i < t.length; i += 9) {
    const [ux, uy, uz] = [t[i + 3]! - t[i]!, t[i + 4]! - t[i + 1]!, t[i + 5]! - t[i + 2]!];
    const [vx, vy, vz] = [t[i + 6]! - t[i]!, t[i + 7]! - t[i + 1]!, t[i + 8]! - t[i + 2]!];
    const n: Point = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const size = Math.hypot(...n);
    if (!size) continue;
    const look = n.map((v) => v / size) as Point;
    const key = look.map((v) => Math.round(v * 500)).join();
    let own = known.get(key);
    if (!own) {
      own = found.find((f) => dot(f.look, look) > SAME_WAY);
      if (!own) found.push((own = { sum: [0, 0, 0], look, area: 0 }));
      known.set(key, own);
    }
    own.area += size / 2;
    for (let k = 0; k < 3; k++) own.sum[k]! += n[k]!;
  }
  return found
    .map(({ sum, area }) => ({ look: sum.map((v) => v / Math.hypot(...sum)) as Point, area }))
    .sort((a, b) => b.area - a.area);
}

/** Turns a direction up, and no further than that. */
function upright(look: Point): Matrix {
  const [x, y, z] = look;
  const size = Math.hypot(x, y);
  if (size < 1e-9) return z > 0 ? SAME : TURNED_OVER;
  return turnAbout([y / size, -x / size, 0], degrees(Math.atan2(size, z)));
}

/** Turns the part about its upright, so that its largest wall is square to the mill. */
function squared(turn: Matrix, all: Facing[]): Matrix {
  let best = { size: 0, angle: 0 };
  for (const { look, area } of all) {
    const [x, y] = [0, 3].map((k) => turn[k]! * look[0] + turn[k + 1]! * look[1] + turn[k + 2]! * look[2]) as [number, number];
    // an upright wall counts fully, a slope by how much of it faces sideways
    const size = area * (x * x + y * y) ** 2;
    if (size > best.size * (1 + 1e-6)) best = { size, angle: degrees(Math.atan2(y, x)) };
  }
  const off = best.angle - Math.round(best.angle / QUARTER) * QUARTER;
  return Math.abs(off) < 1e-4 ? turn : multiply(turnAbout(UP, -off), turn);
}

/**
 * Ways to lay a part that could suit it, as turns from how it lies now: each large flat face up or down, and each hole
 * upright. How it lies now comes first, and then how it was drawn.
 */
export function waysToLie(triangles: Triangles, all: Facing[], drawn: Matrix): Matrix[] {
  const total = all.reduce((sum, f) => sum + f.area, 0);
  const holes = [triangles, move(triangles, TURNED_OVER)].flatMap((t, i) =>
    angledLooks(t, []).looks.filter((l) => l.for.some((w) => w.kind === 'hole')).map(({ look }): Point => (i ? [look[0], -look[1], -look[2]] : look)),
  );
  const flats = all.filter((f) => f.area >= Math.max(rules.angles.leastArea, total * r.leastShare)).slice(0, r.most).map((f) => f.look);
  const looks = [...holes.slice(0, r.mostHoles), ...flats].flatMap((l) => [l, flip(l)]);
  const out: Matrix[] = drawn.every((v, i) => Math.abs(v - SAME[i]!) < 1e-6) ? [SAME] : [SAME, drawn];
  const upOf = (m: Matrix): Point => [m[6], m[7], m[8]];
  for (const look of [UP, flip(UP), [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], ...looks] as Point[]) {
    const turn = squared(upright(look), all);
    // the same side up counts as another way only when it is square to the mill, and the one there isn't
    const same = out.filter((m) => dot(upOf(m), look) > SAME_WAY);
    if (same.some((m) => offSquare(m, turn) < r.sameWay)) continue;
    out.push(turn);
  }
  return out;
}

/** Degrees about the upright between two ways to lie, not counting quarter turns. */
function offSquare(a: Matrix, b: Matrix): number {
  const angle = degrees(Math.atan2(a[0] * b[3] + a[1] * b[4] + a[2] * b[5], a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) + FULL;
  return Math.abs(angle - Math.round(angle / QUARTER) * QUARTER);
}

/** Share of the surface that stays stepped, because no tool looks straight along it or square to it. */
export function steppedShare(all: Facing[], looks: Point[]): number {
  let [stepped, total] = [0, 0];
  for (const { look, area } of all) {
    total += area;
    if (!looks.some((l) => Math.abs(dot(l, look)) > SAME_WAY || Math.abs(dot(l, look)) < SQUARE)) stepped += area;
  }
  return total ? stepped / total : 0;
}

/** What a post under the part would have to carry. */
export interface Carry {
  /** Of the post, in mm. */
  height: number;
  /** How much of that height is cut thin, in mm. */
  thin: number;
  /** How hard the tools push, in newton. */
  force: number;
  /** How hard the material is to bend, in newton per square mm. */
  stiffness: number;
}
export interface Hold {
  /** Whether only a post holds the part this way. */
  needed: boolean;
  /** How far that post grows into the part. That spot has to be finished by hand. */
  intoPart: number;
  /** How far the top of the part moves when it is cut from these level sides, as a share of the most it may move. */
  bend: (looks: Point[]) => number;
}
export function holdOf(triangles: Triangles, { height, thin, ...push }: Carry): Hold {
  const b = boxOf(triangles);
  const tall = b[5] - b[2];
  const room = bestPost(triangles, postWidth(height, tall, push));
  if (!canCarry(room)) return { needed: needsPost(room), intoPart: 0, bend: () => Infinity };
  const bend = (looks: Point[]) => {
    // from the front and back alone, nothing cuts the post thinner that way
    const across = (k: 0 | 1) => looks.every((l) => Math.abs(l[k]) < LEVEL);
    return postBend(room, across(0) ? b[4] - b[1] : across(1) ? b[3] - b[0] : 0, thin, tall, push);
  };
  return { needed: needsPost(room), intoPart: growsInto(room) ? room.rise : 0, bend };
}
