import { covers, type Shape, type XY } from './flat';
import rules from './rules.json';
import type { Move, PathItem, Stage } from './types';

/** A line for the tool to follow. A closed one leaves out its first point at the end. */
export interface Track {
  points: XY[];
  closed: boolean;
}

/** What the tool meets at a spot. */
export type Meets = 'blocked' | 'air' | 'stock';
export type Probe = (x: number, y: number) => Meets;

const SAME_HEIGHT = 1e-6;
const SAME_SPOT = 1e-4;
const STEP_ALONG = rules.path.stepAlong;
const STEP_ACROSS = rules.path.stepAcross;
const RUN_ON = rules.path.runOn; // share of the radius a cut continues into air
const TOO_SHORT_TO_RAMP = rules.path.tooShortToRamp;
const LOOK_ALONG = rules.path.lookAlong;
const DEEPER = rules.path.deeper; // share of a pass that may stand, because what is left on a flat face comes on top of the next pass

export const distance = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lengthOf = (points: XY[]) => points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]!), 0);

/** The index of the item nearest to a spot, or the first when there is no spot yet. */
export function nearest<T>(items: T[], from: XY | null, spots: (item: T) => XY[]): number {
  let best = 0;
  let least = Infinity;
  if (from)
    items.forEach((item, i) => {
      for (const p of spots(item)) {
        const d = distance(p, from);
        if (d < least) [least, best] = [d, i];
      }
    });
  return best;
}

/** Whether a corner of one track lies within a distance of the other. */
export function closeTo(a: Track, b: Track, reach: number): boolean {
  const last = b.points.length - (b.closed ? 0 : 1);
  return a.points.some((u) => {
    for (let i = 0; i < last; i++) {
      const v = b.points[i]!;
      const w = b.points[(i + 1) % b.points.length]!;
      const dx = w[0] - v[0];
      const dy = w[1] - v[1];
      const length2 = dx * dx + dy * dy;
      const t = length2 ? Math.max(0, Math.min(1, ((u[0] - v[0]) * dx + (u[1] - v[1]) * dy) / length2)) : 0;
      if (Math.hypot(u[0] - v[0] - dx * t, u[1] - v[1] - dy * t) < reach) return true;
    }
    return false;
  });
}

/**
 * Cuts a line down to the pieces that meet stock, each running a little into the air around it. `full` runs on for the
 * whole distance where the points of the line are close together, which a thin strip needs to be cut to its end.
 */
export function trim(loop: XY[], probe: Probe, radius: number, { closed = true, full = false } = {}): Track[] {
  const spots: { at: XY; corner: boolean }[] = [];
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length]!;
    const parts = !closed && i === loop.length - 1 ? 1 : Math.max(1, Math.ceil(distance(b, a) / STEP_ALONG));
    for (let j = 0; j < parts; j++) spots.push({ at: [a[0] + ((b[0] - a[0]) * j) / parts, a[1] + ((b[1] - a[1]) * j) / parts], corner: j === 0 });
  });
  const n = spots.length;
  const meets = spots.map((s) => probe(s.at[0], s.at[1]));
  const whole: Track[] = [{ points: loop, closed }];
  if (!meets.includes('stock')) return [];
  if (meets.every((m) => m === 'stock')) return whole;

  const keep = meets.map((m) => m === 'stock');
  meets.forEach((m, i) => {
    if (m !== 'stock') return;
    for (const way of [1, -1]) {
      let gone = 0;
      for (let k = 1; k <= n && gone < radius * RUN_ON; k++) {
        if (!closed && (i + way * k < 0 || i + way * k >= n)) break;
        const q = (((i + way * k) % n) + n) % n;
        // what meets stock itself runs on from there
        if (meets[q] !== 'air') break;
        gone += full ? distance(spots[q]!.at, spots[(q - way + n) % n]!.at) : STEP_ALONG;
        keep[q] = true;
      }
    }
  });
  if (keep.every(Boolean)) return whole;

  const start = closed ? keep.findIndex((k, i) => k && !keep[(i - 1 + n) % n]) : 0;
  const out: Track[] = [];
  let run: XY[] | null = null;
  for (let i = 0; i < n; i++) {
    const q = (start + i) % n;
    if (!keep[q]) {
      run = null;
      continue;
    }
    if (!run) out.push({ points: (run = []), closed: false });
    const last = !keep[(q + 1) % n] || (!closed && q === n - 1);
    const spot = spots[q]!;
    if (spot.corner || !run.length || last) run.push(spot.at);
  }
  return out.filter((t) => t.points.length > 1);
}

interface Settings {
  clear: number;
  sidewaysStep: number;
  rampAngle: number;
  /** Highest stock really left under the tool at a spot, looking up from a height. */
  highest: (at: XY, from: number) => number;
  /** The same, but without what only touches the edge of the tool. */
  tallest: (at: XY, from: number) => number;
  depthPerPass: number;
  /** Told about every move, so that what is left stays up to date. */
  onMove: (from: Move, to: Move) => void;
}
export interface Cut {
  z: number;
  /** Height of what still stands here. */
  from: number;
  /** Where the middle of the tool may not come. */
  wall: Shape;
  probe: Probe;
  /** For finishing: come down this far from the wall, then move in. */
  leadIn?: number;
}

/** Builds the moves of one side, and remembers where the tool is. */
export class PathWriter {
  readonly path: PathItem[] = [];
  private at: Move | null = null;

  constructor(private readonly set: Settings) {}

  get spot(): XY | null {
    return this.at && [this.at.x, this.at.y];
  }

  stage(stage: Stage): void {
    this.path.push({ kind: 'stage', stage });
  }

  lift(): void {
    if (this.at && this.at.z < this.set.clear) this.go('rapid', [this.at.x, this.at.y], this.set.clear);
  }

  cut(track: Track, cut: Cut): void {
    // where an earlier pass couldn't come, more than one pass can still stand
    const { depthPerPass } = this.set;
    const pass = cut.z + depthPerPass * DEEPER;
    const top = this.tallestAlong(track, pass);
    if (top > pass) {
      const probe: Probe = (x, y) => (cut.probe(x, y) === 'blocked' ? 'blocked' : 'stock');
      const layers = Math.ceil((top - cut.z) / (depthPerPass * DEEPER));
      for (let i = layers - 1; i > 0; i--) {
        const z = cut.z + ((top - cut.z) * i) / layers;
        this.cutOnce(track, { z, from: z, wall: cut.wall, probe });
      }
    }
    this.cutOnce(track, cut);
  }

  private tallestAlong({ points, closed }: Track, from: number): number {
    let found = from;
    points.forEach((a, i) => {
      const b = points[i + 1] ?? (closed ? points[0]! : a);
      const parts = Math.max(1, Math.ceil(distance(a, b) / LOOK_ALONG));
      for (let j = 0; j < parts; j++) found = this.set.tallest([a[0] + ((b[0] - a[0]) * j) / parts, a[1] + ((b[1] - a[1]) * j) / parts], found);
    });
    return found;
  }

  private cutOnce(track: Track, cut: Cut): void {
    const points = this.startNearby(track);
    const start = points[0]!;
    if (this.slideTo(start, cut)) return this.follow(points.slice(1), cut.z);

    this.lift();
    if (cut.leadIn && this.leadIn(points, track.closed, cut)) return;

    // an earlier pass can leave a sliver standing here, so the depth of that pass is not enough to go by
    const from = this.set.highest(start, cut.from);
    const drop = this.dropTo(from);
    this.approach(start, drop);
    if (cut.probe(start[0], start[1]) === 'air' || lengthOf(points) < TOO_SHORT_TO_RAMP) {
      this.go('plunge', start, cut.z);
      return this.follow(points.slice(1), cut.z);
    }
    this.rampAlong(points, track.closed, { ...cut, from }, drop);
  }

  private go(kind: Move['kind'], [x, y]: XY, z: number): void {
    const to: Move = { kind, x, y, z };
    if (this.at) this.set.onMove(this.at, to);
    this.at = to;
    this.path.push(to);
  }

  private follow(points: XY[], z: number): void {
    for (const p of points) this.go('feed', p, z);
  }

  private dropTo(from: number): number {
    return Math.min(this.set.clear, from + rules.approach);
  }

  private approach(at: XY, drop: number): void {
    this.go('rapid', at, this.set.clear);
    if (drop < this.set.clear) this.go('rapid', at, drop);
  }

  /** A closed track can start anywhere, so it starts where the tool is. */
  private startNearby({ points, closed }: Track): XY[] {
    if (!closed) return points;
    const i = nearest(points, this.spot, (p) => [p]);
    return [...points.slice(i), ...points.slice(0, i), points[i]!];
  }

  /** Moves straight to the next track at the same depth, when that is short and free. */
  private slideTo(to: XY, { z, wall, probe }: Cut): boolean {
    const from = this.spot;
    if (!from || Math.abs(this.at!.z - z) >= SAME_HEIGHT) return false;
    const d = distance(to, from);
    if (d >= 2.5 * this.set.sidewaysStep + 0.5) return false;
    const n = Math.ceil(d / STEP_ACROSS);
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 1;
      const x = from[0] + (to[0] - from[0]) * t;
      const y = from[1] + (to[1] - from[1]) * t;
      if (covers(wall, x, y) || probe(x, y) === 'blocked') return false;
    }
    if (d > SAME_SPOT) this.go('feed', to, z);
    return true;
  }

  private leadIn(points: XY[], closed: boolean, { z, from, wall, probe, leadIn = 0 }: Cut): boolean {
    const [a, b] = points as [XY, XY];
    const length = distance(a, b) || 1;
    const beside: XY = [a[0] - ((b[1] - a[1]) / length) * leadIn, a[1] + ((b[0] - a[0]) / length) * leadIn];
    if (covers(wall, beside[0], beside[1]) || probe(beside[0], beside[1]) === 'blocked') return false;
    // straight down is only for where nothing much is left
    const pass = z + this.set.depthPerPass * DEEPER;
    if (this.set.tallest(beside, pass) > pass) return false;
    this.approach(beside, this.dropTo(this.set.highest(beside, from)));
    this.go('plunge', beside, z);
    this.follow(points, z);
    // away from the wall before lifting, so the tool doesn't mark it
    if (closed) this.go('feed', beside, z);
    return true;
  }

  /** Goes down along the track itself, then cuts what the slope left behind. */
  private rampAlong(p: XY[], closed: boolean, { z, from }: Cut, drop: number): void {
    const slope = Math.tan((this.set.rampAngle * Math.PI) / 180);
    let height = Math.min(drop, from + rules.rampStart);
    let i = 0;
    let way = 1;
    this.go('plunge', p[0]!, height);
    while (height > z + SAME_HEIGHT) {
      let j = i + way;
      if (j < 0 || j >= p.length) {
        if (closed) [i, j, way] = [0, 1, 1];
        else {
          way = -way;
          j = i + way;
        }
      }
      const here = this.spot!;
      const next = p[j]!;
      const d = distance(next, here);
      const needed = (height - z) / slope;
      if (d > needed) {
        const t = needed / d;
        height = z;
        this.go('plunge', [here[0] + (next[0] - here[0]) * t, here[1] + (next[1] - here[1]) * t], z);
        if (way < 0) i = j + 1;
      } else {
        height -= d * slope;
        this.go('plunge', next, height);
        i = j;
      }
    }
    if (closed) {
      this.follow(p.slice(i + 1), z);
      this.follow(p.slice(1, Math.min(i + 1, p.length - 1) + 1), z);
    } else {
      this.follow(p.slice(0, Math.min(i, p.length - 1) + 1).reverse(), z);
      this.follow(p.slice(1), z);
    }
  }
}
